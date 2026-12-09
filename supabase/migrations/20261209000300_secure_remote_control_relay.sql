-- Secure cloud relay metadata. The relay itself is deployed separately as an Edge Function.
alter table public.church_remote_sessions
  add column if not exists pairing_expires_at timestamptz,
  add column if not exists host_last_seen_at timestamptz,
  add column if not exists revoked_by uuid references auth.users(id) on delete set null;

alter table public.church_remote_sessions
  drop constraint if exists church_remote_sessions_controller_role_check;
alter table public.church_remote_sessions
  add constraint church_remote_sessions_controller_role_check
  check (controller_role is null or controller_role in ('owner','admin','operator','pastor','viewer'));

alter table public.church_remote_session_controllers
  drop constraint if exists church_remote_session_controllers_role_check;
alter table public.church_remote_session_controllers
  add constraint church_remote_session_controllers_role_check
  check (role in ('owner','admin','operator','pastor','viewer'));

alter table public.church_remote_commands
  add column if not exists acknowledged_by uuid references auth.users(id) on delete set null,
  add column if not exists result jsonb;

create index if not exists church_remote_sessions_pairing_expiry_idx
  on public.church_remote_sessions(pairing_expires_at)
  where pairing_code_hash is not null and revoked_at is null;
create index if not exists church_remote_commands_expiry_idx
  on public.church_remote_commands(expires_at)
  where consumed_at is null;
