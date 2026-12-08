-- ChurchFlow Pro account, order and licence foundation.
-- All payment writes are performed by trusted Edge Functions using the service role.
create extension if not exists pgcrypto;

create table if not exists public.pro_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null check (plan_id in ('monthly', 'annual', 'lifetime')),
  currency text not null check (currency in ('NGN', 'USD')),
  amount_minor bigint not null check (amount_minor > 0),
  reference text not null unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  authorization_url text,
  provider_subscription_code text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pro_orders_user_created_idx
  on public.pro_orders(user_id, created_at desc);

create table if not exists public.pro_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan_id text not null check (plan_id in ('monthly', 'annual', 'lifetime')),
  status text not null default 'active' check (status in ('active', 'inactive', 'suspended')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  provider_subscription_code text,
  source_order_id uuid references public.pro_orders(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.pro_payment_events (
  event_key text primary key,
  event_type text not null,
  reference text,
  status text not null default 'processing' check (status in ('processing', 'processed', 'failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_message text
);

alter table public.pro_orders enable row level security;
alter table public.pro_entitlements enable row level security;
alter table public.pro_payment_events enable row level security;

-- The browser needs read-only access to the signed-in customer's own rows.
grant select on public.pro_orders to authenticated;
grant select on public.pro_entitlements to authenticated;

drop policy if exists "Customers can read their own Pro orders" on public.pro_orders;
create policy "Customers can read their own Pro orders"
  on public.pro_orders for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Customers can read their own Pro entitlement" on public.pro_entitlements;
create policy "Customers can read their own Pro entitlement"
  on public.pro_entitlements for select to authenticated
  using (auth.uid() = user_id);

-- No client write policies are intentionally created. Edge Functions use the
-- service role after verifying the customer session or Paystack webhook.
