# الهمك — Al-Hemak

منصة ويب (PWA) لطلاب كلية الهندسة الميكانيكية والكهربائية: أسئلة دراسية، إعلانات، تبرعات وتبادل كتب وقطع، أرشيف محاضرات، وتوثيق الحساب بالبطاقة الجامعية.

- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind CSS 4 (`lucide-react`)
- **Backend:** Supabase (Auth + Postgres + Storage) — تسجيل الدخول عبر **Google OAuth** فقط
- **Hosting:** Cloudflare Pages (SPA fallback عبر `public/_redirects`)

## المتطلبات

- Node.js 22+ (يوصى بـ `NODE_VERSION=22` على Cloudflare Pages)
- npm

## التشغيل المحلي

```bash
npm install
cp .env.example .env   # ثم ضع قيم Supabase الحقيقية
npm run dev            # http://localhost:3000
```

بدون مفاتيح صالحة في بيئة التطوير (`import.meta.env.DEV`) يعمل التطبيق بوضع معاينة محلي (Mock Data). في بناء الإنتاج لا توجد بيانات تجريبية إطلاقاً؛ إذا لم تكن مفاتيح Supabase صالحة تظهر شاشة "إعدادات الخادم غير مكتملة".

## متغيرات البيئة

أنشئ ملف `.env` محلياً (أو أضف المتغيرات في Cloudflare Pages → Settings → Environment variables):

| المتغير | الوصف |
| --- | --- |
| `VITE_SUPABASE_URL` | رابط مشروع Supabase، مثل `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | مفتاح Supabase العام `anon` / publishable key (آمن للمتصفح) |
| `NODE_VERSION` | (اختياري على Cloudflare) `22` |

> ⚠️ لا تضع أبداً `service_role` أو `sb_secret_...` في متغيرات `VITE_*`؛ فهي تُضمَّن في حزمة المتصفح.

## قاعدة البيانات

شغّل ملفات SQL التالية في Supabase SQL Editor حسب الحاجة (كلها آمنة لإعادة التشغيل):

1. `supabase_schema.sql` — المخطط الكامل لمشروع جديد.
2. `supabase_security_patch.sql` — تقوية RLS وسياسات التخزين وحذف الحسابات.
3. `supabase_privacy_patch.sql` — خصوصية `email`/`phone` + عمود `profile_completed` الخاص بـ Google OAuth.
4. `supabase_realtime_patch.sql` — تفعيل Supabase Realtime بأمان على جدولي `notifications` و`profiles` فقط (لا يعدّل RLS أو Triggers).

## النشر على Cloudflare Pages

الإعدادات جاهزة في `wrangler.toml` و`public/_redirects`.

### الطريقة الأولى: الربط مع GitHub (تلقائي عند كل Push)

| الإعداد | القيمة |
| --- | --- |
| Framework preset | `Vite` أو `None` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variables | `VITE_SUPABASE_URL`، `VITE_SUPABASE_ANON_KEY`، و`NODE_VERSION=22` |

### الطريقة الثانية: الرفع المباشر عبر Wrangler

```bash
npm run build
npx wrangler login
npx wrangler pages deploy
```

### بعد النشر — إعداد Google OAuth

أضف رابط الموقع (`https://<project>.pages.dev`) إلى:

- **Supabase Dashboard → Authentication → URL Configuration → Site URL / Redirect URLs**
- **Google Cloud Console → OAuth Client → Authorized redirect URIs** (يبقى `https://<project-ref>.supabase.co/auth/v1/callback`)

## الفحوصات

```bash
npm run lint    # tsc --noEmit
npm test        # tsx --test (Unit tests)
npm run build   # vite build
```
