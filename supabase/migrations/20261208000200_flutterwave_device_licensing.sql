-- Add a provider discriminator and per-account device activations.
alter table public.pro_orders
  add column if not exists provider text not null default 'paystack'
  check (provider in ('paystack', 'flutterwave'));

create index if not exists pro_orders_provider_reference_idx
  on public.pro_orders(provider, reference);

create table if not exists public.pro_device_activations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  device_name text not null default 'ChurchFlow device',
  status text not null default 'active' check (status in ('active', 'inactive')),
  activated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  deactivated_at timestamptz,
  unique(user_id, device_id)
);

create index if not exists pro_device_activations_user_status_idx
  on public.pro_device_activations(user_id, status);

alter table public.pro_device_activations enable row level security;
grant select on public.pro_device_activations to authenticated;
drop policy if exists "Customers can read their own Pro device activations" on public.pro_device_activations;
create policy "Customers can read their own Pro device activations"
  on public.pro_device_activations for select to authenticated
  using (auth.uid() = user_id);

-- Device activation writes remain server-only through authenticated Edge Functions.
