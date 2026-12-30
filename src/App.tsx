import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, BookHeart, BookOpen, Home, LogOut, ShieldAlert, ShieldCheck, User } from 'lucide-react';
import type { AppDatabase, AppTab } from './types';
import {
  api,
  createEmptyDatabase,
  getBackendMode,
  getSessionUserId,
  getStoredTheme,
  getSupabaseClient,
  loadDatabase,
  mapRealtimeNotification,
  remoteApi,
  setSessionUserId,
  setStoredTheme,
} from './services/api';
import { DEMO_STUDENT_ID, DEMO_SUPER_ADMIN_ID } from './services/seedData';
import {
  canAccessAdminPanel,
  canReviewCardForUser,
  getVisibleNotifications,
  sanitizeExternalUrl,
} from './utils/logic';
import { Logo } from './components/Logo';
import { OfflineBanner, PWAInstallButton } from './components/SharedUI';
import { AuthScreen } from './components/AuthScreen';
import { CompleteProfileScreen } from './components/CompleteProfileScreen';
import { PendingApprovalScreen } from './components/PendingApprovalScreen';
import { FeedView } from './components/FeedView';
import { LecturesArchiveView } from './components/LecturesArchiveView';
import { DonationsView } from './components/DonationsView';
import { NotificationsView } from './components/NotificationsView';
import { ProfileView } from './components/ProfileView';
import { AdminPanel } from './components/AdminPanel';

const BACKEND_MODE = getBackendMode();
const LIVE_BACKEND = BACKEND_MODE === 'supabase';
// Mock data is strictly limited to local development (import.meta.env.DEV).
const MOCK_PREVIEW = BACKEND_MODE === 'mock';

/** Reads OAuth error details from the redirect URL, then strips them from history. */
function consumeOAuthRedirectError(): string | null {
  if (typeof window === 'undefined') return null;
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(window.location.search);
  const error = hashParams.get('error') || searchParams.get('error');
  const description =
    hashParams.get('error_description') || searchParams.get('error_description');
  if (!error && !description) return null;

  ['error', 'error_code', 'error_description'].forEach((key) => {
    hashParams.delete(key);
    searchParams.delete(key);
  });
  const nextSearch = searchParams.toString() ? `?${searchParams.toString()}` : '';
  const nextHash = hashParams.toString() ? `#${hashParams.toString()}` : '';
  window.history.replaceState(
    {},
    document.title,
    `${window.location.pathname}${nextSearch}${nextHash}`
  );

  if (description) return description;
  if (error === 'access_denied') return 'تم إلغاء تسجيل الدخول عبر Google.';
  return 'تعذر تسجيل الدخول باستخدام Google. يرجى المحاولة مرة أخرى.';
}

/** Removes one-time OAuth tokens/params from the address bar after session detection. */
function cleanupOAuthUrl(): void {
  if (typeof window === 'undefined') return;
  const hasAuthHash =
    /(?:^|[#&])(access_token|refresh_token|provider_token|expires_in|token_type)=/.test(
      window.location.hash
    );
  const searchParams = new URLSearchParams(window.location.search);
  const hasAuthQuery = searchParams.has('code') || searchParams.has('state');
  if (!hasAuthHash && !hasAuthQuery) return;
  searchParams.delete('code');
  searchParams.delete('state');
  const nextSearch = searchParams.toString() ? `?${searchParams.toString()}` : '';
  window.history.replaceState({}, document.title, `${window.location.pathname}${nextSearch}`);
}

// Read & strip OAuth error params exactly once (before StrictMode re-runs initializers).
const INITIAL_OAUTH_ERROR = consumeOAuthRedirectError();

export default function App() {
  const [db, setDb] = useState<AppDatabase>(() =>
    MOCK_PREVIEW ? loadDatabase() : createEmptyDatabase()
  );
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    if (!MOCK_PREVIEW) return null;
    const saved = getSessionUserId();
    // Auto-start straight into demo student if ?autostart=1 in mock preview mode
    if (!saved && typeof window !== 'undefined' && window.location.search.includes('autostart=1')) {
      return DEMO_STUDENT_ID;
    }
    return saved;
  });
  const [bootstrapping, setBootstrapping] = useState<boolean>(LIVE_BACKEND);
  const [activeTab, setActiveTab] = useState<AppTab>('feed');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getStoredTheme());
  const [toast, setToast] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(INITIAL_OAUTH_ERROR);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2800);
  }, []);

  const refreshRemote = useCallback(async () => {
    if (!LIVE_BACKEND) return;
    const { db: remoteDb, fromOfflineCache } = await remoteApi.fetchAllData();
    setDb(remoteDb);
    if (fromOfflineCache) {
      showToast('يتم عرض النسخة المحفوظة بدون اتصال');
    }
  }, [showToast]);

  // Bootstrap Supabase session & data when real env keys are configured
  useEffect(() => {
    if (!LIVE_BACKEND) return;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setBootstrapping(false);
      return;
    }

    let mounted = true;
    const init = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        if (data.session) cleanupOAuthUrl();
        setCurrentUserId(data.session?.user?.id ?? null);
        const { db: remoteDb } = await remoteApi.fetchAllData();
        if (!mounted) return;
        setDb(remoteDb);
      } finally {
        if (mounted) setBootstrapping(false);
      }
    };
    init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'INITIAL_SESSION') return;
      setCurrentUserId(session?.user?.id ?? null);
      if (session?.user) setAuthError(null);
      // Defer remote calls so we never await another Supabase auth call inside the callback.
      window.setTimeout(() => {
        if (mounted) void refreshRemote();
      }, 0);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [refreshRemote]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    setStoredTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (MOCK_PREVIEW) {
      setSessionUserId(currentUserId);
    }
  }, [currentUserId]);

  const runRemoteMutation = useCallback(
    async (task: () => Promise<string | null>, successMessage?: string) => {
      const error = await task();
      if (error) {
        showToast(error);
        return false;
      }
      await refreshRemote();
      if (successMessage) showToast(successMessage);
      return true;
    },
    [refreshRemote, showToast]
  );

  const currentUser = useMemo(
    () => db.users.find((u) => u.id === currentUserId) ?? null,
    [db.users, currentUserId]
  );

  const usersById = useMemo(
    () => Object.fromEntries(db.users.map((u) => [u.id, u])),
    [db.users]
  );

  // Supabase Realtime: prepend new direct notifications for the signed-in user
  // immediately so the notifications tab and unread counter update without reload.
  const realtimeNotificationUserId = currentUser?.id ?? null;
  useEffect(() => {
    if (!LIVE_BACKEND || !realtimeNotificationUserId) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`notifications:${realtimeNotificationUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${realtimeNotificationUserId}`,
        },
        (payload) => {
          const incoming = mapRealtimeNotification(payload.new);
          if (!incoming) return;
          setDb((prev) => {
            if (prev.notifications.some((n) => n.id === incoming.id)) return prev;
            return { ...prev, notifications: [incoming, ...prev.notifications] };
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [realtimeNotificationUserId]);

  const unreadCount = useMemo(() => {
    if (!currentUser) return 0;
    return getVisibleNotifications(db.notifications, currentUser).filter(
      (n) => !n.readBy.includes(currentUser.id)
    ).length;
  }, [db.notifications, currentUser]);

  const pendingCardsCount = useMemo(
    () =>
      db.users.filter(
        (u) => u.verificationStatus === 'pending' && canReviewCardForUser(currentUser, u)
      ).length,
    [db.users, currentUser]
  );

  const isAdmin = canAccessAdminPanel(currentUser);

  const handleQuickDemoSwitch = (mode: 'student' | 'super_admin') => {
    if (!MOCK_PREVIEW) return;
    const nextId = mode === 'super_admin' ? DEMO_SUPER_ADMIN_ID : DEMO_STUDENT_ID;
    setCurrentUserId(nextId);
    setActiveTab(mode === 'super_admin' ? 'admin' : 'feed');
    showToast(mode === 'super_admin' ? 'تم التبديل إلى حساب سوبر أدمن' : 'تم التبديل إلى حساب طالب مفعّل');
  };

  const handleLogout = async () => {
    if (LIVE_BACKEND) {
      await remoteApi.logout();
    }
    setCurrentUserId(null);
    setActiveTab('feed');
  };

  // Production build without valid Supabase credentials: never fall back to mock/demo data.
  if (BACKEND_MODE === 'unconfigured') {
    return (
      <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-7 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#6D28D9] text-white flex items-center justify-center mx-auto mb-4">
            <Logo className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            إعدادات الخادم غير مكتملة
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            لم يتم العثور على مفاتيح Supabase الصالحة في بيئة الإنتاج. يرجى ضبط
            <span dir="ltr" className="inline-block font-semibold mx-1">VITE_SUPABASE_URL</span>
            و
            <span dir="ltr" className="inline-block font-semibold mx-1">VITE_SUPABASE_ANON_KEY</span>
            ثم إعادة بناء التطبيق. لا يتم تشغيل البيانات التجريبية في وضع الإنتاج.
          </p>
        </div>
      </div>
    );
  }

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] flex flex-col items-center justify-center gap-3 p-6">
        <div className="w-12 h-12 rounded-2xl bg-[#6D28D9] text-white flex items-center justify-center">
          <Logo className="w-7 h-7" />
        </div>
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
          جارٍ الاتصال بالهمك وتحميل البيانات...
        </p>
      </div>
    );
  }

  // Unauthenticated view
  if (!currentUser) {
    return (
      <>
        <OfflineBanner />
        <AuthScreen
          config={db.config}
          isLiveBackend={LIVE_BACKEND}
          oauthError={authError}
          onGoogleSignIn={async () => {
            if (!LIVE_BACKEND) return 'تسجيل الدخول عبر Google متاح عند ربط Supabase.';
            setAuthError(null);
            const error = await remoteApi.signInWithGoogle();
            if (error) setAuthError(error);
            return error;
          }}
          onQuickDemoLogin={handleQuickDemoSwitch}
          onLogin={async (email, password) => {
            if (LIVE_BACKEND) return 'يرجى استخدام تسجيل الدخول عبر Google.';
            const res = api.login(db, email, password);
            if (res.error || !res.user) return res.error ?? 'حدث خطأ';
            setCurrentUserId(res.user.id);
            setActiveTab('feed');
            return null;
          }}
          onSignUp={async (payload) => {
            if (LIVE_BACKEND) return { error: 'يرجى استخدام تسجيل الدخول عبر Google.' };
            const res = api.signUp(db, payload);
            if (res.error || !res.user) return res.error ?? 'حدث خطأ';
            setDb(res.db);
            setCurrentUserId(res.user.id);
            return null;
          }}
        />
      </>
    );
  }

  // Banned account gate (Google OAuth does not go through the old password login check)
  if (currentUser.isBanned) {
    return (
      <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181B25] p-7 shadow-sm border border-slate-200/70 dark:border-slate-800 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#6D28D9] text-white flex items-center justify-center mx-auto mb-4">
            <Logo className="w-7 h-7" />
          </div>
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#EF4444] dark:bg-red-950/50 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
            تم حظر هذا الحساب
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            تم إيقاف حسابك من قبل إدارة الهمك. يرجى التواصل مع المشرفين لمراجعة حالتك.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-6 w-full flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-2.5 text-sm font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  // Fresh Google OAuth users (or incomplete profiles) must finish onboarding first
  if (!currentUser.profileCompleted) {
    return (
      <>
        <OfflineBanner />
        <CompleteProfileScreen
          user={currentUser}
          config={db.config}
          onComplete={async (payload) => {
            if (LIVE_BACKEND) {
              const error = await remoteApi.completeProfile(currentUser.id, payload);
              if (error) return error;
              await refreshRemote();
              showToast('تم إرسال طلب التوثيق للمراجعة');
              return null;
            }
            setDb(api.completeProfile(db, currentUser.id, payload));
            showToast('تم إرسال طلب التوثيق للمراجعة');
            return null;
          }}
          onLogout={handleLogout}
        />
      </>
    );
  }

  // Pending or rejected verification gate
  if (currentUser.verificationStatus !== 'approved' && !isAdmin) {
    return (
      <>
        <OfflineBanner />
        <PendingApprovalScreen
          user={currentUser}
          isLiveBackend={LIVE_BACKEND}
          onReupload={async (img) => {
            if (LIVE_BACKEND) {
              await runRemoteMutation(
                () => remoteApi.reuploadIdCard(currentUser.id, img),
                'تمت إعادة رفع البطاقة وإرسالها للمراجعة'
              );
              return;
            }
            setDb(api.reuploadIdCard(db, currentUser.id, img));
            showToast('تمت إعادة رفع البطاقة وإرسالها للمراجعة');
          }}
          onLogout={handleLogout}
          onQuickDemoSwitch={handleQuickDemoSwitch}
        />
      </>
    );
  }

  const navItems: Array<{
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: typeof Home;
    badge?: number;
  }> = [
    { id: 'feed', label: 'الرئيسية', shortLabel: 'الرئيسية', icon: Home },
    { id: 'lectures', label: 'أرشيف المحاضرات', shortLabel: 'المحاضرات', icon: BookOpen },
    { id: 'donations', label: 'التبرعات', shortLabel: 'التبرعات', icon: BookHeart },
    { id: 'notifications', label: 'الإشعارات', shortLabel: 'الإشعارات', icon: Bell, badge: unreadCount },
    { id: 'profile', label: 'حسابي', shortLabel: 'حسابي', icon: User },
  ];

  const effectiveTab: AppTab = activeTab === 'admin' && !isAdmin ? 'feed' : activeTab;

  return (
    <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] text-slate-900 dark:text-slate-100">
      <OfflineBanner />

      {/* Mobile Top Bar (compact 56px) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#181B25]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className="flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Logo className="w-7 h-7 text-[#6D28D9] dark:text-violet-400" />
          <span className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            الهمك
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 min-h-[36px] ${
                effectiveTab === 'admin'
                  ? 'bg-[#6D28D9] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>الإدارة</span>
              {pendingCardsCount > 0 && <span className="tabular-nums">({pendingCardsCount})</span>}
            </button>
          )}
          {MOCK_PREVIEW && (
            <button
              type="button"
              onClick={() => handleQuickDemoSwitch(isAdmin ? 'student' : 'super_admin')}
              className="rounded-lg bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-200 px-2.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 min-h-[36px]"
            >
              {isAdmin ? 'عرض كطالب' : 'سوبر أدمن'}
            </button>
          )}
        </div>
      </header>

      <div className="flex min-h-screen lg:min-h-screen">
        {/* Desktop Right RTL Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 xl:w-72 shrink-0 sticky top-0 h-screen bg-white dark:bg-[#181B25] border-l border-slate-200/80 dark:border-slate-800 p-5 justify-between">
          <div>
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className="flex items-center gap-3 mb-8 w-full text-right"
            >
              <div className="w-10 h-10 rounded-xl bg-[#6D28D9] text-white flex items-center justify-center shrink-0">
                <Logo className="w-6 h-6" />
              </div>
              <span className="text-xl font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                الهمك
              </span>
            </button>

            <nav className="space-y-1.5" aria-label="التنقل الرئيسي">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-colors min-h-[46px] ${
                      active
                        ? 'bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-200'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span className="flex items-center gap-3 whitespace-nowrap">
                      <Icon className="w-5 h-5 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="tabular-nums text-xs font-bold text-[#6D28D9] dark:text-violet-300">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-colors min-h-[46px] mt-3 ${
                    effectiveTab === 'admin'
                      ? 'bg-[#6D28D9] text-white'
                      : 'text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800/60 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span>لوحة التحكم</span>
                  </span>
                  {pendingCardsCount > 0 && (
                    <span className="tabular-nums text-xs font-bold">
                      {pendingCardsCount}
                    </span>
                  )}
                </button>
              )}
            </nav>
          </div>

          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <PWAInstallButton />

            {MOCK_PREVIEW && (
              <button
                type="button"
                onClick={() => handleQuickDemoSwitch(isAdmin ? 'student' : 'super_admin')}
                className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[40px]"
              >
                {isAdmin ? 'تبديل سريع: طالب مفعّل' : 'تبديل سريع: سوبر أدمن'}
              </button>
            )}

            <div className="text-xs text-slate-500 dark:text-slate-400 px-1 truncate">
              <div className="font-bold text-slate-800 dark:text-slate-200 truncate">
                {currentUser.fullName}
              </div>
              <div className="truncate">
                {currentUser.year} · {currentUser.specialty}
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content Workspace */}
        <main className="flex-1 min-w-0 px-4 py-5 pb-24 lg:px-8 lg:py-8 lg:pb-12">
          <div className="max-w-4xl mx-auto">
            {effectiveTab === 'feed' && (
              <FeedView
                currentUser={currentUser}
                usersById={usersById}
                posts={db.posts}
                config={db.config}
                onCreatePost={(payload) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.createPost({ ...payload, authorId: currentUser.id }),
                      'تم نشر المنشور بنجاح'
                    );
                    return;
                  }
                  setDb(api.createPost(db, { ...payload, authorId: currentUser.id }));
                  showToast('تم نشر المنشور بنجاح');
                }}
                onUpdatePost={(postId, updates) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updatePost(postId, updates, true),
                      'تم تحديث المنشور'
                    );
                    return;
                  }
                  setDb(api.updatePost(db, postId, updates, true));
                  showToast('تم تحديث المنشور');
                }}
                onDeletePost={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deletePost(postId, target?.images ?? []),
                      'تم حذف المنشور نهائياً'
                    );
                    return;
                  }
                  setDb(api.deletePost(db, postId));
                  showToast('تم حذف المنشور نهائياً');
                }}
                onToggleLike={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  const alreadyLiked = target?.likedBy.includes(currentUser.id) ?? false;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(() =>
                      remoteApi.toggleLikePost(postId, currentUser.id, alreadyLiked)
                    );
                    return;
                  }
                  setDb(api.toggleLikePost(db, postId, currentUser.id));
                }}
                onTogglePin={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updatePost(postId, { isPinned: !target.isPinned }, false),
                      target.isPinned ? 'تم إلغاء التثبيت' : 'تم تثبيت المنشور'
                    );
                    return;
                  }
                  setDb(api.updatePost(db, postId, { isPinned: !target.isPinned }, false));
                  showToast(target.isPinned ? 'تم إلغاء التثبيت' : 'تم تثبيت المنشور');
                }}
                onToggleLock={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () =>
                        remoteApi.updatePost(
                          postId,
                          { commentsLocked: !target.commentsLocked },
                          false
                        ),
                      target.commentsLocked ? 'تم فتح التعليقات' : 'تم قفل التعليقات'
                    );
                    return;
                  }
                  setDb(
                    api.updatePost(db, postId, { commentsLocked: !target.commentsLocked }, false)
                  );
                  showToast(target.commentsLocked ? 'تم فتح التعليقات' : 'تم قفل التعليقات');
                }}
                onAddComment={(payload) => {
                  const post = db.posts.find((p) => p.id === payload.postId);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () =>
                        remoteApi.addComment({
                          ...payload,
                          authorId: currentUser.id,
                          postAuthorId: post?.authorId,
                          commenterName: currentUser.fullName,
                        }),
                      'تمت إضافة تعليقك'
                    );
                    return;
                  }
                  setDb(api.addComment(db, { ...payload, authorId: currentUser.id }));
                  showToast('تمت إضافة تعليقك');
                }}
                onDeleteComment={(postId, commentId) => {
                  const comment = db.posts
                    .find((p) => p.id === postId)
                    ?.comments.find((c) => c.id === commentId);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deleteComment(commentId, comment?.imageUrl),
                      'تم حذف التعليق'
                    );
                    return;
                  }
                  setDb(api.deleteComment(db, postId, commentId));
                  showToast('تم حذف التعليق');
                }}
                onReport={(payload) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.createReport({ ...payload, reporterId: currentUser.id }),
                      'تم إرسال البلاغ للمشرفين'
                    );
                    return;
                  }
                  setDb(api.createReport(db, { ...payload, reporterId: currentUser.id }));
                  showToast('تم إرسال البلاغ للمشرفين');
                }}
              />
            )}

            {effectiveTab === 'lectures' && (
              <LecturesArchiveView
                currentUser={currentUser}
                usersById={usersById}
                lectures={db.lectures}
                config={db.config}
                onCreateLecture={(payload) => {
                  if (LIVE_BACKEND) {
                    if (!payload.subjectName.trim()) return 'يرجى إدخال اسم المادة.';
                    if (!sanitizeExternalUrl(payload.url)) {
                      return 'يرجى إدخال رابط Google Drive أو Telegram صحيح.';
                    }
                    void runRemoteMutation(
                      () => remoteApi.createLecture({ ...payload, ownerId: currentUser.id }),
                      'تمت إضافة المحاضرة إلى الأرشيف'
                    );
                    return null;
                  }
                  const res = api.createLecture(db, { ...payload, ownerId: currentUser.id });
                  if (res.error) return res.error;
                  setDb(res.db);
                  showToast('تمت إضافة المحاضرة إلى الأرشيف');
                  return null;
                }}
                onUpdateLecture={(id, updates) => {
                  if (LIVE_BACKEND) {
                    if (!updates.subjectName.trim()) return 'يرجى إدخال اسم المادة.';
                    if (!sanitizeExternalUrl(updates.url)) {
                      return 'يرجى إدخال رابط Google Drive أو Telegram صحيح.';
                    }
                    void runRemoteMutation(
                      () => remoteApi.updateLecture(id, updates),
                      'تم تحديث المحاضرة'
                    );
                    return null;
                  }
                  const res = api.updateLecture(db, id, updates);
                  if (res.error) return res.error;
                  setDb(res.db);
                  showToast('تم تحديث المحاضرة');
                  return null;
                }}
                onDeleteLecture={(id) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deleteLecture(id),
                      'تم حذف المحاضرة من الأرشيف'
                    );
                    return;
                  }
                  setDb(api.deleteLecture(db, id));
                  showToast('تم حذف المحاضرة من الأرشيف');
                }}
              />
            )}

            {effectiveTab === 'donations' && (
              <DonationsView
                currentUser={currentUser}
                usersById={usersById}
                donations={db.donations}
                config={db.config}
                onCreateDonation={(payload) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.createDonation({ ...payload, ownerId: currentUser.id }),
                      'تمت إضافة الغرض بنجاح'
                    );
                    return;
                  }
                  setDb(api.createDonation(db, { ...payload, ownerId: currentUser.id }));
                  showToast('تمت إضافة الغرض بنجاح');
                }}
                onUpdateDonation={(id, updates) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updateDonation(id, updates),
                      'تم حفظ التعديلات'
                    );
                    return;
                  }
                  setDb(api.updateDonation(db, id, updates));
                  showToast('تم حفظ التعديلات');
                }}
                onToggleStatus={(id) => {
                  const target = db.donations.find((d) => d.id === id);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () =>
                        remoteApi.updateDonation(id, {
                          status: target.status === 'available' ? 'completed' : 'available',
                        }),
                      'تم تحديث حالة التسليم'
                    );
                    return;
                  }
                  setDb(api.toggleDonationStatus(db, id));
                  showToast('تم تحديث حالة التسليم');
                }}
                onDeleteDonation={(id) => {
                  const target = db.donations.find((d) => d.id === id);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deleteDonation(id, target?.imageUrl),
                      'تم حذف الإعلان نهائياً'
                    );
                    return;
                  }
                  setDb(api.deleteDonation(db, id));
                  showToast('تم حذف الإعلان نهائياً');
                }}
              />
            )}

            {effectiveTab === 'notifications' && (
              <NotificationsView
                currentUser={currentUser}
                notifications={db.notifications}
                onMarkAllRead={(ids) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.markAllNotificationsRead(currentUser.id, ids),
                      'تم تحديد الإشعارات كمقروءة'
                    );
                    return;
                  }
                  setDb(api.markAllNotificationsRead(db, currentUser.id, ids));
                  showToast('تم تحديد الإشعارات كمقروءة');
                }}
              />
            )}

            {effectiveTab === 'profile' && (
              <ProfileView
                currentUser={currentUser}
                posts={db.posts}
                donations={db.donations}
                config={db.config}
                theme={theme}
                isLiveBackend={LIVE_BACKEND}
                onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                onUpdateProfile={(updates) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updateProfile(currentUser.id, updates),
                      'تم حفظ بيانات ملفك الشخصي'
                    );
                    return;
                  }
                  setDb(api.updateProfile(db, currentUser.id, updates));
                  showToast('تم حفظ بيانات ملفك الشخصي');
                }}
                onDeletePost={(id) => {
                  const target = db.posts.find((p) => p.id === id);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deletePost(id, target?.images ?? []),
                      'تم حذف المنشور'
                    );
                    return;
                  }
                  setDb(api.deletePost(db, id));
                  showToast('تم حذف المنشور');
                }}
                onDeleteDonation={(id) => {
                  const target = db.donations.find((d) => d.id === id);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deleteDonation(id, target?.imageUrl),
                      'تم حذف إعلان التبرع'
                    );
                    return;
                  }
                  setDb(api.deleteDonation(db, id));
                  showToast('تم حذف إعلان التبرع');
                }}
                onToggleDonationStatus={(id) => {
                  const target = db.donations.find((d) => d.id === id);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () =>
                        remoteApi.updateDonation(id, {
                          status: target.status === 'available' ? 'completed' : 'available',
                        }),
                      'تم تحديث حالة التسليم'
                    );
                    return;
                  }
                  setDb(api.toggleDonationStatus(db, id));
                  showToast('تم تحديث حالة التسليم');
                }}
                onQuickSwitchRole={handleQuickDemoSwitch}
                onResetDemoData={() => {
                  if (LIVE_BACKEND) return;
                  const fresh = api.resetDemoData();
                  setDb(fresh);
                  showToast('تمت إعادة ضبط البيانات التجريبية');
                }}
                onLogout={handleLogout}
              />
            )}

            {effectiveTab === 'admin' && isAdmin && (
              <AdminPanel
                currentUser={currentUser}
                db={db}
                onApproveCard={(userId) => {
                  const target = db.users.find((u) => u.id === userId);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.approveStudentCard(userId, target?.idCardStoragePath),
                      'تم تفعيل الحساب وحذف صورة البطاقة تلقائياً'
                    );
                    return;
                  }
                  setDb(api.approveStudentCard(db, userId));
                  showToast('تم تفعيل الحساب وحذف صورة البطاقة تلقائياً');
                }}
                onRejectCard={(userId, reason) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.rejectStudentCard(userId, reason),
                      'تم إرسال سبب الرفض للطالب'
                    );
                    return;
                  }
                  setDb(api.rejectStudentCard(db, userId, reason));
                  showToast('تم إرسال سبب الرفض للطالب');
                }}
                onSetAdminRole={(userId, flag, perms, scope) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.setAdminRole(userId, flag, perms, scope),
                      flag ? 'تم تحديث صلاحيات ونطاق المشرف' : 'تم سحب صلاحية الإشراف'
                    );
                    return;
                  }
                  setDb(api.setAdminRole(db, userId, flag, perms, scope));
                  showToast(flag ? 'تم تحديث صلاحيات ونطاق المشرف' : 'تم سحب صلاحية الإشراف');
                }}
                onTogglePinPost={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(() =>
                      remoteApi.updatePost(postId, { isPinned: !target.isPinned }, false)
                    );
                    return;
                  }
                  setDb(api.updatePost(db, postId, { isPinned: !target.isPinned }, false));
                }}
                onToggleLockPost={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(() =>
                      remoteApi.updatePost(
                        postId,
                        { commentsLocked: !target.commentsLocked },
                        false
                      )
                    );
                    return;
                  }
                  setDb(
                    api.updatePost(db, postId, { commentsLocked: !target.commentsLocked }, false)
                  );
                }}
                onDeletePost={(postId) => {
                  const target = db.posts.find((p) => p.id === postId);
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deletePost(postId, target?.images ?? []),
                      'تم حذف المنشور'
                    );
                    return;
                  }
                  setDb(api.deletePost(db, postId));
                  showToast('تم حذف المنشور');
                }}
                onDeleteLecture={(lectureId) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.deleteLecture(lectureId),
                      'تم حذف المحاضرة من الأرشيف'
                    );
                    return;
                  }
                  setDb(api.deleteLecture(db, lectureId));
                  showToast('تم حذف المحاضرة من الأرشيف');
                }}
                onUpdateReportStatus={(reportId, status) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updateReportStatus(reportId, status, currentUser.id),
                      status === 'resolved' ? 'تمت معالجة البلاغ' : 'تم تجاهل البلاغ'
                    );
                    return;
                  }
                  setDb(api.updateReportStatus(db, reportId, status));
                  showToast(status === 'resolved' ? 'تمت معالجة البلاغ' : 'تم تجاهل البلاغ');
                }}
                onToggleBanUser={(userId) => {
                  const target = db.users.find((u) => u.id === userId);
                  if (!target) return;
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.toggleBanUser(userId, !target.isBanned),
                      'تم تحديث حالة الحساب'
                    );
                    return;
                  }
                  setDb(api.toggleBanUser(db, userId));
                  showToast('تم تحديث حالة الحساب');
                }}
                onDeleteUser={(userId) => {
                  if (LIVE_BACKEND) {
                    const target = db.users.find((u) => u.id === userId);
                    const mediaUrls: Array<string | undefined> = [
                      ...db.posts
                        .filter((p) => p.authorId === userId)
                        .flatMap((p) => p.images),
                      ...db.posts.flatMap((p) =>
                        p.comments.filter((c) => c.authorId === userId).map((c) => c.imageUrl)
                      ),
                      ...db.donations.filter((d) => d.ownerId === userId).map((d) => d.imageUrl),
                    ];
                    void runRemoteMutation(
                      () =>
                        remoteApi.deleteUser(userId, {
                          idCardStoragePath: target?.idCardStoragePath,
                          mediaUrls,
                        }),
                      'تم حذف الحساب نهائياً'
                    );
                    return;
                  }
                  setDb(api.deleteUser(db, userId));
                  showToast('تم حذف الحساب نهائياً');
                }}
                onUpdateUserBadge={(userId, badge) => {
                  // Optimistic local update so "بدون شارة" appears immediately.
                  setDb((prev) => ({
                    ...prev,
                    users: prev.users.map((u) =>
                      u.id === userId ? { ...u, badge: badge ?? undefined } : u
                    ),
                  }));
                  if (LIVE_BACKEND) {
                    void (async () => {
                      const error = await remoteApi.updateProfile(userId, { badge });
                      if (error) {
                        showToast(error);
                        await refreshRemote();
                        return;
                      }
                      await refreshRemote();
                      showToast('تم تحديث شارة المستخدم');
                    })();
                    return;
                  }
                  setDb(api.updateProfile(db, userId, { badge }));
                  showToast('تم تحديث شارة المستخدم');
                }}
                onRealtimeRefresh={refreshRemote}
                onPromoteAllStudents={() => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.promoteAllStudentsOneYear(),
                      'تمت ترقية جميع الطلاب المفعّلين سنة للأمام'
                    );
                    return;
                  }
                  setDb(api.promoteAllStudentsOneYear(db));
                  showToast('تمت ترقية جميع الطلاب المفعّلين سنة للأمام');
                }}
                onUpdateConfig={(config) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.updateConfig(config, currentUser.id),
                      'تم تحديث الفلاتر والأقسام'
                    );
                    return;
                  }
                  setDb(api.updateConfig(db, config));
                  showToast('تم تحديث الفلاتر والأقسام');
                }}
                onSendBroadcast={(payload) => {
                  if (LIVE_BACKEND) {
                    void runRemoteMutation(
                      () => remoteApi.sendBroadcast(payload),
                      'تم إرسال الإعلان العام'
                    );
                    return;
                  }
                  setDb(api.sendBroadcast(db, payload));
                  showToast('تم إرسال الإعلان العام');
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (5 icons) */}
      <nav
        aria-label="التنقل السفلي"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#181B25]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
                  active
                    ? 'text-[#6D28D9] dark:text-violet-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10.5px] font-bold leading-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Lightweight Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[80] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 text-sm font-semibold shadow-lg whitespace-nowrap animate-fade-in"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
