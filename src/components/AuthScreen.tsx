import { useEffect, useState } from 'react';
import { Lock, Mail, ShieldCheck, Upload, User, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Logo } from './Logo';
import { SafeImage } from './SharedUI';
import { compressImageToWebP } from '../utils/imageCompressor';
import type { AppConfig } from '../types';

export type SignUpOutcome = string | { error?: string; notice?: string } | null;

function GoogleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

interface AuthScreenProps {
  config: AppConfig;
  isLiveBackend?: boolean;
  oauthError?: string | null;
  onGoogleSignIn: () => Promise<string | null> | string | null;
  onLogin: (email: string, password: string) => Promise<string | null> | string | null;
  onSignUp: (payload: {
    fullName: string;
    email: string;
    password: string;
    year: string;
    specialty: string;
    telegram?: string;
    phone?: string;
    idCardImage: string;
  }) => Promise<SignUpOutcome> | SignUpOutcome;
  onQuickDemoLogin: (mode: 'student' | 'super_admin') => void;
}

export function AuthScreen({
  config,
  isLiveBackend = false,
  oauthError = null,
  onGoogleSignIn,
  onLogin,
  onSignUp,
  onQuickDemoLogin,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState<string | null>(oauthError);
  const [notice, setNotice] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [compressing, setCompressing] = useState(false);

  useEffect(() => {
    if (oauthError) setError(oauthError);
  }, [oauthError]);

  // Login state (mock preview mode only)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Sign up state (mock preview mode only)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [year, setYear] = useState(config.years[0] ?? 'السنة الأولى');
  const [specialty, setSpecialty] = useState(config.specialties[0] ?? 'تحكم وأتمتة');
  const [telegram, setTelegram] = useState('');
  const [phone, setPhone] = useState('');
  const [idCardImage, setIdCardImage] = useState('');
  const [idCardSizeKB, setIdCardSizeKB] = useState<number | null>(null);

  const handleGoogleClick = async () => {
    setError(null);
    setNotice(null);
    setGoogleLoading(true);
    try {
      const err = await onGoogleSignIn();
      if (err) setError(err);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر بدء تسجيل الدخول باستخدام Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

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

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const err = await onLogin(loginEmail, loginPassword);
    if (err) setError(err);
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const outcome = await onSignUp({
      fullName,
      email,
      password,
      year,
      specialty,
      telegram,
      phone,
      idCardImage,
    });
    if (typeof outcome === 'string') {
      setError(outcome);
      return;
    }
    if (outcome?.error) setError(outcome.error);
    if (outcome?.notice) setNotice(outcome.notice);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] dark:bg-[#0F1117] flex flex-col lg:flex-row">
      {/* Editorial brand panel on desktop */}
      <div className="lg:w-[44%] bg-[#6D28D9] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
            <Logo className="w-7 h-7 text-white" />
          </div>
          <span className="text-xl font-extrabold tracking-tight">الهمك</span>
        </div>

        <div className="my-10 lg:my-0 max-w-md">
          <h1 className="text-3xl lg:text-4xl font-extrabold leading-tight [text-wrap:balance]">
            منصة طلاب كلية الهندسة الميكانيكية والكهربائية
          </h1>
          <p className="mt-4 text-violet-100 text-base leading-relaxed">
            مساحة موثقة وآمنة لتبادل الأسئلة الدراسية، الإعلانات الجامعية، ومشاركة الكتب والنوط والقطع المخبرية بين الدفعات.
          </p>

          <div className="mt-8 space-y-3 text-sm text-violet-100">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>توثيق الحساب بالبطاقة الجامعية وحذف الصورة فور الموافقة</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>قسم تبرعات وتبادل مراجع مع تواصل مباشر عبر تليغرام</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>يعمل بسرعة كتطبيق ويب متكامل حتى بدون اتصال</span>
            </div>
          </div>
        </div>

        <div className="hidden lg:block text-xs text-violet-200/80">
          جميع الحقوق محفوظة · مجتمع طلاب الهمك
        </div>
      </div>

      {/* Auth Area */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md">
          {isLiveBackend ? (
            /* Live Supabase mode: Google OAuth only */
            <div className="rounded-2xl bg-white dark:bg-[#181B25] p-6 sm:p-8 shadow-sm border border-slate-200/70 dark:border-slate-800">
              <div className="w-12 h-12 rounded-2xl bg-[#6D28D9]/10 dark:bg-[#6D28D9]/25 text-[#6D28D9] dark:text-violet-300 flex items-center justify-center mb-4">
                <Logo className="w-7 h-7" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                أهلاً بك في الهمك
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                سجّل دخولك أو أنشئ حسابك باستخدام حساب Google. الطلاب الجدد يكملون بعدها
                بياناتهم الجامعية ويرفعون صورة البطاقة لإرسال طلب التوثيق.
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] p-3 text-sm font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleClick}
                disabled={googleLoading}
                className="mt-5 w-full flex items-center justify-center gap-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-4 py-3 text-sm font-extrabold text-slate-800 dark:text-slate-100 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-[#6D28D9]/40 disabled:opacity-60 transition-colors min-h-[52px]"
              >
                {googleLoading ? (
                  <span
                    className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-[#6D28D9] animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <GoogleIcon />
                )}
                <span>
                  {googleLoading ? 'جارٍ التحويل إلى Google...' : 'المتابعة باستخدام Google'}
                </span>
              </button>

              <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                <p className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#6D28D9] dark:text-violet-300 shrink-0 mt-0.5" />
                  <span>دخول آمن عبر Google دون حفظ أي كلمات مرور داخل التطبيق.</span>
                </p>
                <p className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    يُنشأ ملفك تلقائياً من حساب Google، ثم تكمل السنة الدراسية والاختصاص
                    ومعرّف التليغرام وصورة البطاقة الجامعية.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>تُحذف صورة البطاقة الجامعية من الخادم تلقائياً فور موافقة الإدارة.</span>
                </p>
              </div>
            </div>
          ) : (
            /* Development / Mock preview mode: local demo sign-in + forms */
            <>
              <div className="mb-6 rounded-2xl bg-white dark:bg-[#181B25] p-4 shadow-sm border border-slate-200/70 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                  دخول سريع للتجربة الفورية (Preview Mode)
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onQuickDemoLogin('student')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9]/10 text-[#6D28D9] dark:bg-[#6D28D9]/25 dark:text-violet-200 py-2.5 px-3 text-sm font-bold hover:bg-[#6D28D9]/20 transition-colors min-h-[44px]"
                  >
                    <User className="w-4 h-4 shrink-0" />
                    <span>طالب مفعّل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickDemoLogin('super_admin')}
                    className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 py-2.5 px-3 text-sm font-bold hover:opacity-90 transition-opacity min-h-[44px]"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>سوبر أدمن</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#181B25] p-6 sm:p-7 shadow-sm border border-slate-200/70 dark:border-slate-800">
                {/* Segmented Mode Switch */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-2 text-sm font-bold transition-colors min-h-[40px] ${
                      mode === 'login'
                        ? 'bg-white dark:bg-[#181B25] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-2 text-sm font-bold transition-colors min-h-[40px] ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-[#181B25] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    إنشاء حساب
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-[#EF4444] p-3 text-sm font-medium"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="mb-4 flex items-start gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-3 text-sm font-medium"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{notice}</span>
                  </div>
                )}

                {mode === 'login' ? (
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label
                        htmlFor="login-email"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        البريد الإلكتروني
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="login-email"
                          type="email"
                          required
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="sara@alhemak.edu"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] pr-10 pl-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="login-password"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        كلمة السر
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="login-password"
                          type="password"
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] pr-10 pl-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[#6D28D9] py-3 text-sm font-bold text-white hover:bg-[#5B21B6] transition-colors min-h-[48px] mt-2"
                    >
                      دخول إلى المجتمع
                    </button>

                    <div className="text-xs text-center text-slate-500 dark:text-slate-400 pt-1 space-y-0.5 leading-relaxed">
                      <p>
                        حسابات تجريبية:{' '}
                        <span dir="ltr" className="inline-block font-medium">sara@alhemak.edu</span>
                        {' · '}
                        <span dir="ltr" className="inline-block font-medium">admin@alhemak.edu</span>
                      </p>
                      <p>
                        كلمة السر:{' '}
                        <span dir="ltr" className="inline-block font-medium">password123</span>
                      </p>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="signup-name"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        الاسم الكامل
                      </label>
                      <input
                        id="signup-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="مثال: محمد الأحمد"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="signup-email"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        البريد الإلكتروني
                      </label>
                      <input
                        id="signup-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="student@example.com"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="signup-password"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        كلمة السر (6 أحرف على الأقل)
                      </label>
                      <input
                        id="signup-password"
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/20 min-h-[44px]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="signup-year"
                          className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          السنة الدراسية
                        </label>
                        <select
                          id="signup-year"
                          value={year}
                          onChange={(e) => setYear(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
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
                          htmlFor="signup-specialty"
                          className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          الاختصاص
                        </label>
                        <select
                          id="signup-specialty"
                          value={specialty}
                          onChange={(e) => setSpecialty(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                        >
                          {config.specialties.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="signup-telegram"
                          className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          معرّف تليغرام (اختياري)
                        </label>
                        <input
                          id="signup-telegram"
                          type="text"
                          value={telegram}
                          onChange={(e) => setTelegram(e.target.value)}
                          placeholder="@username"
                          dir="ltr"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm text-left focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="signup-phone"
                          className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          رقم الهاتف (اختياري)
                        </label>
                        <input
                          id="signup-phone"
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="09xxxxxxxx"
                          dir="ltr"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1117] px-3 py-2.5 text-sm text-left focus:border-[#6D28D9] focus:outline-none min-h-[44px]"
                        />
                      </div>
                    </div>

                    {/* University ID Card Upload */}
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        صورة البطاقة الجامعية
                      </label>
                      <p className="text-xs text-[#6D28D9] dark:text-violet-300 bg-[#6D28D9]/8 dark:bg-[#6D28D9]/20 rounded-xl px-3 py-2 mb-2 leading-relaxed">
                        صورة البطاقة سرية ومخصصة للتحقق من الهوية الجامعية فقط، وتُحذف تلقائياً من الخادم فور الموافقة على الحساب.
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
                      disabled={compressing}
                      className="w-full rounded-xl bg-[#6D28D9] py-3 text-sm font-bold text-white hover:bg-[#5B21B6] disabled:opacity-60 transition-colors min-h-[48px] mt-2"
                    >
                      إرسال طلب التوثيق
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
