import { useState } from 'react';
import { Clock, LogOut, ShieldAlert, Upload, ShieldCheck } from 'lucide-react';
import { Logo } from './Logo';
import { compressImageToWebP } from '../utils/imageCompressor';
import type { UserProfile } from '../types';

interface PendingApprovalScreenProps {
  user: UserProfile;
  isLiveBackend?: boolean;
  onReupload: (imageDataUrl: string) => Promise<void> | void;
  onLogout: () => void;
  onQuickDemoSwitch: (mode: 'student' | 'super_admin') => void;
}

export function PendingApprovalScreen({
  user,
  isLiveBackend = false,
  onReupload,
  onLogout,
  onQuickDemoSwitch,
}: PendingApprovalScreenProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRejected = user.verificationStatus === 'rejected';
  const needsCardUpload = isRejected || (isLiveBackend && !user.idCardStoragePath);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const result = await compressImageToWebP(file);
      await onReupload(result.dataUrl);
    } catch {
      setError('تعذر ضغط الصورة، يرجى اختيار صورة واضحة.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] flex items-center justify-center p-5">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181B25] p-7 shadow-sm border border-slate-200/70 dark:border-slate-800 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-300 flex items-center justify-center mx-auto mb-5">
          <Logo className="w-7 h-7" />
        </div>

        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 ${
            isRejected
              ? 'bg-red-50 text-[#EF4444] dark:bg-red-950/50'
              : 'bg-amber-50 text-[#F59E0B] dark:bg-amber-950/40'
          }`}
        >
          {isRejected ? <ShieldAlert className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
        </div>

        <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
          {isRejected
            ? 'يرجى إعادة رفع البطاقة الجامعية'
            : needsCardUpload
              ? 'أكمل رفع البطاقة الجامعية'
              : 'حسابك قيد المراجعة والتوثيق'}
        </h1>
        <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {isRejected
            ? 'راجعت الإدارة طلبك ووجدت أن صورة البطاقة تحتاج تعديلاً قبل تفعيل الحساب.'
            : needsCardUpload
              ? `أهلاً ${user.fullName}، يرجى إرفاق صورة واضحة لبطاقتك الجامعية لإرسال طلبك للمراجعة. تُحذف الصورة تلقائياً فور الموافقة.`
              : `أهلاً ${user.fullName}، يقوم أحد المشرفين بمراجعة بطاقتك الجامعية حالياً. فور الموافقة سيتم تفعيل حسابك وحذف صورة البطاقة تلقائياً.`}
        </p>

        {isRejected && user.rejectionReason && (
          <div className="mt-4 rounded-xl bg-red-50 dark:bg-red-950/40 p-4 text-right">
            <p className="text-xs font-bold text-[#EF4444] mb-1">سبب الرفض:</p>
            <p className="text-sm text-slate-800 dark:text-slate-200">{user.rejectionReason}</p>
          </div>
        )}

        {error && (
          <p className="mt-3 text-xs font-semibold text-[#EF4444]">{error}</p>
        )}

        {needsCardUpload && (
          <label className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] text-white py-3 px-4 text-sm font-bold cursor-pointer hover:bg-[#5B21B6] transition-colors min-h-[48px]">
            <Upload className="w-4 h-4" />
            <span>
              {uploading
                ? 'جارٍ الرفع...'
                : isRejected
                  ? 'إعادة رفع البطاقة الجامعية'
                  : 'رفع البطاقة الجامعية'}
            </span>
            <input type="file" accept="image/*" onChange={handleFile} className="sr-only" />
          </label>
        )}

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          {!isLiveBackend && (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                للمعاينة السريعة داخل البيئة التجريبية:
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onQuickDemoSwitch('super_admin')}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 py-2.5 text-xs font-bold min-h-[40px]"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>دخول كسوبر أدمن</span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuickDemoSwitch('student')}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-200 py-2.5 text-xs font-bold min-h-[40px]"
                >
                  <span>حساب طالب مفعّل</span>
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-2.5 text-sm font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    </div>
  );
}
