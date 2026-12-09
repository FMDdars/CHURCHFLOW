alter table public.church_team_services
  add column if not exists schedule_timezone text not null default 'UTC';

alter table public.church_team_services
  drop constraint if exists church_team_services_schedule_timezone_check;

alter table public.church_team_services
  add constraint church_team_services_schedule_timezone_check
  check (char_length(schedule_timezone) between 1 and 80);
