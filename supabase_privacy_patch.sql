-- =========================================================================
-- الهمك (Al-Hemak) — Privacy, Contact Columns & Google OAuth Profile Patch
-- شغّل هذا الملف في Supabase SQL Editor (آمن لإعادة التشغيل / idempotent).
--
-- ماذا يعالج؟
--   1) عمود profile_completed للتفريق بين مستخدمي Google الجدد والملفات المكتملة.
--   2) تحديث تريغر handle_new_user ليدعم Google OAuth (full_name / name).
--   3) تحديث تريغر enforce_profile_update_security لعدم إرجاع profile_completed.
--   4) منع أي طالب موثّق من قراءة email أو phone مباشرة من public.profiles
--      عبر صلاحيات الأعمدة (Column Privileges).
--   5) إتاحة email/phone لصاحب الحساب أو الأدمن المخوّل داخل نطاقه فقط
--      عبر الدالة public.get_profile_contacts().
--   6) إبقاء public.public_profiles متاحاً للطلاب الموثّقين (بلا email/phone).
--   7) إعادة تأكيد صلاحيات anon (app_config فقط) لإصلاح قراءة الإعدادات.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1) حالة إكمال الملف الشخصي
-- -------------------------------------------------------------------------
alter table public.profiles
  add column if not exists profile_completed boolean not null default false;

-- -------------------------------------------------------------------------
-- 2) تريغر إنشاء الملف الشخصي تلقائياً عند أول تسجيل عبر Google OAuth
--    مستخدمو Google لا يملكون year/specialty في metadata → profile_completed = false
--    فيظهر لهم في التطبيق تدفق "إكمال الملف الشخصي".
-- -------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (
    id,
    email,
    full_name,
    year,
    specialty,
    telegram,
    phone,
    role,
    admin_permissions,
    verification_status,
    is_banned,
    profile_completed
  )
  values (
    new.id,
    coalesce(lower(new.email), new.id::text || '@placeholder.local'),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      'طالب جديد'
    ),
    coalesce(nullif(new.raw_user_meta_data ->> 'year', ''), 'السنة الأولى'),
    coalesce(nullif(new.raw_user_meta_data ->> 'specialty', ''), 'تحكم وأتمتة'),
    nullif(trim(new.raw_user_meta_data ->> 'telegram'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    'student',
    '{"cards": false, "content": false, "lectures": false, "full": false}'::jsonb,
    'pending',
    false,
    (
      nullif(trim(new.raw_user_meta_data ->> 'year'), '') is not null
      and nullif(trim(new.raw_user_meta_data ->> 'specialty'), '') is not null
    )
  )
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: حسابات auth القديمة التي لا تملك صف profile بعد
insert into public.profiles (
  id,
  email,
  full_name,
  year,
  specialty,
  telegram,
  phone,
  role,
  admin_permissions,
  verification_status,
  is_banned,
  profile_completed
)
select
  u.id,
  lower(u.email),
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
    'طالب جديد'
  ),
  coalesce(nullif(u.raw_user_meta_data ->> 'year', ''), 'السنة الأولى'),
  coalesce(nullif(u.raw_user_meta_data ->> 'specialty', ''), 'تحكم وأتمتة'),
  nullif(trim(u.raw_user_meta_data ->> 'telegram'), ''),
  nullif(trim(u.raw_user_meta_data ->> 'phone'), ''),
  'student',
  '{"cards": false, "content": false, "lectures": false, "full": false}'::jsonb,
  'pending',
  false,
  (
    nullif(trim(u.raw_user_meta_data ->> 'year'), '') is not null
    and nullif(trim(u.raw_user_meta_data ->> 'specialty'), '') is not null
  )
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
  and u.email is not null
  and not exists (
    select 1 from public.profiles p2 where lower(p2.email) = lower(u.email)
  )
on conflict do nothing;

-- Backfill: اعتبار الملفات القديمة المكتملة (رفعت بطاقة / حالتها approved أو rejected /
-- سجّلت سابقاً عبر نموذج البريد مع year و specialty) مكتملة حتى لا تُعاد عليها شاشة الإكمال.
update public.profiles p
set profile_completed = true
where p.profile_completed = false
  and (
    p.id_card_object_key is not null
    or p.verification_status in ('approved', 'rejected')
    or exists (
      select 1 from auth.users u
      where u.id = p.id
        and nullif(trim(u.raw_user_meta_data ->> 'year'), '') is not null
        and nullif(trim(u.raw_user_meta_data ->> 'specialty'), '') is not null
    )
  );

-- -------------------------------------------------------------------------
-- 3) تريغر حماية التحديث: يسمح للمستخدم بتحويل profile_completed من false إلى
--    true فقط (عند إكمال ملفه)، ويمنع إرجاعه أو التلاعب بحالة الاكتمال.
-- -------------------------------------------------------------------------
create or replace function public.enforce_profile_update_security()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  actor_is_super boolean;
  actor_can_cards boolean;
  actor_can_content boolean;
begin
  -- Allow server/service_role operations (where auth.uid() is null)
  if actor_id is null then
    return new;
  end if;

  actor_is_super := public.is_super_admin(actor_id);

  -- Super admins have full authority
  if actor_is_super then
    return new;
  end if;

  -- Nobody except super_admin can touch role, admin_permissions, admin_scope, or email
  if new.role is distinct from old.role
     or new.admin_permissions is distinct from old.admin_permissions
     or new.admin_scope is distinct from old.admin_scope
     or new.email is distinct from old.email then
    raise exception 'Only super_admin can modify roles, permissions, scope, or email';
  end if;

  -- A profile may only move forward from incomplete (false) to completed (true)
  if new.profile_completed is distinct from old.profile_completed
     and not (old.profile_completed = false and new.profile_completed = true) then
    raise exception 'profile_completed cannot be reverted once set';
  end if;

  -- Self update (student or admin updating own profile fields)
  if actor_id = old.id then
    if new.is_banned is distinct from old.is_banned
       or new.badge is distinct from old.badge then
      raise exception 'Users cannot modify ban status or badges';
    end if;

    -- Self can only move verification_status back to pending when re-uploading a rejected ID card
    if new.verification_status is distinct from old.verification_status then
      if not (old.verification_status = 'rejected' and new.verification_status = 'pending' and new.id_card_object_key is not null) then
        raise exception 'Users cannot self-approve their account';
      end if;
    end if;

    return new;
  end if;

  -- Admin updating another user inside their scope
  actor_can_cards := public.can_review_card(actor_id, old.year, old.specialty);
  actor_can_content := public.can_manage_content(actor_id, old.year, old.specialty);

  if old.role = 'super_admin' then
    raise exception 'Admins cannot modify super_admin accounts';
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.rejection_reason is distinct from old.rejection_reason
     or new.id_card_object_key is distinct from old.id_card_object_key then
    if not actor_can_cards then
      raise exception 'Insufficient cards permission or out of admin scope';
    end if;
  end if;

  if new.is_banned is distinct from old.is_banned
     or new.badge is distinct from old.badge then
    if not actor_can_content then
      raise exception 'Insufficient content permission or out of admin scope';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_security on public.profiles;
create trigger trg_profiles_security
  before update on public.profiles
  for each row execute function public.enforce_profile_update_security();

-- -------------------------------------------------------------------------
-- 4) RPC مقيدة لقراءة email/phone:
--    - صاحب الحساب يرى بريده/هاتفه فقط.
--    - السوبر أدمن يرى الجميع.
--    - الأدمن المخوّل (cards أو content) يرى فقط من هم داخل نطاق admin_scope.
-- -------------------------------------------------------------------------
create or replace function public.get_profile_contacts()
returns table (id uuid, email text, phone text)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select p.id, p.email, p.phone
  from public.profiles p
  where auth.uid() is not null
    and (
      p.id = auth.uid()
      or (
        (
          public.has_admin_permission(auth.uid(), 'cards')
          or public.has_admin_permission(auth.uid(), 'content')
        )
        and public.is_within_admin_scope(auth.uid(), p.year, p.specialty)
      )
    );
$$;

revoke all on function public.get_profile_contacts() from public, anon;
grant execute on function public.get_profile_contacts() to authenticated;

-- -------------------------------------------------------------------------
-- 5) حصر قراءة الأعمدة على public.profiles:
--    إلغاء SELECT على الجدول كاملاً ثم منحه على كل الأعمدة ما عدا email و phone.
--    ملاحظة: التريغر الداخلي (SECURITY DEFINER) والتطبيق (service_role) لا يتأثران.
-- -------------------------------------------------------------------------
revoke all on table public.profiles from public, anon, authenticated;
revoke select (email, phone) on table public.profiles from public, anon, authenticated;

grant insert, update, delete on table public.profiles to authenticated;

grant select (
  id,
  full_name,
  year,
  specialty,
  telegram,
  role,
  admin_permissions,
  admin_scope,
  verification_status,
  rejection_reason,
  id_card_object_key,
  badge,
  is_banned,
  created_at,
  updated_at,
  profile_completed
) on table public.profiles to authenticated;

-- -------------------------------------------------------------------------
-- 6) إبقاء public.public_profiles آمناً ومتاحاً للمستخدمين المسجّلين:
--    security_invoker = true يطبّق RLS المستدعي (الطلاب الموثّقون يرون الجميع)،
--    والأعمدة المكشوفة لا تتضمن email أو phone أو id_card_object_key.
-- -------------------------------------------------------------------------
create or replace view public.public_profiles
with (security_invoker = true)
as
select
  id,
  full_name,
  year,
  specialty,
  telegram,
  role,
  badge,
  verification_status,
  is_banned,
  created_at
from public.profiles;

revoke all on public.public_profiles from anon;
grant select on public.public_profiles to authenticated;

-- -------------------------------------------------------------------------
-- 7) تأكيد صلاحيات الزوار (anon): app_config فقط، وبقية الجداول محجوبة
-- -------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select on public.app_config to anon;
