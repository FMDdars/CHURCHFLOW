create table if not exists public.churchflow_support_tickets (
 id uuid primary key default gen_random_uuid(),
 reference text not null unique,
 type text not null check (type in ('suggestion','bug','support','other')),
 subject text not null check (char_length(subject) between 3 and 140),
 message text not null check (char_length(message) between 10 and 6000),
 name text,
 email text not null,
 status text not null default 'new' check (status in ('new','in_progress','resolved','closed')),
 priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
 admin_response text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists churchflow_support_tickets_created_idx on public.churchflow_support_tickets(created_at desc);
create index if not exists churchflow_support_tickets_status_idx on public.churchflow_support_tickets(status,priority);
alter table public.churchflow_support_tickets enable row level security;
revoke all on public.churchflow_support_tickets from anon, authenticated;
grant all on public.churchflow_support_tickets to service_role;
comment on table public.churchflow_support_tickets is 'Public ChurchFlow support submissions. Access is server-side only; visitors cannot read or enumerate submissions.';