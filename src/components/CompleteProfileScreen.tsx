import { useState } from 'react';
import { AlertCircle, IdCard, LogOut, ShieldCheck, Upload } from 'lucide-react';
import { Logo } from './Logo';
import { SafeImage } from './SharedUI';
import { compressImageToWebP } from '../utils/imageCompressor';
import type { AppConfig, UserProfile } from '../types';

interface CompleteProfileScreenProps {
  user: UserProfile;
  config: AppConfig;
  onComplete: (payload: {
    fullName: string;
    year: string;
    specialty: string;
    telegram?: string;
    idCardImage: string;
  }) => Promise<string | null> | string | null;
  onLogout: () => void;
}

const PLACEHOLDER_NAME = 'طالب جديد';

export function CompleteProfileScreen({
  user,
  config,
  onComplete,
  onLogout,
}: CompleteProfileScreenProps) {
  const defaultYear = config.years.includes(user.year)
    ? user.year
    : config.years[0] ?? 'السنة الأولى';
  const defaultSpecialty = config.specialties.includes(user.specialty)
    ? user.specialty
    : config.specialties[0] ?? 'تحكم وأتمتة';

  const [fullName, setFullName] = useState(
    user.fullName && user.fullName !== PLACEHOLDER_NAME ? user.fullName : ''
  );
  const [year, setYear] = useState(defaultYear);
  const [specialty, setSpecialty] = useState(defaultSpecialty);
  const [telegram, setTelegram] = useState(user.telegram ?? '');
  const [idCardImage, setIdCardImage] = useState('');
  const [idCardSizeKB, setIdCardSizeKB] = useState<number | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setCompressing(true);
    try {
      const result = await compressImageToWebP(file);
      setIdCardImage(result.dataUrl);
      setIdCardSizeKB(result.sizeKB);
    } catch {
      setError('تعذر معالجة الصورة، يرجى اختيار صورة بصيغة JPG أو PNG أو WebP.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (!idCardImage) {
      setError('يرجى إرفاق صورة البطاقة الجامعية للتحقق.');
      return;
    }
    setSubmitting(true);
    try {
      const err = await onComplete({
        fullName: fullName.trim(),
        year,
        specialty,
        telegram: telegram.trim() || undefined,
        idCardImage,
      });
      if (err) setError(err);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب التوثيق.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-lg">
        {/* Header card */}
        <div className="rounded-2xl bg-[#6D28D9] text-white p-6 sm:p-7">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <Logo className="w-7 h-7 text-white" />
            </div>
            <div>
              <p className="text-xs font-semibold text-violet-200">الهمك · خطوة واحدة متبقية</p>
              <h1 className="text-xl sm:text-2xl font-extrabold leading-tight">
                إكمال الملف الشخصي
              </h1>
            </div>
          </div>
          <p className="mt-4 text-sm text-violet-100 leading-relaxed">
            أهلاً {fullName.trim() || 'بك'}، أكمل بياناتك الجامعية وارفع صورة بطاقتك الجامعية
            لإرسال طلب التوثيق إلى الإدارة.
          </p>
          {user.email && (
            <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-violet-100">
              <span className="shrink-0">تم الدخول عبر Google:</span>
              <span dir="ltr" className="truncate">
                {user.email}
              </span>
            </div>
          )}
        </div>

        {/* Form card */}
        <div className="mt-4 rounded-2xl bg-white dark:bg-[#181B25] p-6 sm:p-7 shadow-sm border border-slate-200/70 dark:border-slate-800">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] p-3 text-sm font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="complete-full-name"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                الاسم الكامل
              </label>
              <input
                id="complete-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="مثال: محمد الأحمد"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                تمت تعبئته تلقائياً من حساب Google إن توفر، ويمكنك تعديله.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="complete-year"
                  className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  السنة الدراسية
                </label>
                <select
                  id="complete-year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                >
                  {config.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="complete-specialty"
                  className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  الاختصاص
                </label>
                <select
                  id="complete-specialty"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                >
                  {config.specialties.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="complete-telegram"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                معرّف تليغرام (اختياري)
              </label>
              <input
                id="complete-telegram"
                type="text"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                placeholder="@username"
                dir="ltr"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm text-left text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
              />
            </div>

            {/* University ID Card Upload */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                صورة البطاقة الجامعية
              </label>
              <p className="flex items-start gap-2 text-xs text-[#6D28D9] dark:text-violet-300 bg-[#6D28D9]/8 dark:bg-[#6D28D9]/20 rounded-xl px-3 py-2 mb-2 leading-relaxed">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  صورة البطاقة سرية ومخصصة للتحقق من الهوية الجامعية فقط، وتُحذف تلقائياً من
                  الخادم فور الموافقة على الحساب.
                </span>
              </p>
              <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0F1117] p-4 cursor-pointer hover:border-[#6D28D9] transition-colors">
                {idCardImage ? (
                  <div className="w-full space-y-2">
                    <SafeImage
                      src={idCardImage}
                      alt="معاينة البطاقة الجامعية"
                      className="w-full h-36 object-cover rounded-lg"
                    />
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>تم ضغط الصورة بصيغة WebP ({idCardSizeKB ?? 120}KB)</span>
                      <span className="text-[#6D28D9] font-semibold">تغيير الصورة</span>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-2">
                    <Upload className="w-6 h-6 text-[#6D28D9] mx-auto mb-1.5" />
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 block">
                      {compressing ? 'جارٍ ضغط الصورة...' : 'ارفق صورة البطاقة الجامعية'}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      تُحوّل تلقائياً إلى WebP بحجم ~150KB
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={compressing || submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] py-3 text-sm font-bold text-white hover:bg-[#5B21B6] disabled:opacity-60 transition-colors min-h-[48px] mt-2"
            >
              <IdCard className="w-4 h-4" />
              <span>{submitting ? 'جارٍ إرسال طلب التوثيق...' : 'إرسال طلب التوثيق'}</span>
            </button>
          </form>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-2.5 text-sm font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
        >
          <LogOut className="w-4 h-4" />
          <span>تسجيل الخروج / تبديل حساب Google</span>
        </button>
      </div>
    </div>
  );
}
