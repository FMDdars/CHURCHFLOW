-- Secure Scripture media generation quotas and private generated-media storage.
alter table public.pro_ai_usage drop constraint if exists pro_ai_usage_request_kind_check;
alter table public.pro_ai_usage add constraint pro_ai_usage_request_kind_check
  check (request_kind in ('text', 'transcription', 'media_image', 'media_video'));

create or replace function public.consume_pro_ai_request(
  p_user_id uuid,
  p_device_id uuid,
  p_request_kind text
)
returns table(allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_count integer;
  v_window_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_user_id is null or p_device_id is null then return query select false, 0; return; end if;
  if p_request_kind = 'text' then v_limit := 50;
  elsif p_request_kind = 'transcription' then v_limit := 360;
  elsif p_request_kind = 'media_image' then v_limit := 8;
  elsif p_request_kind = 'media_video' then v_limit := 2;
  else return query select false, 0; return; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_device_id::text || ':' || p_request_kind, 0));
  select count(*)::integer into v_count
  from public.pro_ai_usage
  where user_id = p_user_id and device_id = p_device_id
    and request_kind = p_request_kind and created_at >= v_window_start;
  if v_count >= v_limit then return query select false, 0; return; end if;
  insert into public.pro_ai_usage(user_id, device_id, request_kind) values (p_user_id, p_device_id, p_request_kind);
  return query select true, greatest(0, v_limit - v_count - 1);
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('churchflow-generated-media', 'churchflow-generated-media', false, 104857600, array['image/png','video/mp4'])
on conflict (id) do update set public = false, file_size_limit = 104857600, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.pro_scripture_media_jobs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  operation_name text not null,
  storage_bucket text not null,
  storage_prefix text not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  object_path text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists pro_scripture_media_jobs_owner_idx
  on public.pro_scripture_media_jobs(user_id, device_id, created_at desc);
alter table public.pro_scripture_media_jobs enable row level security;
revoke all on public.pro_scripture_media_jobs from anon, authenticated;
grant select, insert, update on public.pro_scripture_media_jobs to service_role;
