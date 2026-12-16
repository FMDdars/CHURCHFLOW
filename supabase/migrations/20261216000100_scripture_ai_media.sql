-- Private storage and per-device quotas for AI-generated Scripture backgrounds.
create table if not exists public.scripture_media_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  media_kind text not null check (media_kind in ('image', 'video')),
  status text not null default 'starting' check (status in ('starting', 'processing', 'completed', 'failed')),
  provider_interaction_id text,
  storage_path text,
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists scripture_media_jobs_daily_idx
  on public.scripture_media_jobs(user_id, device_id, media_kind, created_at desc);
alter table public.scripture_media_jobs enable row level security;
revoke all on public.scripture_media_jobs from anon, authenticated;
grant select, insert, update, delete on public.scripture_media_jobs to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('churchflow-scripture-media', 'churchflow-scripture-media', false, 157286400, array['image/png', 'video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.consume_scripture_media_request(
  p_user_id uuid,
  p_device_id uuid,
  p_media_kind text
)
returns table(allowed boolean, remaining integer, job_id uuid, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_count integer;
  v_job uuid;
  v_window_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_user_id is null or p_device_id is null or p_media_kind not in ('image', 'video') then
    return query select false, 0, null::uuid, 'invalid_request'::text;
    return;
  end if;
  v_limit := case when p_media_kind = 'image' then 8 else 3 end;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_device_id::text || ':scripture:' || p_media_kind, 0));
  if p_media_kind = 'video' and exists (
    select 1 from public.scripture_media_jobs
    where user_id = p_user_id and device_id = p_device_id and media_kind = 'video'
      and status in ('starting', 'processing') and created_at > now() - interval '20 minutes'
  ) then
    return query select false, 0, null::uuid, 'video_in_progress'::text;
    return;
  end if;
  select count(*)::integer into v_count from public.scripture_media_jobs
  where user_id = p_user_id and device_id = p_device_id and media_kind = p_media_kind and created_at >= v_window_start;
  if v_count >= v_limit then
    return query select false, 0, null::uuid, 'daily_limit'::text;
    return;
  end if;
  insert into public.scripture_media_jobs(user_id, device_id, media_kind)
  values (p_user_id, p_device_id, p_media_kind) returning id into v_job;
  return query select true, greatest(0, v_limit - v_count - 1), v_job, ''::text;
end;
$$;
revoke all on function public.consume_scripture_media_request(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consume_scripture_media_request(uuid, uuid, text) to service_role;
