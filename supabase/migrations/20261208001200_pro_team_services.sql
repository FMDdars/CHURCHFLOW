create table if not exists public.church_team_services (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null references public.church_teams(id) on delete cascade,
 created_by uuid not null references auth.users(id) on delete restrict,
 title text not null check(char_length(title) between 2 and 120),
 scheduled_for timestamptz,
 notes text not null default '' check(char_length(notes)<=2000),
 service_order jsonb not null default '[]'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 archived_at timestamptz,
 check(jsonb_typeof(service_order)='array')
);
create index if not exists church_team_services_team_schedule_idx
 on public.church_team_services(team_id,scheduled_for nulls last,updated_at desc)
 where archived_at is null;
alter table public.church_team_services enable row level security;
revoke all on public.church_team_services from anon,authenticated;
grant all on public.church_team_services to service_role;
