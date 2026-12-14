-- Enable safe, auditable ChurchFlow account deletion.
-- Preserve administrative history while allowing the referenced Auth user to be removed.
alter table public.churchflow_account_controls
  alter column actor_user_id drop not null;
alter table public.churchflow_account_controls
  drop constraint if exists churchflow_account_controls_actor_user_id_fkey;
alter table public.churchflow_account_controls
  add constraint churchflow_account_controls_actor_user_id_fkey
  foreign key (actor_user_id) references auth.users(id) on delete set null;

alter table public.churchflow_admin_audit_log
  alter column actor_user_id drop not null;
alter table public.churchflow_admin_audit_log
  drop constraint if exists churchflow_admin_audit_log_actor_user_id_fkey;
alter table public.churchflow_admin_audit_log
  add constraint churchflow_admin_audit_log_actor_user_id_fkey
  foreign key (actor_user_id) references auth.users(id) on delete set null;
alter table public.churchflow_admin_audit_log
  drop constraint if exists churchflow_admin_audit_log_affected_user_id_fkey;
alter table public.churchflow_admin_audit_log
  add constraint churchflow_admin_audit_log_affected_user_id_fkey
  foreign key (affected_user_id) references auth.users(id) on delete set null;
alter table public.churchflow_admin_audit_log
  add column if not exists actor_email text,
  add column if not exists affected_email text;

-- Snapshot identities on historical audit rows before Auth-user references are nulled.
update public.churchflow_admin_audit_log log
set actor_email = users.email
from auth.users users
where log.actor_user_id = users.id and log.actor_email is null;
update public.churchflow_admin_audit_log log
set affected_email = users.email
from auth.users users
where log.affected_user_id = users.id and log.affected_email is null;

alter table public.church_team_invitations
  alter column invited_by drop not null;
alter table public.church_team_invitations
  drop constraint if exists church_team_invitations_invited_by_fkey;
alter table public.church_team_invitations
  add constraint church_team_invitations_invited_by_fkey
  foreign key (invited_by) references auth.users(id) on delete set null;

-- Team ownership is intentionally protected: transfer ownership before deleting its owner.
