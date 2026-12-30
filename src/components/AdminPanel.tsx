import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Ban,
  BarChart3,
  BookOpen,
  Check,
  FileText,
  IdCard,
  Lock,
  Megaphone,
  Pin,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminPermissions,
  AdminScope,
  AppConfig,
  AppDatabase,
  UserProfile,
} from '../types';
import {
  canManageAdmins,
  canManageContent,
  canManageLectures,
  canReviewCardForUser,
  canReviewCards,
  createFullAdminScope,
  formatAdminScopeSummary,
  formatRelativeTimeAr,
  getLectureFileTypeLabelAr,
  isWithinAdminScope,
} from '../utils/logic';
import { ConfirmDialog, SafeImage } from './SharedUI';
import { getSupabaseClient, isBackendConfigured, supabaseStorage } from '../services/api';

function IdCardImagePreview({ student }: { student: UserProfile }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (student.idCardStoragePath && isBackendConfigured()) {
      setLoading(true);
      supabaseStorage
        .getIdCardSignedUrl(student.idCardStoragePath)
        .then((url) => {
          if (active) setSignedUrl(url);
        })
        .catch(() => {
          if (active) setSignedUrl(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setSignedUrl(null);
    }
    return () => {
      active = false;
    };
  }, [student.idCardStoragePath]);

  if (loading) {
    return (
      <div className="w-full h-44 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-500">
        جارٍ تحميل صورة البطاقة بشكل آمن...
      </div>
    );
  }

  return (
    <SafeImage
      src={signedUrl ?? student.idCardImage}
      alt={`بطاقة الطالب ${student.fullName}`}
      fallbackTitle="لا توجد صورة بطاقة مرفقة"
      className="w-full h-44 object-cover rounded-xl bg-slate-100 dark:bg-slate-800"
    />
  );
}

type AdminTab =
  | 'stats'
  | 'cards'
  | 'admins'
  | 'content'
  | 'users'
  | 'config'
  | 'broadcast';

interface AdminPanelProps {
  currentUser: UserProfile;
  db: AppDatabase;
  onApproveCard: (userId: string) => void;
  onRejectCard: (userId: string, reason: string) => void;
  onSetAdminRole: (
    userId: string,
    isAdmin: boolean,
    permissions: AdminPermissions,
    scope?: AdminScope
  ) => void;
  onTogglePinPost: (postId: string) => void;
  onToggleLockPost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  onDeleteLecture: (lectureId: string) => void;
  onUpdateReportStatus: (reportId: string, status: 'resolved' | 'dismissed') => void;
  onToggleBanUser: (userId: string) => void;
  onDeleteUser: (userId: string) => void;
  onUpdateUserBadge: (userId: string, badge: string | null) => void;
  onRealtimeRefresh: () => void | Promise<void>;
  onPromoteAllStudents: () => void;
  onUpdateConfig: (config: AppConfig) => void;
  onSendBroadcast: (payload: {
    title: string;
    body: string;
    targetYear: string;
    targetSpecialty: string;
  }) => void;
}

export function AdminPanel({
  currentUser,
  db,
  onApproveCard,
  onRejectCard,
  onSetAdminRole,
  onTogglePinPost,
  onToggleLockPost,
  onDeletePost,
  onDeleteLecture,
  onUpdateReportStatus,
  onToggleBanUser,
  onDeleteUser,
  onUpdateUserBadge,
  onRealtimeRefresh,
  onPromoteAllStudents,
  onUpdateConfig,
  onSendBroadcast,
}: AdminPanelProps) {
  const isSuper = canManageAdmins(currentUser);
  const canCards = canReviewCards(currentUser);
  const canContent = canManageContent(currentUser);
  const canLectures = canManageLectures(currentUser);

  const [activeTab, setActiveTab] = useState<AdminTab>('stats');
  const [rejectingUser, setRejectingUser] = useState<UserProfile | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [confirmPromote, setConfirmPromote] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserProfile | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [confirmDeleteLectureId, setConfirmDeleteLectureId] = useState<string | null>(null);

  // Expanded admin scope editor
  const [expandedAdminId, setExpandedAdminId] = useState<string | null>(null);

  // Config draft inputs
  const [newYear, setNewYear] = useState('');
  const [newSpec, setNewSpec] = useState('');
  const [newTag, setNewTag] = useState('');

  // Broadcast form
  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');
  const [bYear, setBYear] = useState('الكل');
  const [bSpec, setBSpec] = useState('الكل');
  const [bSent, setBSent] = useState(false);

  // Supabase Realtime: refresh card requests, stats, and counters as soon as a
  // profile is created or its verification_status / ID card changes.
  useEffect(() => {
    if (!isBackendConfigured() || currentUser.isBanned) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let refreshTimer: number | null = null;
    const scheduleRefresh = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void onRealtimeRefresh();
      }, 200);
    };

    const channel = supabase
      .channel(`admin-profiles-realtime:${currentUser.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            scheduleRefresh();
            return;
          }
          if (payload.eventType !== 'UPDATE') return;
          // `old` may only contain the primary key unless REPLICA IDENTITY FULL is set,
          // in which case the comparison correctly falls through to a refresh.
          const previous = (payload.old ?? {}) as {
            verification_status?: string;
            id_card_object_key?: string | null;
          };
          const next = (payload.new ?? {}) as {
            verification_status?: string;
            id_card_object_key?: string | null;
          };
          if (
            next.verification_status !== previous.verification_status ||
            next.id_card_object_key !== previous.id_card_object_key
          ) {
            scheduleRefresh();
          }
        }
      )
      .subscribe();

    return () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [currentUser.id, currentUser.isBanned, onRealtimeRefresh]);

  const usersById = useMemo(
    () => Object.fromEntries(db.users.map((u) => [u.id, u])),
    [db.users]
  );

  // Scoped datasets strictly respecting adminScope for non-super admins
  const pendingUsers = useMemo(
    () =>
      db.users.filter(
        (u) => u.verificationStatus === 'pending' && canReviewCardForUser(currentUser, u)
      ),
    [db.users, currentUser]
  );

  const scopedUsers = useMemo(
    () =>
      db.users.filter((u) =>
        isWithinAdminScope(currentUser, { year: u.year, specialty: u.specialty })
      ),
    [db.users, currentUser]
  );

  const scopedPosts = useMemo(
    () =>
      db.posts.filter((p) => {
        const author = usersById[p.authorId];
        if (!author) return isSuper;
        return isWithinAdminScope(currentUser, { year: author.year, specialty: author.specialty });
      }),
    [db.posts, usersById, currentUser, isSuper]
  );

  const scopedDonations = useMemo(
    () =>
      db.donations.filter((d) =>
        isWithinAdminScope(currentUser, { year: d.year, specialty: d.specialty })
      ),
    [db.donations, currentUser]
  );

  const scopedLectures = useMemo(
    () =>
      db.lectures.filter((l) =>
        isWithinAdminScope(currentUser, { year: l.year, specialty: l.specialty })
      ),
    [db.lectures, currentUser]
  );

  const openReports = useMemo(
    () =>
      db.reports.filter((r) => {
        if (r.status !== 'open') return false;
        if (isSuper) return true;
        if (r.targetType === 'donation') {
          const d = db.donations.find((item) => item.id === r.targetId);
          return d ? isWithinAdminScope(currentUser, { year: d.year, specialty: d.specialty }) : false;
        }
        const postId = r.parentPostId || r.targetId;
        const post = db.posts.find((p) => p.id === postId);
        const author = post ? usersById[post.authorId] : undefined;
        return author
          ? isWithinAdminScope(currentUser, { year: author.year, specialty: author.specialty })
          : false;
      }),
    [db.reports, db.posts, db.donations, usersById, currentUser, isSuper]
  );

  const verifiedCount = useMemo(
    () => scopedUsers.filter((u) => u.verificationStatus === 'approved' && !u.isBanned).length,
    [scopedUsers]
  );

  const availableDonationsCount = useMemo(
    () => scopedDonations.filter((d) => d.status === 'available').length,
    [scopedDonations]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return scopedUsers;
    return scopedUsers.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        u.specialty.toLowerCase().includes(q) ||
        u.year.toLowerCase().includes(q)
    );
  }, [scopedUsers, userSearch]);

  const activeAdminsCount = useMemo(
    () => db.users.filter((u) => u.role === 'admin').length,
    [db.users]
  );

  const tabs: Array<{
    id: AdminTab;
    label: string;
    icon: typeof BarChart3;
    visible: boolean;
    badge?: number;
  }> = [
    { id: 'stats', label: 'الإحصائيات', icon: BarChart3, visible: true },
    { id: 'cards', label: 'طلبات البطاقات', icon: IdCard, visible: canCards, badge: pendingUsers.length },
    { id: 'admins', label: 'المشرفين', icon: Shield, visible: isSuper, badge: activeAdminsCount },
    {
      id: 'content',
      label: 'المحتوى والبلاغات',
      icon: FileText,
      visible: canContent || canLectures,
      badge: openReports.length,
    },
    { id: 'users', label: 'المستخدمين', icon: Users, visible: canContent || isSuper },
    { id: 'config', label: 'الفلاتر والأقسام', icon: SlidersHorizontal, visible: canContent || isSuper },
    { id: 'broadcast', label: 'إعلانات عامة', icon: Megaphone, visible: canContent || isSuper },
  ];

  const handleBroadcastSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bBody.trim()) return;
    onSendBroadcast({
      title: bTitle,
      body: bBody,
      targetYear: bYear,
      targetSpecialty: bSpec,
    });
    setBTitle('');
    setBBody('');
    setBSent(true);
    setTimeout(() => setBSent(false), 3000);
  };

  const addConfigItem = (key: 'years' | 'specialties' | 'postTags', value: string, clear: () => void) => {
    const clean = value.trim();
    if (!clean || db.config[key].includes(clean)) return;
    onUpdateConfig({ ...db.config, [key]: [...db.config[key], clean] });
    clear();
  };

  const removeConfigItem = (key: 'years' | 'specialties' | 'postTags', value: string) => {
    if (db.config[key].length <= 1) return;
    onUpdateConfig({
      ...db.config,
      [key]: db.config[key].filter((item) => item !== value),
    });
  };

  const toggleScopeYear = (user: UserProfile, targetYear: string) => {
    const scope = user.adminScope ?? createFullAdminScope();
    const baseYears = scope.allYears ? [] : scope.years;
    const exists = baseYears.includes(targetYear);
    const nextYears = exists
      ? baseYears.filter((y) => y !== targetYear)
      : [...baseYears, targetYear];
    onSetAdminRole(user.id, true, user.adminPermissions, {
      ...scope,
      allYears: nextYears.length === 0,
      years: nextYears,
    });
  };

  const toggleScopeSpecialty = (user: UserProfile, targetSpec: string) => {
    const scope = user.adminScope ?? createFullAdminScope();
    const baseSpecs = scope.allSpecialties ? [] : scope.specialties;
    const exists = baseSpecs.includes(targetSpec);
    const nextSpecs = exists
      ? baseSpecs.filter((s) => s !== targetSpec)
      : [...baseSpecs, targetSpec];
    onSetAdminRole(user.id, true, user.adminPermissions, {
      ...scope,
      allSpecialties: nextSpecs.length === 0,
      specialties: nextSpecs,
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
          لوحة التحكم والإدارة
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isSuper
            ? 'صلاحية: سوبر أدمن (تحكم كامل بجميع السنوات والاختصاصات)'
            : `نطاق الإشراف: ${formatAdminScopeSummary(currentUser.adminScope)}`}
        </p>
      </div>

      {/* Horizontal Admin Sub-navigation */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto lg:flex-wrap no-scrollbar pb-1"
        role="tablist"
      >
        {tabs
          .filter((t) => t.visible)
          .map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors min-h-[40px] ${
                  active
                    ? 'bg-[#6D28D9] text-white shadow-sm'
                    : 'bg-white dark:bg-[#181B25] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span
                    className={`tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                      active
                        ? 'bg-white/25 text-white'
                        : 'bg-[#F59E0B]/15 text-[#B45309] dark:text-amber-300'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {/* 1. STATS */}
      {activeTab === 'stats' && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          {[
            { label: 'الطلاب المفعلين', value: verifiedCount, color: 'text-[#10B981]' },
            { label: 'طلبات بالانتظار', value: pendingUsers.length, color: 'text-[#F59E0B]' },
            {
              label: 'التبرعات المتاحة',
              value: availableDonationsCount,
              color: 'text-[#6D28D9] dark:text-violet-300',
            },
            {
              label: 'ملفات المحاضرات',
              value: scopedLectures.length,
              color: 'text-sky-600 dark:text-sky-400',
            },
            { label: 'البلاغات المفتوحة', value: openReports.length, color: 'text-[#EF4444]' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5"
            >
              <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
                {stat.label}
              </p>
              <p className={`mt-2 text-3xl font-extrabold tabular-nums ${stat.color}`}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 2. ID CARD REQUESTS (Strictly scoped) */}
      {activeTab === 'cards' && canCards && (
        <div className="space-y-4">
          {pendingUsers.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-10 text-center">
              <p className="text-base font-bold text-slate-800 dark:text-slate-200">
                لا توجد طلبات بطاقات جامعية ضمن نطاق صلاحيتك حالياً
              </p>
            </div>
          ) : (
            pendingUsers.map((student) => (
              <div
                key={student.id}
                className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5 flex flex-col md:flex-row gap-5"
              >
                <div className="md:w-72 shrink-0">
                  <IdCardImagePreview student={student} />
                </div>

                <div className="flex-1 flex flex-col justify-between">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {student.fullName}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      {student.year} · {student.specialty}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      <span dir="ltr" className="inline-block">
                        {student.email || '—'}
                      </span>
                      {student.telegram && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span dir="ltr" className="inline-block">
                            {student.telegram}
                          </span>
                        </>
                      )}
                    </p>
                    <p className="text-xs text-[#6D28D9] dark:text-violet-300 mt-3">
                      عند الضغط على قبول، يُفعّل الحساب فوراً وتُحذف صورة البطاقة الجامعية نهائياً حفاظاً على خصوصية الطالب.
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onApproveCard(student.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#10B981] text-white py-2.5 px-4 text-sm font-bold hover:bg-emerald-600 transition-colors min-h-[44px]"
                    >
                      <Check className="w-4 h-4" />
                      <span>قبول وتفعيل وحذف الصورة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectingUser(student);
                        setRejectReason('');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] py-2.5 px-4 text-sm font-bold hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors min-h-[44px]"
                    >
                      <X className="w-4 h-4" />
                      <span>رفض</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 3. SCOPED MULTI-ADMIN MANAGEMENT (Super Admin ONLY) */}
      {activeTab === 'admins' && isSuper && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            يمكنك ترقية أي عدد من الطلاب إلى مشرفين لنفس السنة أو الاختصاص، وتحديد نطاق الاختصاصات والسنوات والصلاحيات الوظيفية لكل مشرف بدقة.
          </p>

          <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {db.users
              .filter((u) => u.role !== 'super_admin' && u.verificationStatus === 'approved')
              .map((u) => {
                const isAdmin = u.role === 'admin';
                const perms = u.adminPermissions;
                const scope = u.adminScope ?? createFullAdminScope();
                const isExpanded = expandedAdminId === u.id && isAdmin;

                return (
                  <div key={u.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                          <span>{u.fullName}</span>
                          {isAdmin && (
                            <span className="text-xs font-bold text-[#6D28D9] dark:text-violet-300">
                              · مشرف
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {u.year} · {u.specialty} ·{' '}
                          <span dir="ltr" className="inline-block">
                            {u.email || '—'}
                          </span>
                        </div>
                        {isAdmin && (
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mt-1">
                            النطاق: {formatAdminScopeSummary(scope)}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setExpandedAdminId(isExpanded ? null : u.id)}
                            className="rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 min-h-[38px]"
                          >
                            {isExpanded ? 'إخفاء النطاق' : 'تعديل الصلاحيات والنطاق'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (isAdmin) {
                              onSetAdminRole(
                                u.id,
                                false,
                                { cards: false, content: false, lectures: false, full: false }
                              );
                              if (expandedAdminId === u.id) setExpandedAdminId(null);
                            } else {
                              onSetAdminRole(
                                u.id,
                                true,
                                { cards: true, content: false, lectures: true, full: false },
                                {
                                  allYears: false,
                                  years: [u.year],
                                  allSpecialties: false,
                                  specialties: [u.specialty],
                                }
                              );
                              setExpandedAdminId(u.id);
                            }
                          }}
                          className={`rounded-xl px-3.5 py-2 text-xs font-bold min-h-[38px] ${
                            isAdmin
                              ? 'bg-red-50 dark:bg-red-950/40 text-[#EF4444]'
                              : 'bg-[#6D28D9] text-white hover:bg-[#5B21B6]'
                          }`}
                        >
                          {isAdmin ? 'سحب الصلاحية' : 'ترقية لمشرف'}
                        </button>
                      </div>
                    </div>

                    {/* Detailed Scoped Admin Config */}
                    {isAdmin && isExpanded && (
                      <div className="rounded-xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200/70 dark:border-slate-800 p-4 space-y-4">
                        {/* Functional Permissions */}
                        <div>
                          <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200 mb-2">
                            1. الصلاحيات الوظيفية
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {[
                              { key: 'lectures' as const, label: 'إدارة أرشيف المحاضرات' },
                              { key: 'cards' as const, label: 'تفعيل البطاقات الجامعية' },
                              { key: 'content' as const, label: 'إدارة المنشورات والتبرعات' },
                              { key: 'full' as const, label: 'صلاحية كاملة' },
                            ].map((p) => (
                              <label
                                key={p.key}
                                className="inline-flex items-center gap-2 text-xs font-semibold bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-lg cursor-pointer min-h-[38px]"
                              >
                                <input
                                  type="checkbox"
                                  checked={!!perms[p.key]}
                                  onChange={(e) =>
                                    onSetAdminRole(
                                      u.id,
                                      true,
                                      { ...perms, [p.key]: e.target.checked },
                                      scope
                                    )
                                  }
                                  className="accent-[#6D28D9]"
                                />
                                <span>{p.label}</span>
                              </label>
                            ))}
                          </div>
                        </div>

                        {/* Allowed Specialties */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                              2. الاختصاصات المسموح بإدارتها
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                onSetAdminRole(u.id, true, perms, {
                                  ...scope,
                                  allSpecialties: true,
                                  specialties: [],
                                })
                              }
                              className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                                scope.allSpecialties
                                  ? 'bg-[#6D28D9] text-white'
                                  : 'text-[#6D28D9] dark:text-violet-300 bg-[#6D28D9]/10'
                              }`}
                            >
                              كل الاختصاصات
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {db.config.specialties.map((s) => {
                              const selected = !scope.allSpecialties && scope.specialties.includes(s);
                              return (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => toggleScopeSpecialty(u, s)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] ${
                                    selected
                                      ? 'bg-[#6D28D9] text-white'
                                      : 'bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {s}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Allowed Academic Years */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                              3. السنوات الدراسية المسموح بإدارتها
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                onSetAdminRole(u.id, true, perms, {
                                  ...scope,
                                  allYears: true,
                                  years: [],
                                })
                              }
                              className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                                scope.allYears
                                  ? 'bg-[#6D28D9] text-white'
                                  : 'text-[#6D28D9] dark:text-violet-300 bg-[#6D28D9]/10'
                              }`}
                            >
                              كل السنوات
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {db.config.years.map((y) => {
                              const selected = !scope.allYears && scope.years.includes(y);
                              return (
                                <button
                                  key={y}
                                  type="button"
                                  onClick={() => toggleScopeYear(u, y)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] ${
                                    selected
                                      ? 'bg-[#6D28D9] text-white'
                                      : 'bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {y}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* 4. CONTENT, LECTURES & REPORTS (Strictly scoped) */}
      {activeTab === 'content' && (canContent || canLectures) && (
        <div className="space-y-5">
          {/* Open Reports */}
          {canContent && (
            <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                البلاغات المفتوحة ({openReports.length})
              </h2>
              {openReports.length === 0 ? (
                <p className="text-sm text-slate-500">لا توجد بلاغات مفتوحة ضمن نطاقك حالياً.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {openReports.map((r) => (
                    <div
                      key={r.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs font-bold text-[#EF4444]">
                          بلاغ عن{' '}
                          {r.targetType === 'post'
                            ? 'منشور'
                            : r.targetType === 'comment'
                              ? 'تعليق'
                              : 'تبرع'}{' '}
                          · {formatRelativeTimeAr(r.createdAt)}
                        </p>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                          {r.reason}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                          {r.previewText}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateReportStatus(r.id, 'resolved')}
                          className="rounded-lg bg-[#10B981] text-white px-3 py-1.5 text-xs font-bold min-h-[36px]"
                        >
                          تمت المعالجة
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateReportStatus(r.id, 'dismissed')}
                          className="rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-1.5 text-xs font-bold min-h-[36px]"
                        >
                          تجاهل
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Scoped Lectures Archive Management */}
          {canLectures && (
            <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5">
              <div className="flex items-center gap-2 mb-3">
                <BookOpen className="w-4 h-4 text-[#6D28D9] dark:text-violet-300" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  إدارة أرشيف المحاضرات ضمن نطاقك ({scopedLectures.length})
                </h2>
              </div>
              {scopedLectures.length === 0 ? (
                <p className="text-sm text-slate-500">لا توجد محاضرات ضمن نطاقك حالياً.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedLectures.map((l) => (
                    <div key={l.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {l.subjectName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {getLectureFileTypeLabelAr(l.fileType)} · {l.specialty} · {l.year}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLectureId(l.id)}
                        aria-label={`حذف محاضرة ${l.subjectName}`}
                        className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[38px] min-w-[38px] flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Manage Posts */}
          {canContent && (
            <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 mb-3">
                إدارة المنشورات ({scopedPosts.length})
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedPosts.map((p) => (
                  <div key={p.id} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                        {p.content}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {usersById[p.authorId]?.fullName ?? 'طالب'} · {p.tag} ·{' '}
                        {p.isPinned ? 'مثبّت · ' : ''}
                        {p.commentsLocked ? 'التعليقات مغلقة' : 'مفتوح'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onTogglePinPost(p.id)}
                        aria-label={p.isPinned ? 'إلغاء تثبيت المنشور' : 'تثبيت المنشور'}
                        className={`p-2 rounded-lg min-h-[38px] min-w-[38px] flex items-center justify-center ${
                          p.isPinned
                            ? 'text-[#6D28D9] bg-[#6D28D9]/10'
                            : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Pin className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLockPost(p.id)}
                        aria-label={p.commentsLocked ? 'فتح التعليقات' : 'قفل التعليقات'}
                        className={`p-2 rounded-lg min-h-[38px] min-w-[38px] flex items-center justify-center ${
                          p.commentsLocked
                            ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/40'
                            : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Lock className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePostId(p.id)}
                        aria-label="حذف المنشور"
                        className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[38px] min-w-[38px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. USERS MANAGEMENT */}
      {activeTab === 'users' && (canContent || isSuper) && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="ابحث بالاسم أو البريد أو الاختصاص..."
                className="w-full rounded-xl bg-white dark:bg-[#181B25] border border-slate-200 dark:border-slate-800 pr-10 pl-4 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            {isSuper && (
              <button
                type="button"
                onClick={() => setConfirmPromote(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#5B21B6] whitespace-nowrap shrink-0 min-h-[44px]"
              >
                <ArrowUpCircle className="w-4 h-4" />
                <span>ترقية الدفعات سنة للأمام</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {u.fullName}{' '}
                    {u.isBanned && (
                      <span className="text-xs font-bold text-[#EF4444]">· محظور</span>
                    )}
                    {u.verificationStatus === 'pending' && (
                      <span className="text-xs font-bold text-[#F59E0B]">· بالانتظار</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {u.year} · {u.specialty} ·{' '}
                    <span dir="ltr" className="inline-block">
                      {u.email || '—'}
                    </span>
                  </div>
                </div>

                {u.role !== 'super_admin' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`شارة ${u.fullName}`}
                      value={u.badge ?? ''}
                      onChange={(e) => onUpdateUserBadge(u.id, e.target.value || null)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-2.5 py-1.5 text-xs min-h-[36px]"
                    >
                      <option value="">بدون شارة</option>
                      <option value="ممثل دفعة">ممثل دفعة</option>
                      <option value="مشرف">مشرف</option>
                      <option value="متطوع">متطوع</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => onToggleBanUser(u.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold min-h-[36px] ${
                        u.isBanned
                          ? 'bg-emerald-50 text-[#10B981] dark:bg-emerald-950/40'
                          : 'bg-amber-50 text-[#B45309] dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{u.isBanned ? 'فك الحظر' : 'حظر'}</span>
                    </button>

                    {isSuper && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUser(u)}
                        aria-label={`حذف ${u.fullName}`}
                        className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. DYNAMIC CONFIG (Preserves existing management + Lecture permission setting) */}
      {activeTab === 'config' && (canContent || isSuper) && (
        <div className="space-y-4">
          {/* Lecture Archive Upload Setting */}
          <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                صلاحية إضافة الملفات في أرشيف المحاضرات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {db.config.allowStudentsAddLectures
                  ? 'حالياً: مسموح لجميع الطلاب المفعّلين والمشرفين بإضافة محاضرات جديدة.'
                  : 'حالياً: الإضافة محصورة بالمشرفين والسوبر أدمن فقط.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0 bg-slate-100 dark:bg-slate-800 rounded-xl px-4 py-2.5 min-h-[44px]">
              <input
                type="checkbox"
                checked={db.config.allowStudentsAddLectures}
                onChange={(e) =>
                  onUpdateConfig({
                    ...db.config,
                    allowStudentsAddLectures: e.target.checked,
                  })
                }
                className="accent-[#6D28D9] w-4 h-4"
              />
              <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                السماح لجميع الطلاب بالإضافة
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { key: 'years' as const, title: 'السنوات الدراسية', val: newYear, setVal: setNewYear },
              { key: 'specialties' as const, title: 'الاختصاصات', val: newSpec, setVal: setNewSpec },
              { key: 'postTags' as const, title: 'وسوم المنشورات', val: newTag, setVal: setNewTag },
            ].map((group) => (
              <div
                key={group.key}
                className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3"
              >
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {group.title}
                </h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={group.val}
                    onChange={(e) => group.setVal(e.target.value)}
                    placeholder="إضافة عنصر..."
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2 text-xs min-h-[38px]"
                  />
                  <button
                    type="button"
                    onClick={() => addConfigItem(group.key, group.val, () => group.setVal(''))}
                    aria-label={`إضافة إلى ${group.title}`}
                    className="rounded-lg bg-[#6D28D9] text-white px-2.5 min-h-[38px] flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {db.config[group.key].map((item) => (
                    <li
                      key={item}
                      className="py-2 flex items-center justify-between text-xs font-semibold"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => removeConfigItem(group.key, item)}
                        aria-label={`حذف ${item}`}
                        className="text-slate-400 hover:text-[#EF4444] p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. BROADCAST */}
      {activeTab === 'broadcast' && (canContent || isSuper) && (
        <form
          onSubmit={handleBroadcastSubmit}
          className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 space-y-4 max-w-2xl"
        >
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            إرسال إعلان عام (Broadcast)
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">السنة المستهدفة</label>
              <select
                value={bYear}
                onChange={(e) => setBYear(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
              >
                <option value="الكل">كل السنوات</option>
                {db.config.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">الاختصاص المستهدف</label>
              <select
                value={bSpec}
                onChange={(e) => setBSpec(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
              >
                <option value="الكل">كل الاختصاصات</option>
                {db.config.specialties.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">عنوان الإعلان</label>
            <input
              type="text"
              required
              value={bTitle}
              onChange={(e) => setBTitle(e.target.value)}
              placeholder="مثال: موعد تسليم مشاريع التخرج"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">نص الإشعار</label>
            <textarea
              required
              rows={4}
              value={bBody}
              onChange={(e) => setBBody(e.target.value)}
              placeholder="اكتب التفاصيل التي ستصل إلى قسم الإشعارات لدى الطلاب..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-bold hover:bg-[#5B21B6] min-h-[44px]"
            >
              <Megaphone className="w-4 h-4" />
              <span>إرسال الإعلان الآن</span>
            </button>
            {bSent && (
              <span className="text-sm font-semibold text-[#10B981]">
                تم إرسال الإشعار بنجاح
              </span>
            )}
          </div>
        </form>
      )}

      {/* Reject Reason Dialog */}
      {rejectingUser && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRejectCard(rejectingUser.id, rejectReason);
              setRejectingUser(null);
            }}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#181B25] p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              رفض بطاقة {rejectingUser.fullName}
            </h3>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="اكتب سبب الرفض (مثال: الصورة غير واضحة أو الاسم غير مطابق)..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] p-3 text-sm"
            />
            <div className="flex gap-2.5">
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#EF4444] text-white py-2.5 text-sm font-bold min-h-[44px]"
              >
                تأكيد الرفض
              </button>
              <button
                type="button"
                onClick={() => setRejectingUser(null)}
                className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 py-2.5 text-sm font-bold min-h-[44px]"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmPromote}
        danger={false}
        title="ترقية جميع الطلاب المفعّلين؟"
        message="سيتم نقل كل طالب مفعّل إلى السنة الدراسية التالية (والسنة الخامسة إلى خريج)."
        confirmLabel="تأكيد الترقية"
        onCancel={() => setConfirmPromote(false)}
        onConfirm={() => {
          onPromoteAllStudents();
          setConfirmPromote(false);
        }}
      />

      <ConfirmDialog
        open={!!confirmDeleteUser}
        title="حذف حساب المستخدم؟"
        message={`سيتم حذف حساب "${confirmDeleteUser?.fullName ?? ''}" ومنشوراته وتبرعاته نهائياً.`}
        onCancel={() => setConfirmDeleteUser(null)}
        onConfirm={() => {
          if (confirmDeleteUser) {
            onDeleteUser(confirmDeleteUser.id);
            setConfirmDeleteUser(null);
          }
        }}
      />

      <ConfirmDialog
        open={!!confirmDeletePostId}
        title="حذف المنشور نهائياً؟"
        message="سيتم حذف المنشور نهائياً من مجتمع الهمك."
        onCancel={() => setConfirmDeletePostId(null)}
        onConfirm={() => {
          if (confirmDeletePostId) {
            onDeletePost(confirmDeletePostId);
            setConfirmDeletePostId(null);
          }
        }}
      />

      <ConfirmDialog
        open={!!confirmDeleteLectureId}
        title="حذف المحاضرة نهائياً؟"
        message="سيتم حذف هذا المرجع من أرشيف المحاضرات نهائياً."
        onCancel={() => setConfirmDeleteLectureId(null)}
        onConfirm={() => {
          if (confirmDeleteLectureId) {
            onDeleteLecture(confirmDeleteLectureId);
            setConfirmDeleteLectureId(null);
          }
        }}
      />
    </div>
  );
}
