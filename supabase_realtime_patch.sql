-- =========================================================================
-- الهمك (Al-Hemak) — Safe Supabase Realtime Patch
-- شغّل هذا الملف يدوياً في Supabase SQL Editor.
--
-- خصائص الملف:
--   • آمن لإعادة التشغيل (Idempotent) — لا يعطي خطأ إذا كان Realtime مفعّلاً مسبقاً.
--   • لا يعدّل أي سياسات RLS أو Triggers أو بيانات موجودة.
--   • يُفعّل Realtime على الجدولين public.notifications و public.profiles فقط.
--
-- ملاحظة: Supabase Realtime يحترم سياسات RLS وصلاحيات الأعمدة القائمة، لذا:
--   - إشعارات المستخدم المباشرة تصل لصاحبها فقط (user_id = auth.uid()).
--   - تحديثات profiles تصل للمستخدمين المسموح لهم بقراءة الصفوف (الأدمن/السوبر أدمن).
-- =========================================================================

do $$
declare
  pub_exists boolean := false;
  pub_all_tables boolean := false;
begin
  -- 1) التأكد من وجود منشور supabase_realtime (موجود افتراضياً في مشاريع Supabase).
  select true, p.puballtables
    into pub_exists, pub_all_tables
  from pg_publication p
  where p.pubname = 'supabase_realtime';

  if not coalesce(pub_exists, false) then
    execute 'create publication supabase_realtime';
    pub_all_tables := false;
    raise notice 'Created publication supabase_realtime.';
  end if;

  -- إذا كان المنشور FOR ALL TABLES فكل الجداول مشمولة تلقائياً ولا حاجة لأي إجراء.
  if pub_all_tables then
    raise notice 'Publication supabase_realtime is FOR ALL TABLES; notifications and profiles are already included.';
    return;
  end if;

  -- 2) إضافة public.notifications إلى المنشور إن لم تكن مضافة.
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    execute 'alter publication supabase_realtime add table public.notifications';
    raise notice 'Added public.notifications to supabase_realtime.';
  else
    raise notice 'public.notifications is already in supabase_realtime.';
  end if;

  -- 3) إضافة public.profiles إلى المنشور إن لم تكن مضافة.
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    execute 'alter publication supabase_realtime add table public.profiles';
    raise notice 'Added public.profiles to supabase_realtime.';
  else
    raise notice 'public.profiles is already in supabase_realtime.';
  end if;
end
$$;

-- للتحقق بعد التشغيل (قراءة فقط):
-- select schemaname, tablename
-- from pg_publication_tables
-- where pubname = 'supabase_realtime'
--   and schemaname = 'public'
-- order by tablename;
