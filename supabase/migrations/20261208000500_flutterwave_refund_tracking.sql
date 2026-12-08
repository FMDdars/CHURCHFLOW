-- Track verified Flutterwave refunds against their original ChurchFlow Pro orders.
alter table public.pro_orders
  add column if not exists provider_transaction_id text,
  add column if not exists refunded_minor bigint not null default 0
    check (refunded_minor >= 0);

create unique index if not exists pro_orders_provider_transaction_idx
  on public.pro_orders(provider, provider_transaction_id)
  where provider_transaction_id is not null;

create table if not exists public.pro_refunds (
  provider_refund_id text primary key,
  order_id uuid not null references public.pro_orders(id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  status text not null check (status in ('processing', 'initiated', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pro_refunds_order_status_idx
  on public.pro_refunds(order_id, status);

alter table public.pro_refunds enable row level security;
-- No customer write/read policy: refund records are managed only by trusted Edge Functions.
