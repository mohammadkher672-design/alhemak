import type {
  AdminScope,
  AppConfig,
  AppNotification,
  Donation,
  DonationCategory,
  DonationStatus,
  DonationType,
  Lecture,
  LectureFileType,
  Post,
  UserProfile,
} from '../types';

export interface PostFilterOptions {
  tag: string;
  query: string;
  usersById: Record<string, UserProfile>;
}

export interface DonationFilterOptions {
  year: string;
  specialty: string;
  category: DonationCategory | 'all';
  type: DonationType | 'all';
  status?: DonationStatus | 'all';
  query: string;
}

export interface LectureFilterOptions {
  year: string;
  specialty: string;
  fileType: LectureFileType | 'all';
  query: string;
}

export function createFullAdminScope(): AdminScope {
  return {
    allYears: true,
    years: [],
    allSpecialties: true,
    specialties: [],
  };
}

/**
 * Filter and sort posts: pinned posts always appear first, then newest first.
 */
export function filterAndSortPosts(posts: Post[], options: PostFilterOptions): Post[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return posts
    .filter((post) => {
      if (options.tag !== 'الكل' && post.tag !== options.tag) {
        return false;
      }
      if (!normalizedQuery) return true;
      const author = options.usersById[post.authorId];
      const haystack = [
        post.content,
        post.tag,
        author?.fullName ?? '',
        author?.specialty ?? '',
        author?.year ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    })
    .slice()
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

/**
 * Filter donations by year, specialty, category, type, status, and keyword.
 * Available items sort above completed items, newest first within each group.
 */
export function filterAndSortDonations(
  donations: Donation[],
  options: DonationFilterOptions
): Donation[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return donations
    .filter((item) => {
      if (options.year !== 'الكل' && item.year !== options.year) return false;
      if (options.specialty !== 'الكل' && item.specialty !== options.specialty) return false;
      if (options.category !== 'all' && item.category !== options.category) return false;
      if (options.type !== 'all' && item.type !== options.type) return false;
      if (options.status && options.status !== 'all' && item.status !== options.status) return false;
      if (!normalizedQuery) return true;
      const haystack = `${item.title} ${item.description} ${item.specialty} ${item.year}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    })
    .slice()
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'available' ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

/**
 * Filter and sort Lectures Archive by year, specialty, fileType, and keyword.
 */
export function filterAndSortLectures(
  lectures: Lecture[],
  options: LectureFilterOptions
): Lecture[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return lectures
    .filter((lec) => {
      if (options.year !== 'الكل' && lec.year !== options.year) return false;
      if (options.specialty !== 'الكل' && lec.specialty !== options.specialty) return false;
      if (options.fileType !== 'all' && lec.fileType !== options.fileType) return false;
      if (!normalizedQuery) return true;
      const haystack = `${lec.subjectName} ${lec.description} ${lec.year} ${lec.specialty}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    })
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Check if a user can access the Admin dashboard.
 */
export function canAccessAdminPanel(user: UserProfile | null): boolean {
  if (!user || user.isBanned) return false;
  return user.role === 'admin' || user.role === 'super_admin';
}

/**
 * Check whether an admin's scope covers a given (year, specialty) pair.
 * super_admin and full-permission admins without restrictions cover everything.
 */
export function isWithinAdminScope(
  user: UserProfile | null,
  target: { year?: string; specialty?: string }
): boolean {
  if (!user || user.isBanned) return false;
  if (user.role === 'super_admin') return true;
  if (user.role !== 'admin') return false;

  const scope = user.adminScope;
  if (!scope) return true;

  const yearOk =
    scope.allYears ||
    !target.year ||
    scope.years.includes(target.year);

  const specOk =
    scope.allSpecialties ||
    !target.specialty ||
    scope.specialties.includes(target.specialty);

  return yearOk && specOk;
}

export function canReviewCards(user: UserProfile | null): boolean {
  if (!user || user.isBanned) return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && (user.adminPermissions.full || user.adminPermissions.cards);
}

export function canReviewCardForUser(admin: UserProfile | null, student: UserProfile): boolean {
  return canReviewCards(admin) && isWithinAdminScope(admin, { year: student.year, specialty: student.specialty });
}

export function canManageContent(user: UserProfile | null): boolean {
  if (!user || user.isBanned) return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && (user.adminPermissions.full || user.adminPermissions.content);
}

export function canManageLectures(user: UserProfile | null): boolean {
  if (!user || user.isBanned) return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && (user.adminPermissions.full || user.adminPermissions.lectures);
}

export function canAddLecture(user: UserProfile | null, config: Pick<AppConfig, 'allowStudentsAddLectures'>): boolean {
  if (!user || user.isBanned) return false;
  if (user.role === 'super_admin' || canManageLectures(user)) return true;
  if (user.verificationStatus !== 'approved') return false;
  return config.allowStudentsAddLectures !== false;
}

export function canManageAdmins(user: UserProfile | null): boolean {
  if (!user || user.isBanned) return false;
  return user.role === 'super_admin';
}

export function canEditOrDeletePost(
  user: UserProfile | null,
  post: Post,
  author?: UserProfile
): boolean {
  if (!user || user.isBanned) return false;
  if (user.id === post.authorId) return true;
  if (!canManageContent(user)) return false;
  if (!author) return user.role === 'super_admin';
  return isWithinAdminScope(user, { year: author.year, specialty: author.specialty });
}

export function canEditOrDeleteDonation(user: UserProfile | null, donation: Donation): boolean {
  if (!user || user.isBanned) return false;
  if (user.id === donation.ownerId) return true;
  return (
    canManageContent(user) &&
    isWithinAdminScope(user, { year: donation.year, specialty: donation.specialty })
  );
}

export function canEditOrDeleteLecture(user: UserProfile | null, lecture: Lecture): boolean {
  if (!user || user.isBanned) return false;
  if (user.id === lecture.ownerId) return true;
  return (
    canManageLectures(user) &&
    isWithinAdminScope(user, { year: lecture.year, specialty: lecture.specialty })
  );
}

/**
 * Validate a Google Drive, Telegram, or safe HTTPS resource URL.
 * Only HTTPS links are accepted (plain http:// and javascript:/data: links are rejected).
 */
export function sanitizeExternalUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https:\/\//i.test(trimmed)) {
    return null;
  }
  const candidate = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function detectLinkSourceLabel(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('drive.google.com') || lower.includes('docs.google.com')) {
    return 'Google Drive';
  }
  if (lower.includes('t.me') || lower.includes('telegram.me')) {
    return 'Telegram';
  }
  return 'رابط خارجي';
}

export function getLectureFileTypeLabelAr(type: LectureFileType): string {
  switch (type) {
    case 'lecture':
      return 'محاضرة';
    case 'notes':
      return 'نوطة';
    case 'past_exams':
      return 'أسئلة دورات';
  }
}

export function formatAdminScopeSummary(scope?: AdminScope): string {
  if (!scope) return 'كل السنوات · كل الاختصاصات';
  const yText =
    scope.allYears || scope.years.length === 0 ? 'كل السنوات' : scope.years.join('، ');
  const sText =
    scope.allSpecialties || scope.specialties.length === 0
      ? 'كل الاختصاصات'
      : scope.specialties.join('، ');
  return `${sText} · ${yText}`;
}

/**
 * Normalize a Telegram handle into a safe https://t.me/username link.
 */
export function buildTelegramUrl(handle?: string): string | null {
  if (!handle) return null;
  const cleaned = handle
    .trim()
    .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
  // Short handles (e.g. "@mk") are still valid for linking; keep only URL-safe chars.
  if (!cleaned) return null;
  return `https://t.me/${cleaned}`;
}

export function normalizeTelegramHandle(handle?: string): string {
  if (!handle) return '';
  const cleaned = handle
    .trim()
    .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
  return cleaned ? `@${cleaned}` : '';
}

/**
 * Format Arabic relative timestamp cleanly.
 */
export function formatRelativeTimeAr(isoDate: string, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `منذ ${diffHours} س`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'أمس';
  if (diffDays < 30) return `منذ ${diffDays} ي`;
  const diffMonths = Math.floor(diffDays / 30);
  return `منذ ${diffMonths} شهر`;
}

/**
 * Filter notifications visible to a specific user (direct + targeted broadcasts).
 */
export function getVisibleNotifications(
  notifications: AppNotification[],
  user: UserProfile
): AppNotification[] {
  return notifications
    .filter((n) => {
      if (n.userId === user.id) return true;
      if (n.userId !== null) return false;
      const yearMatch = !n.targetYear || n.targetYear === 'الكل' || n.targetYear === user.year;
      const specMatch =
        !n.targetSpecialty || n.targetSpecialty === 'الكل' || n.targetSpecialty === user.specialty;
      return yearMatch && specMatch;
    })
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Compute next academic year in the sequence for batch promotion.
 */
export function getNextAcademicYear(currentYear: string, orderedYears: string[]): string {
  const idx = orderedYears.indexOf(currentYear);
  if (idx === -1 || idx >= orderedYears.length - 1) return currentYear;
  return orderedYears[idx + 1];
}

export function getCategoryLabelAr(cat: DonationCategory): string {
  switch (cat) {
    case 'book':
      return 'كتاب';
    case 'notes':
      return 'نوطة ومراجع';
    case 'electronics':
      return 'قطع إلكترونية ومخبر';
  }
}

export function getDonationTypeLabelAr(type: DonationType): string {
  switch (type) {
    case 'free':
      return 'تبرع مجاني';
    case 'exchange':
      return 'تبادل';
    case 'nominal':
      return 'سعر رمزي';
  }
}
