alter table public.church_remote_sessions alter column team_id drop not null;

alter table public.church_remote_sessions
  add column if not exists host_state jsonb not null default '{}'::jsonb;

alter table public.church_remote_commands
  drop constraint if exists church_remote_commands_command_check;

alter table public.church_remote_commands
  add constraint church_remote_commands_command_check
  check (command in (
    'previous','next','go-live','blackout','clear','select','service-add','service-reorder','settings',
    'select-slide','go-live-slide','open-display','choose-background','start-ndi','stop-ndi',
    'import-powerpoint','online-search','online-select','online-add','song-save'
  ));
