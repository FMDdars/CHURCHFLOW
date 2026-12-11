-- Private storage for ChurchFlow's single support-mailbox OAuth connection.
-- All reads/writes are performed by Edge Functions using the service role.
create table if not exists public.gmail_oauth_connections (
  singleton boolean primary key default true check (singleton),
  connected_email text not null,
  refresh_token_ciphertext text not null,
  iv text not null,
  token_fingerprint text not null,
  granted_scope text not null default '',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gmail_oauth_connections enable row level security;
revoke all on public.gmail_oauth_connections from anon, authenticated;
grant all on public.gmail_oauth_connections to service_role;

create table if not exists public.gmail_oauth_states (
  id uuid primary key default gen_random_uuid(),
  nonce_hash text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists gmail_oauth_states_expiry_idx on public.gmail_oauth_states (expires_at);
alter table public.gmail_oauth_states enable row level security;
revoke all on public.gmail_oauth_states from anon, authenticated;
grant all on public.gmail_oauth_states to service_role;
