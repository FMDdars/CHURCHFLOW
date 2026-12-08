-- ChurchFlow Pro team accounts and shared organisation entitlements.
-- All membership and invitation writes are performed by the trusted team-accounts Edge Function.
create extension if not exists pgcrypto;

create table if not exists public.church_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  owner_user_id uuid not null unique references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.church_team_memberships (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.church_teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'operator')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  joined_at timestamptz not null default now(),
  unique (team_id, user_id)
);

create unique index if not exists church_team_one_active_membership_per_user
  on public.church_team_memberships(user_id) where status = 'active';

create table if not exists public.church_team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.church_teams(id) on delete cascade,
  email_normalized text not null check (email_normalized = lower(btrim(email_normalized))),
  role text not null check (role in ('admin', 'operator')),
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists church_team_memberships_user_idx
  on public.church_team_memberships(user_id, status);
create index if not exists church_team_invitations_team_idx
  on public.church_team_invitations(team_id, created_at desc);

alter table public.pro_device_activations
  add column if not exists team_id uuid references public.church_teams(id) on delete set null;

create index if not exists pro_device_activations_team_active_idx
  on public.pro_device_activations(team_id, status) where team_id is not null;

alter table public.church_teams enable row level security;
alter table public.church_team_memberships enable row level security;
alter table public.church_team_invitations enable row level security;

grant select on public.church_teams to authenticated;
grant select on public.church_team_memberships to authenticated;
grant select on public.church_team_invitations to authenticated;

drop policy if exists "Team members can view their team" on public.church_teams;
create policy "Team members can view their team"
  on public.church_teams for select to authenticated
  using (exists (
    select 1 from public.church_team_memberships m
    where m.team_id = church_teams.id and m.user_id = auth.uid() and m.status = 'active'
  ));

drop policy if exists "Members can view their own membership and teammates" on public.church_team_memberships;
create policy "Members can view their own membership and teammates"
  on public.church_team_memberships for select to authenticated
  using (exists (
    select 1 from public.church_team_memberships mine
    where mine.team_id = church_team_memberships.team_id
      and mine.user_id = auth.uid() and mine.status = 'active'
  ));

drop policy if exists "Team administrators can view invitations" on public.church_team_invitations;
create policy "Team administrators can view invitations"
  on public.church_team_invitations for select to authenticated
  using (exists (
    select 1 from public.church_team_memberships m
    where m.team_id = church_team_invitations.team_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner', 'admin')
  ));

-- No client insert/update/delete policies: privileged mutations go through the
-- Edge Function, which verifies the caller's session and role on every request.
revoke all on public.church_teams, public.church_team_memberships, public.church_team_invitations from anon;
