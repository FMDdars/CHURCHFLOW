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
create unique index if not exists church_team_one_pending_invitation_per_email
  on public.church_team_invitations(team_id, email_normalized)
  where accepted_at is null and revoked_at is null;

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

-- SECURITY DEFINER membership predicates avoid recursive RLS policies while
-- exposing only rows belonging to the authenticated user's own team.
create or replace function public.is_church_team_member(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $predicate$
  select exists (
    select 1 from public.church_team_memberships m
    where m.team_id = p_team_id and m.user_id = auth.uid() and m.status = 'active'
  );
$predicate$;

create or replace function public.is_church_team_admin(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $predicate$
  select exists (
    select 1 from public.church_team_memberships m
    where m.team_id = p_team_id and m.user_id = auth.uid()
      and m.status = 'active' and m.role in ('owner', 'admin')
  );
$predicate$;

revoke all on function public.is_church_team_member(uuid) from public, anon;
revoke all on function public.is_church_team_admin(uuid) from public, anon;
grant execute on function public.is_church_team_member(uuid) to authenticated;
grant execute on function public.is_church_team_admin(uuid) to authenticated;

drop policy if exists "Team members can view their team" on public.church_teams;
create policy "Team members can view their team"
  on public.church_teams for select to authenticated
  using (public.is_church_team_member(id));

drop policy if exists "Members can view their own membership and teammates" on public.church_team_memberships;
create policy "Members can view their own membership and teammates"
  on public.church_team_memberships for select to authenticated
  using (public.is_church_team_member(team_id));

drop policy if exists "Team administrators can view invitations" on public.church_team_invitations;
create policy "Team administrators can view invitations"
  on public.church_team_invitations for select to authenticated
  using (public.is_church_team_admin(team_id));

-- Atomically consume a one-time invitation and create its membership.
create or replace function public.accept_church_team_invitation(
  p_token_hash text,
  p_user_id uuid,
  p_email_normalized text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $invite_fn$
declare
  invite public.church_team_invitations%rowtype;
  existing_membership public.church_team_memberships%rowtype;
  team_name text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_user_id is null or p_email_normalized is null then
    raise exception 'invalid invitation request' using errcode = '22023';
  end if;

  select * into invite
    from public.church_team_invitations
    where token_hash = p_token_hash
    for update;

  if not found or invite.accepted_at is not null or invite.revoked_at is not null
     or invite.expires_at <= now() or invite.email_normalized <> lower(btrim(p_email_normalized)) then
    return jsonb_build_object('ok', false, 'message', 'This invitation is invalid or has expired.');
  end if;

  if exists (
    select 1 from public.church_team_memberships
    where user_id = p_user_id and status = 'active'
  ) then
    return jsonb_build_object('ok', false, 'message', 'This account already belongs to a ChurchFlow team.');
  end if;

  select * into existing_membership
    from public.church_team_memberships
    where team_id = invite.team_id and user_id = p_user_id
    for update;

  if found then
    update public.church_team_memberships
      set role = invite.role, status = 'active', joined_at = now()
      where id = existing_membership.id;
  else
    insert into public.church_team_memberships(team_id, user_id, role, status)
      values (invite.team_id, p_user_id, invite.role, 'active');
  end if;

  update public.church_team_invitations
    set accepted_at = now()
    where id = invite.id;

  select name into team_name from public.church_teams where id = invite.team_id;
  return jsonb_build_object('ok', true, 'teamId', invite.team_id, 'teamName', team_name, 'role', invite.role);
end;
$invite_fn$;

revoke all on function public.accept_church_team_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_church_team_invitation(text, uuid, text) to service_role;

-- No client insert/update/delete policies: privileged mutations go through the
-- Edge Function, which verifies the caller's session and role on every request.
revoke all on public.church_teams, public.church_team_memberships, public.church_team_invitations from anon;
