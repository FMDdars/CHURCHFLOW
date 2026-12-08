create extension if not exists pgcrypto;
create table if not exists public.church_remote_sessions (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null references public.church_teams(id) on delete cascade,
 host_user_id uuid not null references auth.users(id) on delete cascade,
 host_device_id uuid not null,
 host_token_hash text not null unique,
 pairing_code_hash text unique,
 controller_user_id uuid references auth.users(id) on delete set null,
 controller_role text check(controller_role in ('owner','admin','operator')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 last_seen_at timestamptz,
 revoked_at timestamptz
);
create index if not exists church_remote_sessions_team_active_idx on public.church_remote_sessions(team_id,expires_at desc) where revoked_at is null;
create table if not exists public.church_remote_commands (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.church_remote_sessions(id) on delete cascade,
 issued_by uuid not null references auth.users(id) on delete cascade,
 command text not null check(command in ('previous','next','go-live','blackout','clear','select','service-add','service-reorder','settings')),
 payload jsonb not null default '{}'::jsonb,
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null default(now()+interval '30 seconds'),
 consumed_at timestamptz
);
create index if not exists church_remote_commands_pending_idx on public.church_remote_commands(session_id,issued_at) where consumed_at is null;
alter table public.church_remote_sessions enable row level security;
alter table public.church_remote_commands enable row level security;
revoke all on public.church_remote_sessions from anon,authenticated;
revoke all on public.church_remote_commands from anon,authenticated;
grant all on public.church_remote_sessions to service_role;
grant all on public.church_remote_commands to service_role;

create table if not exists public.church_remote_session_controllers (
 session_id uuid not null references public.church_remote_sessions(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check(role in ('owner','admin','operator','pastor')),
 joined_at timestamptz not null default now(),
 revoked_at timestamptz,
 primary key(session_id,user_id)
);
create index if not exists church_remote_session_controllers_user_idx
 on public.church_remote_session_controllers(user_id,session_id) where revoked_at is null;
alter table public.church_remote_session_controllers enable row level security;
revoke all on public.church_remote_session_controllers from anon,authenticated;
grant all on public.church_remote_session_controllers to service_role;
