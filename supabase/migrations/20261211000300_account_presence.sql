-- Authenticated ChurchFlow account presence. No browser/client can read this table directly.
create table if not exists public.churchflow_account_presence (
 user_id uuid not null references auth.users(id) on delete cascade,
 client_id uuid not null,
 client_type text not null check (client_type in ('desktop','web')),
 activity_state text not null check (activity_state in ('in-use','idle','offline')),
 last_seen_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 primary key (user_id,client_id)
);
create index if not exists churchflow_account_presence_last_seen_idx on public.churchflow_account_presence(last_seen_at desc);
alter table public.churchflow_account_presence enable row level security;
revoke all on public.churchflow_account_presence from anon, authenticated;
