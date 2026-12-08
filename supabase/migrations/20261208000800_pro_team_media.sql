-- Private Pro team media library. Files are only transferred using short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'churchflow-team-media',
  'churchflow-team-media',
  false,
  314572800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png','image/jpeg','image/webp','image/gif',
    'video/mp4','video/webm'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.church_team_media (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.church_teams(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  object_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 180),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 314572800),
  status text not null default 'uploading' check (status in ('uploading','ready')),
  created_at timestamptz not null default now(),
  unique (team_id, id)
);

create index if not exists church_team_media_team_created_idx
  on public.church_team_media(team_id, created_at desc);

alter table public.church_team_media enable row level security;
revoke all on public.church_team_media from public, anon, authenticated;
grant select on public.church_team_media to authenticated;
create policy "Team members can view shared media metadata"
  on public.church_team_media for select to authenticated
  using (public.is_church_team_member(team_id));
