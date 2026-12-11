-- Short-lived account presence for the administrator account directory.
-- Stores only the authenticated account ID, last heartbeat timestamp and client type.
-- Online means a heartbeat was received within the last 120 seconds.
create table if not exists public.churchflow_account_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  client_type text not null check (client_type in ('web','desktop')),
  updated_at timestamptz not null default now()
);
alter table public.churchflow_account_presence enable row level security;
revoke all on public.churchflow_account_presence from anon, authenticated;
grant all on public.churchflow_account_presence to service_role;
comment on table public.churchflow_account_presence is
  'Minimal short-lived account presence. Updated by authenticated web/desktop heartbeats; readable only by trusted service-role admin functions.';
