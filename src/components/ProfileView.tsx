import { useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import type { AppConfig, Donation, Post, UserProfile } from '../types';
import { formatRelativeTimeAr, getDonationTypeLabelAr } from '../utils/logic';
import { ConfirmDialog, PWAInstallButton } from './SharedUI';

interface ProfileViewProps {
  currentUser: UserProfile;
  posts: Post[];
  donations: Donation[];
  config: AppConfig;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUpdateProfile: (updates: { year: string; specialty: string; telegram: string }) => void;
  onDeletePost: (postId: string) => void;
  onDeleteDonation: (donationId: string) => void;
  onToggleDonationStatus: (donationId: string) => void;
  onQuickSwitchRole: (mode: 'student' | 'super_admin') => void;
  onResetDemoData: () => void;
  onLogout: () => void;
  isLiveBackend?: boolean;
}

export function ProfileView({
  currentUser,
  posts,
  donations,
  config,
  theme,
  onToggleTheme,
  onUpdateProfile,
  onDeletePost,
  onDeleteDonation,
  onToggleDonationStatus,
  onQuickSwitchRole,
  onResetDemoData,
  onLogout,
  isLiveBackend = false,
}: ProfileViewProps) {
  const [year, setYear] = useState(currentUser.year);
  const [specialty, setSpecialty] = useState(currentUser.specialty);
  const [telegram, setTelegram] = useState(currentUser.telegram ?? '');
  const [savedMsg, setSavedMsg] = useState(false);
  const [activeSection, setActiveSection] = useState<'posts' | 'donations'>('posts');
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'post' | 'donation';
    id: string;
    label: string;
  } | null>(null);

  const myPosts = posts.filter((p) => p.authorId === currentUser.id);
  const myDonations = donations.filter((d) => d.ownerId === currentUser.id);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({ year, specialty, telegram });
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2500);
  };

  return (
    <div className="space-y-5">
      {/* Identity Card */}
      <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-[#6D28D9] text-white flex items-center justify-center text-xl font-extrabold shrink-0">
              {currentUser.fullName.trim().slice(0, 1)}
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {currentUser.fullName}
                </h1>
                <BadgeCheck className="w-5 h-5 text-[#6D28D9] dark:text-violet-400" />
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {currentUser.year} · {currentUser.specialty}
                {currentUser.badge ? ` · ${currentUser.badge}` : ''}
              </p>
              {currentUser.email && (
                <p className="text-xs text-slate-400 mt-0.5">
                  <span dir="ltr" className="inline-block">{currentUser.email}</span>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
            <span>{theme === 'light' ? 'الوضع الداكن' : 'الوضع الفاتح'}</span>
          </button>
        </div>

        {/* Editable profile fields */}
        <form onSubmit={handleSave} className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                السنة الدراسية
              </label>
              <select
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
              >
                {config.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                الاختصاص
              </label>
              <select
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm min-h-[44px]"
              >
                {config.specialties.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                معرّف التليغرام
              </label>
              <input
                type="text"
                dir="ltr"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                placeholder="@username"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm text-left min-h-[44px]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-bold hover:bg-[#5B21B6] transition-colors min-h-[44px]"
            >
              <Save className="w-4 h-4" />
              <span>حفظ التعديلات</span>
            </button>
            {savedMsg && (
              <span className="text-sm font-semibold text-[#10B981]">تم تحديث بياناتك بنجاح</span>
            )}
          </div>
        </form>
      </div>

      {/* My Posts & Donations Management */}
      <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 mb-4">
          <button
            type="button"
            onClick={() => setActiveSection('posts')}
            className={`rounded-lg py-2 text-sm font-bold transition-colors min-h-[40px] ${
              activeSection === 'posts'
                ? 'bg-white dark:bg-[#181B25] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            منشوراتي ({myPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('donations')}
            className={`rounded-lg py-2 text-sm font-bold transition-colors min-h-[40px] ${
              activeSection === 'donations'
                ? 'bg-white dark:bg-[#181B25] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            تبرعاتي ({myDonations.length})
          </button>
        </div>

        {activeSection === 'posts' ? (
          myPosts.length === 0 ? (
            <p className="text-sm text-center text-slate-500 py-6">لم تنشر أي منشور بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myPosts.map((p) => (
                <div key={p.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                      {p.content}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {p.tag} · {formatRelativeTimeAr(p.createdAt)} · {p.comments.length} تعليق
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({ kind: 'post', id: p.id, label: p.content.slice(0, 40) })
                    }
                    aria-label="حذف المنشور"
                    className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )
        ) : myDonations.length === 0 ? (
          <p className="text-sm text-center text-slate-500 py-6">لم تضف أي تبرع أو كتاب بعد.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {myDonations.map((d) => (
              <div key={d.id} className="py-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{d.title}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {getDonationTypeLabelAr(d.type)} ·{' '}
                    {d.status === 'completed' ? 'تم التسليم' : 'متاح'}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleDonationStatus(d.id)}
                    aria-label={d.status === 'completed' ? 'إعادة فتح' : 'تم التسليم'}
                    title={d.status === 'completed' ? 'إعادة فتح' : 'تم التسليم'}
                    className="p-2 rounded-lg text-[#10B981] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({ kind: 'donation', id: d.id, label: d.title })
                    }
                    aria-label={`حذف ${d.title}`}
                    className="p-2 rounded-lg text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* PWA Install + Demo Role Switcher + Logout */}
      <div className="rounded-2xl bg-white dark:bg-[#181B25] border border-slate-200/70 dark:border-slate-800 p-5 space-y-3">
        <PWAInstallButton />

        {!isLiveBackend && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onQuickSwitchRole('student')}
              className="rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
            >
              التبديل: طالب مفعّل
            </button>
            <button
              type="button"
              onClick={() => onQuickSwitchRole('super_admin')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 py-2.5 px-3 text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity min-h-[44px]"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>سوبر أدمن</span>
            </button>
          </div>
        )}

        <div className={`grid gap-2.5 pt-1 ${isLiveBackend ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {!isLiveBackend && (
            <button
              type="button"
              onClick={onResetDemoData}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 px-3 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة ضبط التجربة</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] py-2.5 px-3 text-xs sm:text-sm font-bold hover:bg-red-100 dark:hover:bg-red-950/70 min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirmDelete}
        title={confirmDelete?.kind === 'post' ? 'حذف المنشور نهائياً؟' : 'حذف إعلان التبرع؟'}
        message={`هل تريد حذف "${confirmDelete?.label ?? ''}" نهائياً؟`}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (!confirmDelete) return;
          if (confirmDelete.kind === 'post') onDeletePost(confirmDelete.id);
          else onDeleteDonation(confirmDelete.id);
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}
