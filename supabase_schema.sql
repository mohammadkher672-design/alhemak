-- =========================================================================
-- الهمك (Al-Hemak) - Supabase PostgreSQL Schema & Row Level Security (RLS)
-- College of Mechanical & Electrical Engineering Student Platform
--
-- Features included:
--   - Profiles with Scoped Multi-Admin (`admin_scope` + `admin_permissions`)
--   - Dynamic App Configuration (`years`, `specialties`, `post_tags`, `allow_students_add_lectures`)
--   - Community Posts, Comments, and Likes
--   - Donations & Book Exchange
--   - Lectures & References Archive (`lectures`)
--   - Moderation Reports & Broadcast Notifications (`notifications` + `notification_reads`)
--   - Strict Row Level Security (RLS) with anti-privilege-escalation protections
--   - Google OAuth onboarding (`profile_completed`) + column-protected email/phone privacy
--
-- Safe to run once or re-run in the Supabase SQL Editor.
-- =========================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- =========================================================================
-- Enums (idempotent creation)
-- =========================================================================
do $$ begin
  create type public.user_role as enum ('student', 'admin', 'super_admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.verification_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.donation_category as enum ('book', 'notes', 'electronics');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.donation_type as enum ('free', 'exchange', 'nominal');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.donation_status as enum ('available', 'completed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lecture_file_type as enum ('lecture', 'notes', 'past_exams');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_target_type as enum ('post', 'comment', 'donation');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_status as enum ('open', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.notification_type as enum ('comment', 'broadcast', 'verification', 'system');
exception when duplicate_object then null; end $$;

-- =========================================================================
-- Timestamp Helper Trigger
-- =========================================================================
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =========================================================================
-- 1. App Dynamic Configuration (Years, Specialties, Post Tags, Toggles)
-- =========================================================================
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.app_config (key, value) values
  ('years', '["السنة الأولى","السنة الثانية","السنة الثالثة","السنة الرابعة","السنة الخامسة","خريج"]'::jsonb),
  ('specialties', '["تحكم وأتمتة","حواسيب","اتصالات","طاقة كهربائية","ميكانيك"]'::jsonb),
  ('post_tags', '["إعلانات","أسئلة دراسية","مفقودات وموجودات","مشاريع","منوعات"]'::jsonb),
  ('allow_students_add_lectures', 'true'::jsonb)
on conflict (key) do nothing;

drop trigger if exists trg_app_config_updated_at on public.app_config;
create trigger trg_app_config_updated_at
  before update on public.app_config
  for each row execute function public.handle_updated_at();

-- =========================================================================
-- 2. User Profiles (with Scoped Multi-Admin support)
-- =========================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  year text not null,
  specialty text not null,
  telegram text,
  phone text,
  role public.user_role not null default 'student',
  admin_permissions jsonb not null default '{"cards": false, "content": false, "lectures": false, "full": false}'::jsonb,
  admin_scope jsonb, -- Example: {"allYears": false, "years": ["السنة الثالثة"], "allSpecialties": false, "specialties": ["طاقة كهربائية","تحكم وأتمتة"]}
  verification_status public.verification_status not null default 'pending',
  profile_completed boolean not null default false, -- false for fresh Google OAuth accounts until onboarding is finished
  rejection_reason text,
  id_card_object_key text, -- Path inside private Supabase Storage 'id-cards' bucket (<uid>/<file>.webp); wiped to NULL upon approval
  badge text,              -- e.g. 'ممثل دفعة', 'مشرف'
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe upgrade if table existed previously without new columns
alter table public.profiles
  add column if not exists admin_scope jsonb;
alter table public.profiles
  add column if not exists profile_completed boolean not null default false;

alter table public.profiles
  alter column admin_permissions
  set default '{"cards": false, "content": false, "lectures": false, "full": false}'::jsonb;

create index if not exists idx_profiles_role_status on public.profiles(role, verification_status);
create index if not exists idx_profiles_year_specialty on public.profiles(year, specialty);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- =========================================================================
-- Helper SQL Functions for Scoped Multi-Admin RLS
-- =========================================================================
create or replace function public.is_super_admin(uid uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = uid
      and role = 'super_admin'
      and not is_banned
  );
$$;

create or replace function public.is_admin(uid uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = uid
      and role in ('admin', 'super_admin')
      and not is_banned
  );
$$;

create or replace function public.is_verified_student(uid uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = uid
      and verification_status = 'approved'
      and not is_banned
  );
$$;

create or replace function public.has_admin_permission(uid uuid, perm text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and not p.is_banned
      and (
        p.role = 'super_admin'
        or (
          p.role = 'admin'
          and (
            coalesce((p.admin_permissions ->> 'full')::boolean, false) = true
            or coalesce((p.admin_permissions ->> perm)::boolean, false) = true
          )
        )
      )
  );
$$;

create or replace function public.is_within_admin_scope(uid uuid, target_year text, target_specialty text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and not p.is_banned
      and (
        p.role = 'super_admin'
        or (
          p.role = 'admin'
          and (
            p.admin_scope is null
            or (
              (
                coalesce((p.admin_scope ->> 'allYears')::boolean, false) = true
                or (
                  target_year is not null
                  and coalesce(p.admin_scope -> 'years', '[]'::jsonb) ? target_year
                )
              )
              and (
                coalesce((p.admin_scope ->> 'allSpecialties')::boolean, false) = true
                or (
                  target_specialty is not null
                  and coalesce(p.admin_scope -> 'specialties', '[]'::jsonb) ? target_specialty
                )
              )
            )
          )
        )
      )
  );
$$;

create or replace function public.can_review_card(uid uuid, target_year text, target_specialty text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.has_admin_permission(uid, 'cards')
    and public.is_within_admin_scope(uid, target_year, target_specialty);
$$;

create or replace function public.can_manage_content(uid uuid, target_year text, target_specialty text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.has_admin_permission(uid, 'content')
    and public.is_within_admin_scope(uid, target_year, target_specialty);
$$;

create or replace function public.can_manage_lectures(uid uuid, target_year text, target_specialty text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.has_admin_permission(uid, 'lectures')
    and public.is_within_admin_scope(uid, target_year, target_specialty);
$$;

create or replace function public.can_add_lecture(uid uuid, target_year text, target_specialty text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    public.can_manage_lectures(uid, target_year, target_specialty)
    or (
      public.is_verified_student(uid)
      and coalesce(
        (select (value)::boolean from public.app_config where key = 'allow_students_add_lectures'),
        true
      ) = true
    );
$$;

-- Guard against privilege escalation on public.profiles updates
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

-- Auto-create the student profile row when a new auth user is created.
-- Google OAuth users start with profile_completed = false (they only carry name/email),
-- so the app shows the "إكمال الملف الشخصي" screen right after the first sign-in.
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

-- Mark legacy profiles that already completed onboarding as completed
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

-- Batch academic year promotion RPC (super_admin only)
create or replace function public.promote_all_students_one_year()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  years_list text[];
  updated_count integer := 0;
  step_count integer := 0;
  i integer;
begin
  if not public.is_super_admin(auth.uid()) then
    raise exception 'Only super_admin can promote all students';
  end if;

  select array_agg(elem order by ord)
    into years_list
  from public.app_config c,
       jsonb_array_elements_text(c.value) with ordinality as t(elem, ord)
  where c.key = 'years';

  if years_list is null or array_length(years_list, 1) < 2 then
    return 0;
  end if;

  -- Iterate backwards so promoted students are not promoted twice
  for i in reverse (array_length(years_list, 1) - 1)..1 loop
    update public.profiles
      set year = years_list[i + 1]
    where verification_status = 'approved'
      and role <> 'super_admin'
      and year = years_list[i];
    get diagnostics step_count = row_count;
    updated_count := updated_count + step_count;
  end loop;

  return updated_count;
end;
$$;

-- Super admin-only account deletion RPC (removes auth.users row; cascades to profile & content)
-- Required so the admin panel can delete accounts without exposing service_role on the client.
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

-- Safe view for community cards (excludes private email, phone & id_card_object_key)
-- security_invoker = true makes the caller's RLS on public.profiles apply.
-- Because the profiles SELECT policy includes is_verified_student(auth.uid()),
-- verified users keep seeing every student's name, year and specialty through this view.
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

-- Contact details (email + phone) are column-protected on public.profiles.
-- Only the account owner or an authorized admin inside their admin scope can read them.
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

-- =========================================================================
-- 3. Community Posts
-- =========================================================================
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  tag text not null,
  content text not null check (char_length(trim(content)) >= 1),
  images text[] not null default '{}' check (array_length(images, 1) is null or array_length(images, 1) <= 3),
  is_pinned boolean not null default false,
  comments_locked boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_posts_tag_created on public.posts(tag, created_at desc);
create index if not exists idx_posts_author on public.posts(author_id);

-- =========================================================================
-- 4. Comments (supports up to 1 optional public image)
-- =========================================================================
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  image_url text check (image_url is null or image_url ~* '^https?://'),
  created_at timestamptz not null default now()
);

create index if not exists idx_comments_post on public.comments(post_id, created_at asc);

-- =========================================================================
-- 5. Post Likes ("أفادني / إعجاب")
-- =========================================================================
create table if not exists public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- =========================================================================
-- 6. Donations & Book Exchange
-- =========================================================================
create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) >= 2),
  description text not null,
  year text not null,
  specialty text not null,
  category public.donation_category not null,
  type public.donation_type not null,
  price_note text,
  image_url text check (image_url is null or image_url ~* '^https?://'),
  telegram text,
  status public.donation_status not null default 'available',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_donations_filter on public.donations(status, category, type, created_at desc);
create index if not exists idx_donations_scope on public.donations(year, specialty);

drop trigger if exists trg_donations_updated_at on public.donations;
create trigger trg_donations_updated_at
  before update on public.donations
  for each row execute function public.handle_updated_at();

-- =========================================================================
-- 7. Lectures & References Archive (أرشيف المحاضرات والمراجع)
-- =========================================================================
create table if not exists public.lectures (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  subject_name text not null check (char_length(trim(subject_name)) >= 2),
  year text not null,
  specialty text not null,
  file_type public.lecture_file_type not null default 'lecture',
  url text not null check (url ~* '^https?://[^[:space:]]+\.[^[:space:]]+'),
  description text not null default '',
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_lectures_scope on public.lectures(specialty, year, created_at desc);
create index if not exists idx_lectures_type on public.lectures(file_type);

-- =========================================================================
-- 8. Reports
-- =========================================================================
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type public.report_target_type not null,
  target_id uuid not null,
  parent_post_id uuid references public.posts(id) on delete cascade,
  preview_text text not null default '',
  reason text not null check (char_length(trim(reason)) >= 2),
  status public.report_status not null default 'open',
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table public.reports
  add column if not exists parent_post_id uuid references public.posts(id) on delete cascade;

alter table public.reports
  add column if not exists preview_text text not null default '';

create index if not exists idx_reports_status on public.reports(status, created_at desc);

-- =========================================================================
-- 9. Notifications & Per-User Read Receipts (Broadcasts + Direct)
-- =========================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade, -- NULL = broadcast
  target_year text,      -- NULL or 'الكل' = all years
  target_specialty text, -- NULL or 'الكل' = all specialties
  type public.notification_type not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, created_at desc);

create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

-- =========================================================================
-- Enable Row Level Security (RLS) on ALL tables
-- =========================================================================
alter table public.app_config enable row level security;
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.donations enable row level security;
alter table public.lectures enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;

-- Helper drop block so policies can be re-applied cleanly
-- =========================================================================
-- APP CONFIG Policies
-- =========================================================================
drop policy if exists "Anyone can read app config" on public.app_config;
create policy "Anyone can read app config"
  on public.app_config for select
  using (true);

drop policy if exists "Admins manage app config" on public.app_config;
drop policy if exists "Super admins manage app config" on public.app_config;
create policy "Super admins manage app config"
  on public.app_config for all
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));

-- =========================================================================
-- PROFILES Policies
-- =========================================================================
drop policy if exists "Users view own profile or admins view all" on public.profiles;
drop policy if exists "Users read profiles scoped" on public.profiles;
create policy "Users read profiles scoped"
  on public.profiles for select
  using (
    auth.uid() = id
    or public.is_super_admin(auth.uid())
    or public.can_review_card(auth.uid(), year, specialty)
    or public.can_manage_content(auth.uid(), year, specialty)
    or public.is_verified_student(auth.uid())
  );

drop policy if exists "Users insert own profile on signup" on public.profiles;
create policy "Users insert own profile on signup"
  on public.profiles for insert
  with check (
    auth.uid() = id
    and role = 'student'
    and verification_status = 'pending'
    and is_banned = false
    and badge is null
    and admin_scope is null
    and admin_permissions = '{"cards": false, "content": false, "lectures": false, "full": false}'::jsonb
  );

drop policy if exists "Users update own safe fields" on public.profiles;
drop policy if exists "Users or scoped admins update profiles" on public.profiles;
create policy "Users or scoped admins update profiles"
  on public.profiles for update
  using (
    auth.uid() = id
    or public.is_super_admin(auth.uid())
    or public.can_review_card(auth.uid(), year, specialty)
    or public.can_manage_content(auth.uid(), year, specialty)
  )
  with check (
    auth.uid() = id
    or public.is_super_admin(auth.uid())
    or public.can_review_card(auth.uid(), year, specialty)
    or public.can_manage_content(auth.uid(), year, specialty)
  );

drop policy if exists "Only super admin deletes profiles" on public.profiles;
create policy "Only super admin deletes profiles"
  on public.profiles for delete
  using (public.is_super_admin(auth.uid()));

-- =========================================================================
-- POSTS Policies
-- =========================================================================
drop policy if exists "Verified students and admins read posts" on public.posts;
create policy "Verified students and admins read posts"
  on public.posts for select
  using (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()));

drop policy if exists "Verified students create posts" on public.posts;
create policy "Verified students create posts"
  on public.posts for insert
  with check (
    auth.uid() = author_id
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

drop policy if exists "Authors or admins update posts" on public.posts;
drop policy if exists "Authors or scoped admins update posts" on public.posts;
create policy "Authors or scoped admins update posts"
  on public.posts for update
  using (
    auth.uid() = author_id
    or public.is_super_admin(auth.uid())
    or exists (
      select 1 from public.profiles author
      where author.id = posts.author_id
        and public.can_manage_content(auth.uid(), author.year, author.specialty)
    )
  )
  with check (
    auth.uid() = author_id
    or public.is_super_admin(auth.uid())
    or exists (
      select 1 from public.profiles author
      where author.id = posts.author_id
        and public.can_manage_content(auth.uid(), author.year, author.specialty)
    )
  );

drop policy if exists "Authors or admins delete posts" on public.posts;
drop policy if exists "Authors or scoped admins delete posts" on public.posts;
create policy "Authors or scoped admins delete posts"
  on public.posts for delete
  using (
    auth.uid() = author_id
    or public.is_super_admin(auth.uid())
    or exists (
      select 1 from public.profiles author
      where author.id = posts.author_id
        and public.can_manage_content(auth.uid(), author.year, author.specialty)
    )
  );

-- =========================================================================
-- COMMENTS Policies
-- =========================================================================
drop policy if exists "Verified students read comments" on public.comments;
create policy "Verified students read comments"
  on public.comments for select
  using (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()));

drop policy if exists "Verified students comment on unlocked posts" on public.comments;
create policy "Verified students comment on unlocked posts"
  on public.comments for insert
  with check (
    auth.uid() = author_id
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
    and exists (
      select 1 from public.posts p
      where p.id = post_id and not p.comments_locked
    )
  );

drop policy if exists "Authors or admins delete comments" on public.comments;
drop policy if exists "Authors or scoped admins delete comments" on public.comments;
create policy "Authors or scoped admins delete comments"
  on public.comments for delete
  using (
    auth.uid() = author_id
    or public.is_super_admin(auth.uid())
    or exists (
      select 1 from public.posts p
      join public.profiles author on author.id = p.author_id
      where p.id = comments.post_id
        and public.can_manage_content(auth.uid(), author.year, author.specialty)
    )
  );

-- =========================================================================
-- LIKES Policies
-- =========================================================================
drop policy if exists "Verified students read likes" on public.likes;
create policy "Verified students read likes"
  on public.likes for select
  using (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()));

drop policy if exists "Users toggle own like" on public.likes;
create policy "Users toggle own like"
  on public.likes for insert
  with check (
    auth.uid() = user_id
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

drop policy if exists "Users remove own like" on public.likes;
create policy "Users remove own like"
  on public.likes for delete
  using (auth.uid() = user_id);

-- =========================================================================
-- DONATIONS Policies
-- =========================================================================
drop policy if exists "Verified students read donations" on public.donations;
create policy "Verified students read donations"
  on public.donations for select
  using (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()));

drop policy if exists "Verified students create donations" on public.donations;
create policy "Verified students create donations"
  on public.donations for insert
  with check (
    auth.uid() = owner_id
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

drop policy if exists "Owners or admins update donations" on public.donations;
drop policy if exists "Owners or scoped admins update donations" on public.donations;
create policy "Owners or scoped admins update donations"
  on public.donations for update
  using (
    auth.uid() = owner_id
    or public.can_manage_content(auth.uid(), year, specialty)
  )
  with check (
    auth.uid() = owner_id
    or public.can_manage_content(auth.uid(), year, specialty)
  );

drop policy if exists "Owners or admins delete donations" on public.donations;
drop policy if exists "Owners or scoped admins delete donations" on public.donations;
create policy "Owners or scoped admins delete donations"
  on public.donations for delete
  using (
    auth.uid() = owner_id
    or public.can_manage_content(auth.uid(), year, specialty)
  );

-- =========================================================================
-- LECTURES Policies (Smart Auto-Filter Archive + Scoped Multi-Admin)
-- =========================================================================
drop policy if exists "Verified students and admins read lectures" on public.lectures;
create policy "Verified students and admins read lectures"
  on public.lectures for select
  using (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()));

drop policy if exists "Authorized users add lectures" on public.lectures;
create policy "Authorized users add lectures"
  on public.lectures for insert
  with check (
    auth.uid() = owner_id
    and public.can_add_lecture(auth.uid(), year, specialty)
  );

drop policy if exists "Owners or scoped lecture admins update lectures" on public.lectures;
create policy "Owners or scoped lecture admins update lectures"
  on public.lectures for update
  using (
    auth.uid() = owner_id
    or public.can_manage_lectures(auth.uid(), year, specialty)
  )
  with check (
    auth.uid() = owner_id
    or public.can_manage_lectures(auth.uid(), year, specialty)
  );

drop policy if exists "Owners or scoped lecture admins delete lectures" on public.lectures;
create policy "Owners or scoped lecture admins delete lectures"
  on public.lectures for delete
  using (
    auth.uid() = owner_id
    or public.can_manage_lectures(auth.uid(), year, specialty)
  );

-- =========================================================================
-- REPORTS Policies
-- =========================================================================
drop policy if exists "Verified students create reports" on public.reports;
create policy "Verified students create reports"
  on public.reports for insert
  with check (
    auth.uid() = reporter_id
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

drop policy if exists "Admins read and manage reports" on public.reports;
drop policy if exists "Content admins manage reports" on public.reports;
create policy "Content admins manage reports"
  on public.reports for select
  using (public.has_admin_permission(auth.uid(), 'content'));

drop policy if exists "Content admins update reports" on public.reports;
create policy "Content admins update reports"
  on public.reports for update
  using (public.has_admin_permission(auth.uid(), 'content'))
  with check (public.has_admin_permission(auth.uid(), 'content'));

drop policy if exists "Content admins delete reports" on public.reports;
create policy "Content admins delete reports"
  on public.reports for delete
  using (public.has_admin_permission(auth.uid(), 'content'));

-- =========================================================================
-- NOTIFICATIONS & READ RECEIPTS Policies
-- =========================================================================
drop policy if exists "Users read their notifications and broadcasts" on public.notifications;
create policy "Users read their notifications and broadcasts"
  on public.notifications for select
  using (
    user_id = auth.uid()
    or (
      user_id is null
      and exists (
        select 1 from public.profiles pr
        where pr.id = auth.uid()
          and (target_year is null or target_year = 'الكل' or pr.year = target_year)
          and (target_specialty is null or target_specialty = 'الكل' or pr.specialty = target_specialty)
      )
    )
    or public.is_super_admin(auth.uid())
    or public.is_admin(auth.uid())
  );

drop policy if exists "Admins create notifications" on public.notifications;
drop policy if exists "Admins or comment flow create notifications" on public.notifications;
create policy "Admins create notifications"
  on public.notifications for insert
  with check (
    public.is_super_admin(auth.uid())
    or (
      type = 'verification'
      and public.has_admin_permission(auth.uid(), 'cards')
    )
    or (
      type = 'broadcast'
      and public.has_admin_permission(auth.uid(), 'content')
    )
    or (
      type = 'comment'
      and user_id is not null
      and public.is_verified_student(auth.uid())
    )
  );

drop policy if exists "Users mark own notifications read" on public.notifications;
drop policy if exists "Super admins delete notifications" on public.notifications;
create policy "Super admins delete notifications"
  on public.notifications for delete
  using (public.is_super_admin(auth.uid()));

drop policy if exists "Users read own read receipts" on public.notification_reads;
create policy "Users read own read receipts"
  on public.notification_reads for select
  using (user_id = auth.uid());

drop policy if exists "Users mark notifications read" on public.notification_reads;
create policy "Users mark notifications read"
  on public.notification_reads for insert
  with check (user_id = auth.uid());

-- =========================================================================
-- Grants for authenticated users on safe view
-- =========================================================================
grant select on public.public_profiles to authenticated;

-- =========================================================================
-- 10. Supabase Storage Buckets & Strict RLS Policies
--   - `id-cards` (Private): confidential university ID verification images.
--     Only the uploader and authorized/scoped cards admins can read or delete.
--     Deleted automatically upon account approval.
--   - `media` (Public): donations, books, and community feed/comment images.
--     Public read; verified students upload only to their own folder;
--     only owners and scoped content admins can delete.
--   - Note: Lectures archive remains strictly link-based (Google Drive /
--     Telegram URLs only — no direct PDF uploads to Supabase Storage).
-- =========================================================================

-- Create / update storage buckets (idempotent)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'id-cards',
    'id-cards',
    false,
    1572864, -- 1.5 MB limit (client compresses to ~150KB WebP)
    array['image/webp', 'image/jpeg', 'image/png']
  ),
  (
    'media',
    'media',
    true,
    1572864, -- 1.5 MB limit (client compresses to ~150KB WebP)
    array['image/webp', 'image/jpeg', 'image/png']
  )
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Helper: safely extract uploader UUID from first path segment (<user_id>/<filename>)
create or replace function public.extract_storage_owner_uuid(object_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(object_name))[1])::uuid
    else null
  end;
$$;

create or replace function public.can_access_id_card_object(actor_id uuid, object_name text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    actor_id is not null
    and (
      public.extract_storage_owner_uuid(object_name) = actor_id
      or public.is_super_admin(actor_id)
      or exists (
        select 1 from public.profiles owner
        where owner.id = public.extract_storage_owner_uuid(object_name)
          and public.can_review_card(actor_id, owner.year, owner.specialty)
      )
    );
$$;

create or replace function public.can_delete_media_object(actor_id uuid, object_name text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    actor_id is not null
    and (
      public.extract_storage_owner_uuid(object_name) = actor_id
      or public.is_super_admin(actor_id)
      or exists (
        select 1 from public.profiles owner
        where owner.id = public.extract_storage_owner_uuid(object_name)
          and public.can_manage_content(actor_id, owner.year, owner.specialty)
      )
    );
$$;

-- Policies for PRIVATE bucket: `id-cards`
drop policy if exists "Users upload own ID card" on storage.objects;
create policy "Users upload own ID card"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'id-cards'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owners or scoped admins read ID cards" on storage.objects;
create policy "Owners or scoped admins read ID cards"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'id-cards'
    and public.can_access_id_card_object(auth.uid(), name)
  );

drop policy if exists "Users update own ID card" on storage.objects;
create policy "Users update own ID card"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'id-cards'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'id-cards'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ID cards can ONLY be deleted by admins (super_admin, or a cards admin inside the
-- owner's scope) — e.g. on approval or account deletion. Uploaders cannot delete them;
-- re-uploads overwrite the same `<uid>/id-card` object via upsert instead.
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

-- Policies for PUBLIC bucket: `media`
drop policy if exists "Public read media images" on storage.objects;
create policy "Public read media images"
  on storage.objects for select
  using (bucket_id = 'media');

drop policy if exists "Verified users upload own media" on storage.objects;
create policy "Verified users upload own media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (public.is_verified_student(auth.uid()) or public.is_admin(auth.uid()))
  );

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

drop policy if exists "Owners or scoped admins delete media" on storage.objects;
create policy "Owners or scoped admins delete media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'media'
    and public.can_delete_media_object(auth.uid(), name)
  );

-- =========================================================================
-- Privileges & Function EXECUTE hardening
-- RLS still enforces row-level access; grants only let API roles reach objects.
-- =========================================================================
grant usage on schema public to anon, authenticated;

-- Anonymous visitors may only read public app settings (login/signup screen).
revoke all on all tables in schema public from anon;
grant select on public.app_config to anon;

-- Signed-in users: RLS policies decide which rows each role may touch.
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

-- profiles: DML stays governed by RLS, but `email` and `phone` are NOT directly
-- selectable. Contact details are exposed only through public.get_profile_contacts().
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

-- Security-definer helpers and privileged RPCs are for signed-in callers only.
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
