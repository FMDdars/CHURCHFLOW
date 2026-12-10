-- Private ChurchFlow platform administration roles.
-- The role table is never readable or writable from browser clients.
create table if not exists public.churchflow_admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('PRO_CONTROLLER', 'CONTROLLER', 'OPERATOR')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.churchflow_admin_roles enable row level security;
revoke all on public.churchflow_admin_roles from anon, authenticated;
grant all on public.churchflow_admin_roles to service_role;

comment on table public.churchflow_admin_roles is
  'Private ChurchFlow platform admin allowlist. Manage only through trusted service-role Edge Function or Supabase SQL Editor.';

-- IMPORTANT: Do not automatically promote the first registered user.
-- After this migration is applied, an authorised project owner must run this
-- once in Supabase SQL Editor, replacing the email with the trusted admin
-- account's verified email:
--
-- insert into public.churchflow_admin_roles (user_id, role)
-- select id, 'PRO_CONTROLLER'
-- from auth.users
-- where lower(email) = lower('OWNER_EMAIL_HERE')
--   and email_confirmed_at is not null
-- on conflict (user_id) do update
-- set role = excluded.role, updated_at = now();
