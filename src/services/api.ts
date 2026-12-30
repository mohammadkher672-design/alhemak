import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminPermissions,
  AdminScope,
  AppConfig,
  AppDatabase,
  AppNotification,
  Donation,
  DonationCategory,
  DonationStatus,
  DonationType,
  Lecture,
  LectureFileType,
  Post,
  PostComment,
  ReportItem,
  ReportTargetType,
  UserProfile,
} from '../types';
import { createSeedDatabase } from './seedData';
import {
  createFullAdminScope,
  getNextAcademicYear,
  normalizeTelegramHandle,
  sanitizeExternalUrl,
} from '../utils/logic';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '../utils/offlineCache';
import {
  dataUrlToBlob,
  extractSupabaseMediaPath,
  resolveBackendConfig,
  type BackendConfig,
  type BackendMode,
} from '../utils/backendConfig';

const DB_KEY = 'al_hemak_db_v1';
const SESSION_KEY = 'al_hemak_session_user_id_v1';
const THEME_KEY = 'al_hemak_theme_v1';

// -------------------------------------------------------------------------
// Environment & Dual-Mode Configuration (Supabase + Supabase Storage vs Mock)
// -------------------------------------------------------------------------
export const backendConfig: BackendConfig = resolveBackendConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  DEV: import.meta.env.DEV,
});

export function isBackendConfigured(): boolean {
  return backendConfig.useSupabase;
}

export function getBackendMode(): BackendMode {
  return backendConfig.mode;
}

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!backendConfig.useSupabase) return null;
  if (!supabaseInstance) {
    supabaseInstance = createClient(backendConfig.supabaseUrl, backendConfig.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return supabaseInstance;
}

// -------------------------------------------------------------------------
// Supabase Storage Client
//   - `id-cards` (Private bucket): university ID verification images
//   - `media` (Public bucket): donations, books, feed posts, and comment images
//   - Lectures archive stays strictly link-based (Google Drive / Telegram URLs)
// -------------------------------------------------------------------------
const ID_CARDS_BUCKET = 'id-cards';
const MEDIA_BUCKET = 'media';

function buildStorageFileName(mimeType: string): string {
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2, 10);
  return `${Date.now()}-${rand}.${ext}`;
}

export const supabaseStorage = {
  /**
   * Uploads (or replaces) the caller's private ID card at a deterministic path
   * `<uid>/id-card`. Only admins may delete ID-card objects, so re-uploads use
   * `upsert: true` to overwrite the same object instead of leaving orphans behind.
   */
  async uploadIdCard(userId: string, dataUrl: string): Promise<string> {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error('لم يتم تفعيل الاتصال بـ Supabase Storage.');
    }
    const blob = dataUrlToBlob(dataUrl);
    const path = `${userId}/id-card`;
    const { error } = await supabase.storage.from(ID_CARDS_BUCKET).upload(path, blob, {
      contentType: blob.type,
      cacheControl: '0',
      upsert: true,
    });
    if (error) {
      throw new Error(error.message || 'فشل رفع صورة البطاقة الجامعية.');
    }
    return path;
  },

  async getIdCardSignedUrl(storagePath: string, expiresInSeconds = 120): Promise<string> {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase Storage غير مفعّل.');
    }
    const { data, error } = await supabase.storage
      .from(ID_CARDS_BUCKET)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'تعذر تحميل صورة البطاقة الجامعية.');
    }
    return data.signedUrl;
  },

  async deleteIdCard(storagePath?: string | null): Promise<void> {
    if (!storagePath) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.storage.from(ID_CARDS_BUCKET).remove([storagePath]).catch(() => undefined);
  },

  async uploadPublicMediaIfNeeded(imageOrDataUrl: string | undefined): Promise<string | undefined> {
    if (!imageOrDataUrl) return undefined;
    if (!imageOrDataUrl.startsWith('data:image/')) return imageOrDataUrl;
    const supabase = getSupabaseClient();
    if (!supabase) return imageOrDataUrl;

    const { data: sessionData } = await supabase.auth.getSession();
    const uploaderId = sessionData.session?.user?.id;
    if (!uploaderId) {
      throw new Error('يجب تسجيل الدخول لرفع الصور.');
    }

    const blob = dataUrlToBlob(imageOrDataUrl);
    const path = `${uploaderId}/${buildStorageFileName(blob.type)}`;
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, blob, {
      contentType: blob.type,
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) {
      throw new Error(error.message || 'فشل رفع الصورة إلى مساحة التخزين.');
    }

    const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
    return data.publicUrl;
  },

  async deletePublicMediaUrl(imageUrl?: string | null): Promise<void> {
    if (!imageUrl) return;
    const path = extractSupabaseMediaPath(imageUrl);
    if (!path) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.storage.from(MEDIA_BUCKET).remove([path]).catch(() => undefined);
  },
};

// -------------------------------------------------------------------------
// DB Row <-> App Model Mappers (Supabase snake_case -> TS camelCase)
// -------------------------------------------------------------------------
interface ProfileRow {
  id: string;
  email?: string | null;
  full_name: string;
  year: string;
  specialty: string;
  telegram: string | null;
  phone?: string | null;
  role: 'student' | 'admin' | 'super_admin';
  admin_permissions: Partial<AdminPermissions> | null;
  admin_scope: AdminScope | null;
  verification_status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  id_card_object_key: string | null;
  badge: string | null;
  is_banned: boolean;
  profile_completed: boolean;
  created_at: string;
}

interface ProfileContactRow {
  id: string;
  email: string | null;
  phone: string | null;
}

// `email` and `phone` are column-protected on public.profiles (readable only by the
// account owner or an authorized admin via the `get_profile_contacts()` RPC).
const PROFILE_SAFE_COLUMNS =
  'id,full_name,year,specialty,telegram,role,admin_permissions,admin_scope,verification_status,rejection_reason,id_card_object_key,badge,is_banned,profile_completed,created_at';

interface PostRow {
  id: string;
  author_id: string;
  tag: string;
  content: string;
  images: string[] | null;
  is_pinned: boolean;
  comments_locked: boolean;
  edited_at: string | null;
  created_at: string;
}

interface CommentRow {
  id: string;
  post_id: string;
  author_id: string;
  content: string;
  image_url: string | null;
  created_at: string;
}

interface LikeRow {
  post_id: string;
  user_id: string;
}

interface DonationRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  year: string;
  specialty: string;
  category: DonationCategory;
  type: DonationType;
  price_note: string | null;
  image_url: string | null;
  telegram: string | null;
  status: DonationStatus;
  created_at: string;
}

interface LectureRow {
  id: string;
  owner_id: string;
  subject_name: string;
  year: string;
  specialty: string;
  file_type: LectureFileType;
  url: string;
  description: string;
  created_at: string;
  edited_at: string | null;
}

interface ReportRow {
  id: string;
  reporter_id: string;
  target_type: ReportTargetType;
  target_id: string;
  parent_post_id: string | null;
  preview_text: string | null;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
}

interface NotificationRow {
  id: string;
  user_id: string | null;
  target_year: string | null;
  target_specialty: string | null;
  type: 'comment' | 'broadcast' | 'verification' | 'system';
  title: string;
  body: string;
  created_at: string;
}

interface ConfigRow {
  key: string;
  value: unknown;
}

/**
 * Maps a `public.notifications` row (including Supabase Realtime payloads) to the app model.
 * Returns null when the payload is malformed.
 */
export function mapRealtimeNotification(raw: unknown): AppNotification | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.title !== 'string') return null;
  const type: AppNotification['type'] =
    row.type === 'comment' ||
    row.type === 'broadcast' ||
    row.type === 'verification' ||
    row.type === 'system'
      ? row.type
      : 'system';
  return {
    id: row.id,
    userId: typeof row.user_id === 'string' ? row.user_id : null,
    targetYear: typeof row.target_year === 'string' ? row.target_year : undefined,
    targetSpecialty: typeof row.target_specialty === 'string' ? row.target_specialty : undefined,
    type,
    title: row.title,
    body: typeof row.body === 'string' ? row.body : '',
    readBy: [],
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}

function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email ?? '',
    fullName: row.full_name,
    year: row.year,
    specialty: row.specialty,
    telegram: row.telegram ?? undefined,
    phone: row.phone ?? undefined,
    role: row.role,
    adminPermissions: {
      cards: Boolean(row.admin_permissions?.cards),
      content: Boolean(row.admin_permissions?.content),
      lectures: Boolean(row.admin_permissions?.lectures) || row.role === 'super_admin',
      full: Boolean(row.admin_permissions?.full),
    },
    adminScope:
      row.role === 'super_admin'
        ? createFullAdminScope()
        : row.admin_scope ?? (row.role === 'admin' ? createFullAdminScope() : undefined),
    verificationStatus: row.verification_status,
    rejectionReason: row.rejection_reason ?? undefined,
    idCardStoragePath: row.id_card_object_key ?? undefined,
    badge: row.badge ?? undefined,
    isBanned: Boolean(row.is_banned),
    profileCompleted: Boolean(row.profile_completed),
    createdAt: row.created_at,
  };
}

/**
 * Fallback for legacy auth users that somehow have no public.profiles row
 * (e.g. they authenticated before the `on_auth_user_created` trigger existed).
 */
async function ensureOwnProfileRow(
  supabase: SupabaseClient,
  activeUserId: string,
  sessionUser:
    | { email?: string | null; user_metadata?: Record<string, unknown> }
    | undefined,
  existingRows: ProfileRow[]
): Promise<ProfileRow[]> {
  if (existingRows.some((p) => p.id === activeUserId)) return existingRows;

  const meta = sessionUser?.user_metadata ?? {};
  const metaString = (key: string): string => {
    const value = meta[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const metaYear = metaString('year');
  const metaSpecialty = metaString('specialty');

  const { error } = await supabase.from('profiles').insert({
    id: activeUserId,
    email: (sessionUser?.email ?? `${activeUserId}@placeholder.local`).toLowerCase(),
    full_name: metaString('full_name') || metaString('name') || 'طالب جديد',
    year: metaYear || 'السنة الأولى',
    specialty: metaSpecialty || 'تحكم وأتمتة',
    telegram: normalizeTelegramHandle(metaString('telegram')) || null,
    phone: metaString('phone') || null,
    role: 'student',
    admin_permissions: { cards: false, content: false, lectures: false, full: false },
    verification_status: 'pending',
    is_banned: false,
    profile_completed: Boolean(metaYear && metaSpecialty),
  });

  if (error && error.code !== '23505') return existingRows;

  const { data } = await supabase
    .from('profiles')
    .select(PROFILE_SAFE_COLUMNS)
    .eq('id', activeUserId);
  const ownRows = ((data ?? []) as ProfileRow[]).filter((row) => row.id === activeUserId);
  return ownRows.length > 0 ? [...existingRows, ...ownRows] : existingRows;
}

function mapConfig(rows: ConfigRow[]): AppConfig {
  const seed = createSeedDatabase().config;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const years = map.get('years');
  const specialties = map.get('specialties');
  const postTags = map.get('post_tags');
  const allowStudentsAddLectures = map.get('allow_students_add_lectures');

  return {
    years: Array.isArray(years) && years.length > 0 ? (years as string[]) : seed.years,
    specialties:
      Array.isArray(specialties) && specialties.length > 0
        ? (specialties as string[])
        : seed.specialties,
    postTags:
      Array.isArray(postTags) && postTags.length > 0 ? (postTags as string[]) : seed.postTags,
    allowStudentsAddLectures:
      typeof allowStudentsAddLectures === 'boolean'
        ? allowStudentsAddLectures
        : seed.allowStudentsAddLectures,
  };
}

function emptyDatabase(config?: AppConfig): AppDatabase {
  const seed = createSeedDatabase().config;
  return {
    users: [],
    posts: [],
    donations: [],
    lectures: [],
    reports: [],
    notifications: [],
    config: config ?? seed,
  };
}

// -------------------------------------------------------------------------
// Real Supabase + Supabase Storage Service (`remoteApi`)
// LocalStorage is used ONLY as a read-only Offline Cache in this mode.
// -------------------------------------------------------------------------
export const remoteApi = {
  async fetchPublicConfig(): Promise<AppConfig> {
    const supabase = getSupabaseClient();
    if (!supabase) return createSeedDatabase().config;
    try {
      const { data, error } = await supabase.from('app_config').select('key, value');
      if (error || !data) {
        return loadOfflineSnapshot()?.config ?? createSeedDatabase().config;
      }
      return mapConfig(data as ConfigRow[]);
    } catch {
      return loadOfflineSnapshot()?.config ?? createSeedDatabase().config;
    }
  },

  async fetchAllData(): Promise<{ db: AppDatabase; fromOfflineCache: boolean }> {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return { db: emptyDatabase(), fromOfflineCache: false };
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData.session?.user;
      const activeUserId = sessionUser?.id ?? null;

      const configRes = await supabase.from('app_config').select('key, value');
      if (configRes.error) throw configRes.error;
      const config = mapConfig((configRes.data ?? []) as ConfigRow[]);

      if (!activeUserId) {
        return { db: emptyDatabase(config), fromOfflineCache: false };
      }

      const [
        profilesRes,
        contactsRes,
        postsRes,
        commentsRes,
        likesRes,
        donationsRes,
        lecturesRes,
        reportsRes,
        notificationsRes,
        readsRes,
      ] = await Promise.all([
        supabase.from('profiles').select(PROFILE_SAFE_COLUMNS),
        supabase.rpc('get_profile_contacts'),
        supabase.from('posts').select('*').order('created_at', { ascending: false }),
        supabase.from('comments').select('*').order('created_at', { ascending: true }),
        supabase.from('likes').select('post_id,user_id'),
        supabase.from('donations').select('*').order('created_at', { ascending: false }),
        supabase.from('lectures').select('*').order('created_at', { ascending: false }),
        supabase.from('reports').select('*').order('created_at', { ascending: false }),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }),
        supabase
          .from('notification_reads')
          .select('notification_id,user_id')
          .eq('user_id', activeUserId),
      ]);

      let profileRows = (profilesRes.data ?? []) as ProfileRow[];
      profileRows = await ensureOwnProfileRow(supabase, activeUserId, sessionUser, profileRows);

      // RPC returns only the caller's own contact info plus scoped users' contacts
      // when the caller is an authorized admin; ignore failures for graceful fallback.
      const contactsById = new Map<string, ProfileContactRow>();
      for (const row of (contactsRes.data ?? []) as ProfileContactRow[]) {
        contactsById.set(row.id, row);
      }

      const users = profileRows.map((row) => {
        const contact = contactsById.get(row.id);
        const isSelf = row.id === activeUserId;
        return mapProfile({
          ...row,
          email: contact?.email ?? (isSelf ? sessionUser?.email ?? '' : ''),
          phone: contact?.phone ?? null,
        });
      });

      const commentsByPost = new Map<string, PostComment[]>();
      for (const c of (commentsRes.data ?? []) as CommentRow[]) {
        const list = commentsByPost.get(c.post_id) ?? [];
        list.push({
          id: c.id,
          postId: c.post_id,
          authorId: c.author_id,
          content: c.content,
          imageUrl: c.image_url ?? undefined,
          createdAt: c.created_at,
        });
        commentsByPost.set(c.post_id, list);
      }

      const likesByPost = new Map<string, string[]>();
      for (const l of (likesRes.data ?? []) as LikeRow[]) {
        const list = likesByPost.get(l.post_id) ?? [];
        list.push(l.user_id);
        likesByPost.set(l.post_id, list);
      }

      const posts: Post[] = ((postsRes.data ?? []) as PostRow[]).map((p) => ({
        id: p.id,
        authorId: p.author_id,
        tag: p.tag,
        content: p.content,
        images: p.images ?? [],
        likedBy: likesByPost.get(p.id) ?? [],
        comments: commentsByPost.get(p.id) ?? [],
        isPinned: Boolean(p.is_pinned),
        commentsLocked: Boolean(p.comments_locked),
        editedAt: p.edited_at ?? undefined,
        createdAt: p.created_at,
      }));

      const donations: Donation[] = ((donationsRes.data ?? []) as DonationRow[]).map((d) => ({
        id: d.id,
        ownerId: d.owner_id,
        title: d.title,
        description: d.description,
        year: d.year,
        specialty: d.specialty,
        category: d.category,
        type: d.type,
        priceNote: d.price_note ?? undefined,
        imageUrl: d.image_url ?? undefined,
        telegram: d.telegram ?? undefined,
        status: d.status,
        createdAt: d.created_at,
      }));

      const lectures: Lecture[] = ((lecturesRes.data ?? []) as LectureRow[]).map((l) => ({
        id: l.id,
        ownerId: l.owner_id,
        subjectName: l.subject_name,
        year: l.year,
        specialty: l.specialty,
        fileType: l.file_type,
        url: l.url,
        description: l.description ?? '',
        createdAt: l.created_at,
        editedAt: l.edited_at ?? undefined,
      }));

      const reports: ReportItem[] = ((reportsRes.data ?? []) as ReportRow[]).map((r) => ({
        id: r.id,
        reporterId: r.reporter_id,
        targetType: r.target_type,
        targetId: r.target_id,
        parentPostId: r.parent_post_id ?? undefined,
        previewText: r.preview_text ?? '',
        reason: r.reason,
        status: r.status,
        createdAt: r.created_at,
      }));

      const readNotifIds = new Set(
        ((readsRes.data ?? []) as Array<{ notification_id: string }>).map((r) => r.notification_id)
      );

      const notifications: AppNotification[] = ((notificationsRes.data ?? []) as NotificationRow[]).map(
        (n) => ({
          id: n.id,
          userId: n.user_id,
          targetYear: n.target_year ?? undefined,
          targetSpecialty: n.target_specialty ?? undefined,
          type: n.type,
          title: n.title,
          body: n.body,
          readBy: readNotifIds.has(n.id) ? [activeUserId] : [],
          createdAt: n.created_at,
        })
      );

      const db: AppDatabase = {
        users,
        posts,
        donations,
        lectures,
        reports,
        notifications,
        config,
      };

      saveOfflineSnapshot({
        posts: db.posts,
        donations: db.donations,
        lectures: db.lectures,
        notifications: db.notifications,
        users: db.users,
        config: db.config,
      });

      return { db, fromOfflineCache: false };
    } catch {
      const cached = loadOfflineSnapshot();
      if (cached) {
        return {
          db: {
            users: cached.users ?? [],
            posts: cached.posts ?? [],
            donations: cached.donations ?? [],
            lectures: cached.lectures ?? [],
            reports: [],
            notifications: cached.notifications ?? [],
            config: cached.config ?? createSeedDatabase().config,
          },
          fromOfflineCache: true,
        };
      }
      return { db: emptyDatabase(), fromOfflineCache: true };
    }
  },

  async signInWithGoogle(): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) return error.message || 'تعذر بدء تسجيل الدخول باستخدام Google.';
    return null;
  },

  /**
   * Completes the onboarding for a fresh Google OAuth user: uploads the private
   * university ID card and saves full name, academic year, specialty, and Telegram.
   */
  async completeProfile(
    userId: string,
    payload: {
      fullName: string;
      year: string;
      specialty: string;
      telegram?: string;
      idCardImage: string;
    }
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const cleanFullName = payload.fullName.trim();
    if (cleanFullName.length < 2) return 'يرجى إدخال الاسم الكامل.';
    if (!payload.year || !payload.specialty) {
      return 'يرجى اختيار السنة الدراسية والاختصاص.';
    }
    if (!payload.idCardImage) return 'يرجى إرفاق صورة البطاقة الجامعية للتحقق.';

    try {
      const storagePath = await supabaseStorage.uploadIdCard(userId, payload.idCardImage);
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: cleanFullName,
          year: payload.year,
          specialty: payload.specialty,
          telegram: normalizeTelegramHandle(payload.telegram) || null,
          id_card_object_key: storagePath,
          verification_status: 'pending',
          rejection_reason: null,
          profile_completed: true,
        })
        .eq('id', userId);
      return error ? error.message : null;
    } catch (err) {
      return err instanceof Error ? err.message : 'تعذر حفظ بياناتك ورفع البطاقة الجامعية.';
    }
  },

  async logout(): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
  },

  async reuploadIdCard(userId: string, idCardDataUrl: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    try {
      const storagePath = await supabaseStorage.uploadIdCard(userId, idCardDataUrl);
      const { error } = await supabase
        .from('profiles')
        .update({
          verification_status: 'pending',
          rejection_reason: null,
          id_card_object_key: storagePath,
          profile_completed: true,
        })
        .eq('id', userId);
      return error ? error.message : null;
    } catch (err) {
      return err instanceof Error ? err.message : 'تعذر إعادة رفع البطاقة.';
    }
  },

  async updateProfile(
    userId: string,
    updates: Partial<Pick<UserProfile, 'fullName' | 'year' | 'specialty' | 'telegram' | 'phone' | 'badge'>>
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const payload: Record<string, unknown> = {};
    if (updates.fullName !== undefined) payload.full_name = updates.fullName.trim();
    if (updates.year !== undefined) payload.year = updates.year;
    if (updates.specialty !== undefined) payload.specialty = updates.specialty;
    if (updates.telegram !== undefined) payload.telegram = normalizeTelegramHandle(updates.telegram) || null;
    if (updates.phone !== undefined) payload.phone = updates.phone.trim() || null;
    if (updates.badge !== undefined) {
      const nextBadge = updates.badge === null ? '' : updates.badge.trim();
      payload.badge = nextBadge ? nextBadge : null;
    }

    const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
    return error ? error.message : null;
  },

  async createPost(payload: { authorId: string; tag: string; content: string; images: string[] }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    try {
      const uploadedImages = await Promise.all(
        payload.images.slice(0, 3).map((img) => supabaseStorage.uploadPublicMediaIfNeeded(img))
      );
      const { error } = await supabase.from('posts').insert({
        author_id: payload.authorId,
        tag: payload.tag,
        content: payload.content.trim(),
        images: uploadedImages.filter((u): u is string => Boolean(u)),
      });
      return error ? error.message : null;
    } catch (err) {
      return err instanceof Error ? err.message : 'تعذر نشر المنشور.';
    }
  },

  async updatePost(
    postId: string,
    updates: { content?: string; tag?: string; images?: string[]; isPinned?: boolean; commentsLocked?: boolean },
    markEdited = true
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const payload: Record<string, unknown> = {};
    if (updates.content !== undefined) payload.content = updates.content.trim();
    if (updates.tag !== undefined) payload.tag = updates.tag;
    if (updates.images !== undefined) {
      const uploaded = await Promise.all(
        updates.images.slice(0, 3).map((img) => supabaseStorage.uploadPublicMediaIfNeeded(img))
      );
      payload.images = uploaded.filter((u): u is string => Boolean(u));
    }
    if (updates.isPinned !== undefined) payload.is_pinned = updates.isPinned;
    if (updates.commentsLocked !== undefined) payload.comments_locked = updates.commentsLocked;
    if (markEdited) payload.edited_at = new Date().toISOString();

    const { error } = await supabase.from('posts').update(payload).eq('id', postId);
    return error ? error.message : null;
  },

  async deletePost(postId: string, existingImages: string[] = []): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('posts').delete().eq('id', postId);
    if (error) return error.message;
    await Promise.all(existingImages.map((url) => supabaseStorage.deletePublicMediaUrl(url)));
    return null;
  },

  async toggleLikePost(postId: string, userId: string, currentlyLiked: boolean): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    if (currentlyLiked) {
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('post_id', postId)
        .eq('user_id', userId);
      return error ? error.message : null;
    }
    const { error } = await supabase.from('likes').insert({ post_id: postId, user_id: userId });
    return error ? error.message : null;
  },

  async addComment(payload: {
    postId: string;
    authorId: string;
    postAuthorId?: string;
    commenterName?: string;
    content: string;
    imageUrl?: string;
  }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    try {
      const uploadedUrl = await supabaseStorage.uploadPublicMediaIfNeeded(payload.imageUrl);
      const { error } = await supabase.from('comments').insert({
        post_id: payload.postId,
        author_id: payload.authorId,
        content: payload.content.trim(),
        image_url: uploadedUrl ?? null,
      });
      if (error) return error.message;

      if (payload.postAuthorId && payload.postAuthorId !== payload.authorId) {
        await supabase.from('notifications').insert({
          user_id: payload.postAuthorId,
          type: 'comment',
          title: `تعليق جديد من ${payload.commenterName ?? 'طالب'}`,
          body: payload.content.trim().slice(0, 90) || 'أرفق صورة في تعليقه على منشورك.',
        });
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'تعذر إضافة التعليق.';
    }
  },

  async deleteComment(commentId: string, imageUrl?: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('comments').delete().eq('id', commentId);
    if (error) return error.message;
    if (imageUrl) await supabaseStorage.deletePublicMediaUrl(imageUrl);
    return null;
  },

  async createDonation(payload: {
    ownerId: string;
    title: string;
    description: string;
    year: string;
    specialty: string;
    category: DonationCategory;
    type: DonationType;
    priceNote?: string;
    imageUrl?: string;
    telegram?: string;
  }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    try {
      const uploadedUrl = await supabaseStorage.uploadPublicMediaIfNeeded(payload.imageUrl);
      const { error } = await supabase.from('donations').insert({
        owner_id: payload.ownerId,
        title: payload.title.trim(),
        description: payload.description.trim(),
        year: payload.year,
        specialty: payload.specialty,
        category: payload.category,
        type: payload.type,
        price_note: payload.priceNote?.trim() || null,
        image_url: uploadedUrl ?? null,
        telegram: normalizeTelegramHandle(payload.telegram) || null,
        status: 'available',
      });
      return error ? error.message : null;
    } catch (err) {
      return err instanceof Error ? err.message : 'تعذر إضافة التبرع.';
    }
  },

  async updateDonation(
    donationId: string,
    updates: Partial<
      Pick<
        Donation,
        'title' | 'description' | 'year' | 'specialty' | 'category' | 'type' | 'priceNote' | 'telegram' | 'imageUrl' | 'status'
      >
    >
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const payload: Record<string, unknown> = {};
    if (updates.title !== undefined) payload.title = updates.title.trim();
    if (updates.description !== undefined) payload.description = updates.description.trim();
    if (updates.year !== undefined) payload.year = updates.year;
    if (updates.specialty !== undefined) payload.specialty = updates.specialty;
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.type !== undefined) payload.type = updates.type;
    if (updates.priceNote !== undefined) payload.price_note = updates.priceNote.trim() || null;
    if (updates.telegram !== undefined) payload.telegram = normalizeTelegramHandle(updates.telegram) || null;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.imageUrl !== undefined) {
      payload.image_url = (await supabaseStorage.uploadPublicMediaIfNeeded(updates.imageUrl)) ?? null;
    }
    const { error } = await supabase.from('donations').update(payload).eq('id', donationId);
    return error ? error.message : null;
  },

  async deleteDonation(donationId: string, imageUrl?: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('donations').delete().eq('id', donationId);
    if (error) return error.message;
    if (imageUrl) await supabaseStorage.deletePublicMediaUrl(imageUrl);
    return null;
  },

  async createLecture(payload: {
    ownerId: string;
    subjectName: string;
    year: string;
    specialty: string;
    fileType: LectureFileType;
    url: string;
    description: string;
  }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const safeUrl = sanitizeExternalUrl(payload.url);
    if (!payload.subjectName.trim()) return 'يرجى إدخال اسم المادة.';
    if (!safeUrl) return 'يرجى إدخال رابط Google Drive أو Telegram صحيح.';

    const { error } = await supabase.from('lectures').insert({
      owner_id: payload.ownerId,
      subject_name: payload.subjectName.trim(),
      year: payload.year,
      specialty: payload.specialty,
      file_type: payload.fileType,
      url: safeUrl,
      description: payload.description.trim(),
    });
    return error ? error.message : null;
  },

  async updateLecture(
    lectureId: string,
    updates: {
      subjectName: string;
      year: string;
      specialty: string;
      fileType: LectureFileType;
      url: string;
      description: string;
    }
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const safeUrl = sanitizeExternalUrl(updates.url);
    if (!updates.subjectName.trim()) return 'يرجى إدخال اسم المادة.';
    if (!safeUrl) return 'يرجى إدخال رابط Google Drive أو Telegram صحيح.';

    const { error } = await supabase
      .from('lectures')
      .update({
        subject_name: updates.subjectName.trim(),
        year: updates.year,
        specialty: updates.specialty,
        file_type: updates.fileType,
        url: safeUrl,
        description: updates.description.trim(),
        edited_at: new Date().toISOString(),
      })
      .eq('id', lectureId);
    return error ? error.message : null;
  },

  async deleteLecture(lectureId: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('lectures').delete().eq('id', lectureId);
    return error ? error.message : null;
  },

  async createReport(payload: {
    reporterId: string;
    targetType: ReportTargetType;
    targetId: string;
    parentPostId?: string;
    previewText: string;
    reason: string;
  }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('reports').insert({
      reporter_id: payload.reporterId,
      target_type: payload.targetType,
      target_id: payload.targetId,
      parent_post_id: payload.parentPostId ?? null,
      preview_text: payload.previewText.slice(0, 100),
      reason: payload.reason.trim(),
      status: 'open',
    });
    return error ? error.message : null;
  },

  async updateReportStatus(
    reportId: string,
    status: 'resolved' | 'dismissed',
    reviewerId?: string
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase
      .from('reports')
      .update({
        status,
        reviewed_by: reviewerId ?? null,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', reportId);
    return error ? error.message : null;
  },

  async approveStudentCard(userId: string, idCardStoragePath?: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    // Approve first so a failed profile update can never destroy the pending ID card.
    const { error } = await supabase
      .from('profiles')
      .update({
        verification_status: 'approved',
        rejection_reason: null,
        id_card_object_key: null,
      })
      .eq('id', userId);
    if (error) return error.message;

    // Delete private ID card object immediately from Supabase Storage ('id-cards' bucket)
    if (idCardStoragePath) {
      await supabaseStorage.deleteIdCard(idCardStoragePath);
    }

    await supabase.from('notifications').insert({
      user_id: userId,
      type: 'verification',
      title: 'تم توثيق وتفعيل حسابك',
      body: 'وافقت الإدارة على بطاقتك الجامعية وتم حذف صورتها من الخادم تلقائياً. يمكنك الآن المشاركة في الهمك.',
    });
    return null;
  },

  async rejectStudentCard(userId: string, reason: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const cleanReason = reason.trim() || 'الصورة غير واضحة، يرجى إعادة تصوير البطاقة بإضاءة جيدة.';
    const { error } = await supabase
      .from('profiles')
      .update({
        verification_status: 'rejected',
        rejection_reason: cleanReason,
      })
      .eq('id', userId);
    if (error) return error.message;

    await supabase.from('notifications').insert({
      user_id: userId,
      type: 'verification',
      title: 'طلب توثيق البطاقة يحتاج مراجعة',
      body: `السبب: ${cleanReason}`,
    });
    return null;
  },

  async setAdminRole(
    userId: string,
    isAdmin: boolean,
    permissions: AdminPermissions,
    scope?: AdminScope
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase
      .from('profiles')
      .update({
        role: isAdmin ? 'admin' : 'student',
        admin_permissions: isAdmin
          ? permissions
          : { cards: false, content: false, lectures: false, full: false },
        admin_scope: isAdmin ? scope ?? createFullAdminScope() : null,
        badge: isAdmin ? 'مشرف' : null,
      })
      .eq('id', userId);
    return error ? error.message : null;
  },

  async toggleBanUser(userId: string, nextBanned: boolean): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase
      .from('profiles')
      .update({ is_banned: nextBanned })
      .eq('id', userId);
    return error ? error.message : null;
  },

  async deleteUser(
    userId: string,
    cleanup?: { idCardStoragePath?: string | null; mediaUrls?: Array<string | undefined | null> }
  ): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    // Super-admin RPC removes the auth.users row (cascades to profile & content).
    const { error } = await supabase.rpc('admin_delete_user', { target_user_id: userId });
    if (error) return error.message;

    // Clean up private ID card + public media objects (super_admin can delete by path).
    if (cleanup?.idCardStoragePath) {
      await supabaseStorage.deleteIdCard(cleanup.idCardStoragePath);
    }
    const mediaUrls = Array.from(
      new Set((cleanup?.mediaUrls ?? []).filter((u): u is string => Boolean(u)))
    );
    await Promise.all(mediaUrls.map((url) => supabaseStorage.deletePublicMediaUrl(url)));
    return null;
  },

  async promoteAllStudentsOneYear(): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.rpc('promote_all_students_one_year');
    return error ? error.message : null;
  },

  async updateConfig(config: AppConfig, updatedBy?: string): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const rows = [
      { key: 'years', value: config.years, updated_by: updatedBy ?? null },
      { key: 'specialties', value: config.specialties, updated_by: updatedBy ?? null },
      { key: 'post_tags', value: config.postTags, updated_by: updatedBy ?? null },
      {
        key: 'allow_students_add_lectures',
        value: config.allowStudentsAddLectures,
        updated_by: updatedBy ?? null,
      },
    ];
    const { error } = await supabase.from('app_config').upsert(rows, { onConflict: 'key' });
    return error ? error.message : null;
  },

  async sendBroadcast(payload: {
    title: string;
    body: string;
    targetYear: string;
    targetSpecialty: string;
  }): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase غير مفعّل.';
    const { error } = await supabase.from('notifications').insert({
      user_id: null,
      target_year: payload.targetYear === 'الكل' ? null : payload.targetYear,
      target_specialty: payload.targetSpecialty === 'الكل' ? null : payload.targetSpecialty,
      type: 'broadcast',
      title: payload.title.trim(),
      body: payload.body.trim(),
    });
    return error ? error.message : null;
  },

  async markAllNotificationsRead(userId: string, notifIds: string[]): Promise<string | null> {
    const supabase = getSupabaseClient();
    if (!supabase || notifIds.length === 0) return null;
    const rows = notifIds.map((notification_id) => ({ notification_id, user_id: userId }));
    const { error } = await supabase
      .from('notification_reads')
      .upsert(rows, { onConflict: 'notification_id,user_id', ignoreDuplicates: true });
    return error ? error.message : null;
  },
};

/** Empty database (default config only) used before remote data loads / when unconfigured. */
export function createEmptyDatabase(): AppDatabase {
  return emptyDatabase(createSeedDatabase().config);
}

// -------------------------------------------------------------------------
// Local Mock Database Layer (Development-only preview: import.meta.env.DEV)
// -------------------------------------------------------------------------
function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function loadDatabase(): AppDatabase {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const seed = createSeedDatabase();
      persistDatabase(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.posts)) {
      const seed = createSeedDatabase();
      persistDatabase(seed);
      return seed;
    }
    const seed = createSeedDatabase();
    const hydrated: AppDatabase = {
      users: parsed.users.map((u) => ({
        ...u,
        adminPermissions: {
          cards: !!u.adminPermissions?.cards,
          content: !!u.adminPermissions?.content,
          lectures: !!u.adminPermissions?.lectures || u.role === 'super_admin',
          full: !!u.adminPermissions?.full,
        },
        adminScope:
          u.role === 'super_admin'
            ? createFullAdminScope()
            : u.adminScope ?? (u.role === 'admin' ? createFullAdminScope() : undefined),
        profileCompleted: u.profileCompleted ?? true,
      })),
      posts: parsed.posts,
      donations: Array.isArray(parsed.donations) ? parsed.donations : seed.donations,
      lectures: Array.isArray(parsed.lectures) ? parsed.lectures : seed.lectures,
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      config: {
        years: parsed.config?.years?.length ? parsed.config.years : seed.config.years,
        specialties: parsed.config?.specialties?.length
          ? parsed.config.specialties
          : seed.config.specialties,
        postTags: parsed.config?.postTags?.length ? parsed.config.postTags : seed.config.postTags,
        allowStudentsAddLectures:
          parsed.config?.allowStudentsAddLectures !== undefined
            ? parsed.config.allowStudentsAddLectures
            : true,
      },
    };
    return hydrated;
  } catch {
    return createSeedDatabase();
  }
}

export function persistDatabase(db: AppDatabase): void {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // Handle storage quota limits gracefully
  }
  saveOfflineSnapshot({
    posts: db.posts,
    donations: db.donations,
    lectures: db.lectures,
    notifications: db.notifications,
    users: db.users,
    config: db.config,
  });
}

export function getSessionUserId(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setSessionUserId(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(SESSION_KEY, userId);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getStoredTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function setStoredTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export const api = {
  // AUTH
  login(db: AppDatabase, email: string, password: string): { user?: UserProfile; error?: string } {
    const cleanEmail = email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) return { error: 'البريد الإلكتروني غير مسجل في المنصة.' };
    if (user.password && user.password !== password) {
      return { error: 'كلمة السر غير صحيحة.' };
    }
    if (user.isBanned) {
      return { error: 'تم حظر هذا الحساب من قبل إدارة الكلية.' };
    }
    return { user };
  },

  signUp(
    db: AppDatabase,
    payload: {
      fullName: string;
      email: string;
      password: string;
      year: string;
      specialty: string;
      telegram?: string;
      phone?: string;
      idCardImage: string;
    }
  ): { db: AppDatabase; user?: UserProfile; error?: string } {
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!payload.fullName.trim()) return { db, error: 'يرجى إدخال الاسم الكامل.' };
    if (!cleanEmail.includes('@')) return { db, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
    if (payload.password.length < 6) return { db, error: 'كلمة السر يجب أن تكون 6 أحرف على الأقل.' };
    if (!payload.idCardImage) return { db, error: 'يرجى إرفاق صورة البطاقة الجامعية للتحقق.' };
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { db, error: 'هذا البريد الإلكتروني مسجل مسبقاً.' };
    }

    const newUser: UserProfile = {
      id: uid('u'),
      email: cleanEmail,
      password: payload.password,
      fullName: payload.fullName.trim(),
      year: payload.year,
      specialty: payload.specialty,
      telegram: normalizeTelegramHandle(payload.telegram) || undefined,
      phone: payload.phone?.trim() || undefined,
      role: 'student',
      adminPermissions: { cards: false, content: false, lectures: false, full: false },
      verificationStatus: 'pending',
      idCardImage: payload.idCardImage,
      isBanned: false,
      profileCompleted: true,
      createdAt: new Date().toISOString(),
    };

    const nextDb: AppDatabase = {
      ...db,
      users: [newUser, ...db.users],
    };
    persistDatabase(nextDb);
    return { db: nextDb, user: newUser };
  },

  reuploadIdCard(db: AppDatabase, userId: string, idCardImage: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              idCardImage,
              verificationStatus: 'pending',
              rejectionReason: undefined,
              profileCompleted: true,
            }
          : u
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  completeProfile(
    db: AppDatabase,
    userId: string,
    payload: {
      fullName: string;
      year: string;
      specialty: string;
      telegram?: string;
      idCardImage: string;
    }
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              fullName: payload.fullName.trim(),
              year: payload.year,
              specialty: payload.specialty,
              telegram: normalizeTelegramHandle(payload.telegram) || undefined,
              idCardImage: payload.idCardImage,
              verificationStatus: 'pending',
              rejectionReason: undefined,
              profileCompleted: true,
            }
          : u
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  updateProfile(
    db: AppDatabase,
    userId: string,
    updates: Partial<Pick<UserProfile, 'fullName' | 'year' | 'specialty' | 'telegram' | 'phone' | 'badge'>>
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              ...updates,
              badge:
                updates.badge !== undefined
                  ? updates.badge || undefined
                  : u.badge,
              telegram:
                updates.telegram !== undefined
                  ? normalizeTelegramHandle(updates.telegram) || undefined
                  : u.telegram,
            }
          : u
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // POSTS
  createPost(
    db: AppDatabase,
    payload: { authorId: string; tag: string; content: string; images: string[] }
  ): AppDatabase {
    const post: Post = {
      id: uid('p'),
      authorId: payload.authorId,
      tag: payload.tag,
      content: payload.content.trim(),
      images: payload.images.slice(0, 3),
      likedBy: [],
      comments: [],
      isPinned: false,
      commentsLocked: false,
      createdAt: new Date().toISOString(),
    };
    const nextDb: AppDatabase = {
      ...db,
      posts: [post, ...db.posts],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  updatePost(
    db: AppDatabase,
    postId: string,
    updates: { content?: string; tag?: string; images?: string[]; isPinned?: boolean; commentsLocked?: boolean },
    markEdited = true
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      posts: db.posts.map((p) =>
        p.id === postId
          ? {
              ...p,
              ...updates,
              editedAt: markEdited ? new Date().toISOString() : p.editedAt,
            }
          : p
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  deletePost(db: AppDatabase, postId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      posts: db.posts.filter((p) => p.id !== postId),
      reports: db.reports.filter((r) => r.targetId !== postId && r.parentPostId !== postId),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  toggleLikePost(db: AppDatabase, postId: string, userId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      posts: db.posts.map((p) => {
        if (p.id !== postId) return p;
        const exists = p.likedBy.includes(userId);
        return {
          ...p,
          likedBy: exists ? p.likedBy.filter((id) => id !== userId) : [...p.likedBy, userId],
        };
      }),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  addComment(
    db: AppDatabase,
    payload: { postId: string; authorId: string; content: string; imageUrl?: string }
  ): AppDatabase {
    const comment: PostComment = {
      id: uid('c'),
      postId: payload.postId,
      authorId: payload.authorId,
      content: payload.content.trim(),
      imageUrl: payload.imageUrl,
      createdAt: new Date().toISOString(),
    };
    const post = db.posts.find((p) => p.id === payload.postId);
    const commenter = db.users.find((u) => u.id === payload.authorId);

    const nextNotifications = [...db.notifications];
    if (post && post.authorId !== payload.authorId) {
      nextNotifications.unshift({
        id: uid('n'),
        userId: post.authorId,
        type: 'comment',
        title: `تعليق جديد من ${commenter?.fullName ?? 'طالب'}`,
        body: payload.content.trim().slice(0, 90) || 'أرفق صورة في تعليقه على منشورك.',
        readBy: [],
        createdAt: new Date().toISOString(),
      });
    }

    const nextDb: AppDatabase = {
      ...db,
      posts: db.posts.map((p) =>
        p.id === payload.postId ? { ...p, comments: [...p.comments, comment] } : p
      ),
      notifications: nextNotifications,
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  deleteComment(db: AppDatabase, postId: string, commentId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      posts: db.posts.map((p) =>
        p.id === postId
          ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
          : p
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // DONATIONS
  createDonation(
    db: AppDatabase,
    payload: {
      ownerId: string;
      title: string;
      description: string;
      year: string;
      specialty: string;
      category: DonationCategory;
      type: DonationType;
      priceNote?: string;
      imageUrl?: string;
      telegram?: string;
    }
  ): AppDatabase {
    const donation: Donation = {
      id: uid('d'),
      ownerId: payload.ownerId,
      title: payload.title.trim(),
      description: payload.description.trim(),
      year: payload.year,
      specialty: payload.specialty,
      category: payload.category,
      type: payload.type,
      priceNote: payload.priceNote?.trim() || undefined,
      imageUrl: payload.imageUrl,
      telegram: normalizeTelegramHandle(payload.telegram) || undefined,
      status: 'available',
      createdAt: new Date().toISOString(),
    };
    const nextDb: AppDatabase = {
      ...db,
      donations: [donation, ...db.donations],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  updateDonation(
    db: AppDatabase,
    donationId: string,
    updates: Partial<
      Pick<
        Donation,
        'title' | 'description' | 'year' | 'specialty' | 'category' | 'type' | 'priceNote' | 'telegram' | 'imageUrl' | 'status'
      >
    >
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      donations: db.donations.map((d) =>
        d.id === donationId
          ? {
              ...d,
              ...updates,
              telegram:
                updates.telegram !== undefined
                  ? normalizeTelegramHandle(updates.telegram) || undefined
                  : d.telegram,
            }
          : d
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  toggleDonationStatus(db: AppDatabase, donationId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      donations: db.donations.map((d) =>
        d.id === donationId
          ? { ...d, status: (d.status === 'available' ? 'completed' : 'available') as DonationStatus }
          : d
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  deleteDonation(db: AppDatabase, donationId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      donations: db.donations.filter((d) => d.id !== donationId),
      reports: db.reports.filter((r) => r.targetId !== donationId),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // LECTURES ARCHIVE
  createLecture(
    db: AppDatabase,
    payload: {
      ownerId: string;
      subjectName: string;
      year: string;
      specialty: string;
      fileType: LectureFileType;
      url: string;
      description: string;
    }
  ): { db: AppDatabase; error?: string } {
    const safeUrl = sanitizeExternalUrl(payload.url);
    if (!payload.subjectName.trim()) {
      return { db, error: 'يرجى إدخال اسم المادة.' };
    }
    if (!safeUrl) {
      return { db, error: 'يرجى إدخال رابط Google Drive أو Telegram صحيح.' };
    }
    const lecture: Lecture = {
      id: uid('lec'),
      ownerId: payload.ownerId,
      subjectName: payload.subjectName.trim(),
      year: payload.year,
      specialty: payload.specialty,
      fileType: payload.fileType,
      url: safeUrl,
      description: payload.description.trim(),
      createdAt: new Date().toISOString(),
    };
    const nextDb: AppDatabase = {
      ...db,
      lectures: [lecture, ...db.lectures],
    };
    persistDatabase(nextDb);
    return { db: nextDb };
  },

  updateLecture(
    db: AppDatabase,
    lectureId: string,
    updates: {
      subjectName: string;
      year: string;
      specialty: string;
      fileType: LectureFileType;
      url: string;
      description: string;
    }
  ): { db: AppDatabase; error?: string } {
    const safeUrl = sanitizeExternalUrl(updates.url);
    if (!updates.subjectName.trim()) {
      return { db, error: 'يرجى إدخال اسم المادة.' };
    }
    if (!safeUrl) {
      return { db, error: 'يرجى إدخال رابط Google Drive أو Telegram صحيح.' };
    }
    const nextDb: AppDatabase = {
      ...db,
      lectures: db.lectures.map((lec) =>
        lec.id === lectureId
          ? {
              ...lec,
              subjectName: updates.subjectName.trim(),
              year: updates.year,
              specialty: updates.specialty,
              fileType: updates.fileType,
              url: safeUrl,
              description: updates.description.trim(),
              editedAt: new Date().toISOString(),
            }
          : lec
      ),
    };
    persistDatabase(nextDb);
    return { db: nextDb };
  },

  deleteLecture(db: AppDatabase, lectureId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      lectures: db.lectures.filter((l) => l.id !== lectureId),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // REPORTS
  createReport(
    db: AppDatabase,
    payload: {
      reporterId: string;
      targetType: ReportTargetType;
      targetId: string;
      parentPostId?: string;
      previewText: string;
      reason: string;
    }
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      reports: [
        {
          id: uid('r'),
          reporterId: payload.reporterId,
          targetType: payload.targetType,
          targetId: payload.targetId,
          parentPostId: payload.parentPostId,
          previewText: payload.previewText.slice(0, 100),
          reason: payload.reason.trim(),
          status: 'open',
          createdAt: new Date().toISOString(),
        },
        ...db.reports,
      ],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  updateReportStatus(db: AppDatabase, reportId: string, status: 'resolved' | 'dismissed'): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      reports: db.reports.map((r) => (r.id === reportId ? { ...r, status } : r)),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // ADMIN VERIFICATION
  approveStudentCard(db: AppDatabase, userId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              verificationStatus: 'approved',
              rejectionReason: undefined,
              // Immediately delete confidential university ID card image upon approval
              idCardImage: undefined,
              idCardStoragePath: undefined,
            }
          : u
      ),
      notifications: [
        {
          id: uid('n'),
          userId,
          type: 'verification',
          title: 'تم توثيق وتفعيل حسابك',
          body: 'وافقت الإدارة على بطاقتك الجامعية وتم حذف صورتها من الخادم تلقائياً. يمكنك الآن المشاركة في الهمك.',
          readBy: [],
          createdAt: new Date().toISOString(),
        },
        ...db.notifications,
      ],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  rejectStudentCard(db: AppDatabase, userId: string, reason: string): AppDatabase {
    const cleanReason = reason.trim() || 'الصورة غير واضحة، يرجى إعادة تصوير البطاقة بإضاءة جيدة.';
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              verificationStatus: 'rejected',
              rejectionReason: cleanReason,
            }
          : u
      ),
      notifications: [
        {
          id: uid('n'),
          userId,
          type: 'verification',
          title: 'طلب توثيق البطاقة يحتاج مراجعة',
          body: `السبب: ${cleanReason}`,
          readBy: [],
          createdAt: new Date().toISOString(),
        },
        ...db.notifications,
      ],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // ADMIN USER & ROLE MANAGEMENT
  setAdminRole(
    db: AppDatabase,
    userId: string,
    isAdmin: boolean,
    permissions: AdminPermissions,
    scope?: AdminScope
  ): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) => {
        if (u.id !== userId || u.role === 'super_admin') return u;
        return {
          ...u,
          role: isAdmin ? 'admin' : 'student',
          adminPermissions: isAdmin
            ? permissions
            : { cards: false, content: false, lectures: false, full: false },
          adminScope: isAdmin ? scope ?? u.adminScope ?? createFullAdminScope() : undefined,
          badge: isAdmin ? u.badge || 'مشرف' : u.badge === 'مشرف' ? undefined : u.badge,
        };
      }),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  toggleBanUser(db: AppDatabase, userId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) =>
        u.id === userId && u.role !== 'super_admin' ? { ...u, isBanned: !u.isBanned } : u
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  deleteUser(db: AppDatabase, userId: string): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.filter((u) => u.id !== userId || u.role === 'super_admin'),
      posts: db.posts.filter((p) => p.authorId !== userId),
      donations: db.donations.filter((d) => d.ownerId !== userId),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  promoteAllStudentsOneYear(db: AppDatabase): AppDatabase {
    const nextDb: AppDatabase = {
      ...db,
      users: db.users.map((u) => {
        if (u.role === 'super_admin' || u.verificationStatus !== 'approved') return u;
        return {
          ...u,
          year: getNextAcademicYear(u.year, db.config.years),
        };
      }),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  // CONFIG
  updateConfig(db: AppDatabase, config: AppConfig): AppDatabase {
    const nextDb: AppDatabase = { ...db, config };
    persistDatabase(nextDb);
    return nextDb;
  },

  // NOTIFICATIONS
  sendBroadcast(
    db: AppDatabase,
    payload: { title: string; body: string; targetYear: string; targetSpecialty: string }
  ): AppDatabase {
    const notif: AppNotification = {
      id: uid('n'),
      userId: null,
      targetYear: payload.targetYear,
      targetSpecialty: payload.targetSpecialty,
      type: 'broadcast',
      title: payload.title.trim(),
      body: payload.body.trim(),
      readBy: [],
      createdAt: new Date().toISOString(),
    };
    const nextDb: AppDatabase = {
      ...db,
      notifications: [notif, ...db.notifications],
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  markAllNotificationsRead(db: AppDatabase, userId: string, notifIds: string[]): AppDatabase {
    const idSet = new Set(notifIds);
    const nextDb: AppDatabase = {
      ...db,
      notifications: db.notifications.map((n) =>
        idSet.has(n.id) && !n.readBy.includes(userId)
          ? { ...n, readBy: [...n.readBy, userId] }
          : n
      ),
    };
    persistDatabase(nextDb);
    return nextDb;
  },

  resetDemoData(): AppDatabase {
    const seed = createSeedDatabase();
    persistDatabase(seed);
    return seed;
  },
};
