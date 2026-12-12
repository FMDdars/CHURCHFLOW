-- PRO CONTROLLER account restrictions and immutable administrative audit trail.
create table if not exists public.churchflow_account_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('active','suspended','temporarily_banned','permanently_banned')),
  reason text not null,
  expires_at timestamptz,
  actor_user_id uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.churchflow_account_controls enable row level security;
revoke all on public.churchflow_account_controls from anon, authenticated;
grant all on public.churchflow_account_controls to service_role;

create table if not exists public.churchflow_admin_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id),
  affected_user_id uuid references auth.users(id),
  action text not null,
  reason text not null,
  duration_hours integer,
  previous_status text,
  new_status text,
  email_delivery_id text,
  created_at timestamptz not null default now()
);
alter table public.churchflow_admin_audit_log enable row level security;
revoke all on public.churchflow_admin_audit_log from anon, authenticated;
grant select, insert on public.churchflow_admin_audit_log to service_role;
grant usage, select on sequence public.churchflow_admin_audit_log_id_seq to service_role;

-- No update/delete policy or grants: audit entries are append-only for application roles.
comment on table public.churchflow_account_controls is 'Current account access restriction state, controlled only by the churchflow-admin service-role Edge Function.';
comment on table public.churchflow_admin_audit_log is 'Append-only audit log of administrative account actions and notice email delivery IDs.';

-- Preserve the append-only audit trail when an affected Auth account is permanently deleted.
alter table public.churchflow_admin_audit_log
  drop constraint if exists churchflow_admin_audit_log_affected_user_id_fkey;
alter table public.churchflow_admin_audit_log
  add constraint churchflow_admin_audit_log_affected_user_id_fkey
  foreign key (affected_user_id) references auth.users(id) on delete set null;
