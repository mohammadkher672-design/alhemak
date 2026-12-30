-- =========================================================================
-- الهمك (Al-Hemak) — Security Patch (idempotent)
-- شغّل هذا الملف في Supabase SQL Editor بعد التحديثات الجديدة.
-- متوافق مع supabase_privacy_patch.sql ولا يلغي حماية أعمدة email/phone.
-- =========================================================================

-- 1) public_profiles: إبقاء security_invoker = true (حتى لا يعيد أي تشغيل للسكيما تعطيله)
--    ملاحظة: سياسة SELECT على profiles تتضمن is_verified_student(auth.uid())،
--    لذلك المستخدمون الموثّقون يستمرون برؤية أسماء الطلاب وسنواتهم واختصاصاتهم.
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

-- 2) حذف الحسابات من لوحة الإدارة (سوبر أدمن فقط) دون كشف service_role في الواجهة
create or replace function public.admin_delete_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_super_admin(auth.uid()) then
    raise exception 'Only super_admin can delete users';
  end if;
  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'Invalid target user';
  end if;
  if exists (
    select 1 from public.profiles
    where id = target_user_id and role = 'super_admin'
  ) then
    raise exception 'Cannot delete a super_admin account';
  end if;

  delete from auth.users where id = target_user_id;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- 3) باكت id-cards (خاص): الحذف محصور بالأدمن المخوّل فقط (عند القبول أو حذف الحساب)
drop policy if exists "Owners or scoped admins delete ID cards" on storage.objects;
drop policy if exists "Authorized admins delete ID cards" on storage.objects;
create policy "Authorized admins delete ID cards"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'id-cards'
    and (
      public.is_super_admin(auth.uid())
      or exists (
        select 1 from public.profiles owner
        where owner.id = public.extract_storage_owner_uuid(name)
          and public.can_review_card(auth.uid(), owner.year, owner.specialty)
      )
    )
  );

-- 4) باكت media (عام): التعديل محصور بالمستخدم الموثّق/الأدمن داخل مجلده فقط
drop policy if exists "Owners update own media" on storage.objects;
create policy "Owners update own media"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  )
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

-- 5) عمود إكمال الملف الشخصي + إنشاء ملف الطالب تلقائياً عند التسجيل (Google OAuth)
alter table public.profiles
  add column if not exists profile_completed boolean not null default false;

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

-- Backfill: أي حسابات auth قديمة بلا صف profile (من محاولات تسجيل سابقة)
insert into public.profiles (
  id, email, full_name, year, specialty, telegram, phone,
  role, admin_permissions, verification_status, is_banned, profile_completed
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

-- Backfill: اعتبار الملفات القديمة المكتملة مكتملة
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

-- 5b) تريغر حماية التحديث: يسمح بتحويل profile_completed من false إلى true فقط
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

-- 6) RPC لقراءة email/phone لصاحب الحساب أو الأدمن المخوّل داخل نطاقه فقط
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

-- 7) صلاحيات الجداول (RLS يبقى الحاكم على الصفوف)
grant usage on schema public to anon, authenticated;

-- الزوار غير المسجّلين يقرؤون إعدادات التطبيق العامة فقط (شاشة الدخول/التسجيل)
revoke all on all tables in schema public from anon;
grant select on public.app_config to anon;

-- المستخدمون المسجّلون: سياسات RLS تحدد ما يُسمح به لكل صف
grant select, insert, update, delete on table
  public.app_config,
  public.posts,
  public.comments,
  public.likes,
  public.donations,
  public.lectures,
  public.reports,
  public.notifications,
  public.notification_reads
to authenticated;

-- profiles: لا يجوز منح SELECT على الجدول كاملاً لأنه يكشف email/phone.
-- نلغي الكل ثم نمنح DML + SELECT على كل الأعمدة ما عدا email و phone.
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

grant select on public.public_profiles to authenticated;

-- 8) تقييد تنفيذ الدوال الحساسة (SECURITY DEFINER) على المستخدمين المسجّلين فقط
revoke all on function public.is_super_admin(uuid) from public, anon;
revoke all on function public.is_admin(uuid) from public, anon;
revoke all on function public.is_verified_student(uuid) from public, anon;
revoke all on function public.has_admin_permission(uuid, text) from public, anon;
revoke all on function public.is_within_admin_scope(uuid, text, text) from public, anon;
revoke all on function public.can_review_card(uuid, text, text) from public, anon;
revoke all on function public.can_manage_content(uuid, text, text) from public, anon;
revoke all on function public.can_manage_lectures(uuid, text, text) from public, anon;
revoke all on function public.can_add_lecture(uuid, text, text) from public, anon;
revoke all on function public.extract_storage_owner_uuid(text) from public, anon;
revoke all on function public.can_access_id_card_object(uuid, text) from public, anon;
revoke all on function public.can_delete_media_object(uuid, text) from public, anon;
revoke all on function public.promote_all_students_one_year() from public, anon;
revoke all on function public.admin_delete_user(uuid) from public, anon;
revoke all on function public.get_profile_contacts() from public, anon;

grant execute on function public.is_super_admin(uuid) to authenticated;
grant execute on function public.is_admin(uuid) to authenticated;
grant execute on function public.is_verified_student(uuid) to authenticated;
grant execute on function public.has_admin_permission(uuid, text) to authenticated;
grant execute on function public.is_within_admin_scope(uuid, text, text) to authenticated;
grant execute on function public.can_review_card(uuid, text, text) to authenticated;
grant execute on function public.can_manage_content(uuid, text, text) to authenticated;
grant execute on function public.can_manage_lectures(uuid, text, text) to authenticated;
grant execute on function public.can_add_lecture(uuid, text, text) to authenticated;
grant execute on function public.extract_storage_owner_uuid(text) to authenticated;
grant execute on function public.can_access_id_card_object(uuid, text) to authenticated;
grant execute on function public.can_delete_media_object(uuid, text) to authenticated;
grant execute on function public.promote_all_students_one_year() to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.get_profile_contacts() to authenticated;
