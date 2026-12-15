-- Per-account/device daily budgets for ChurchFlow Pro AI provider usage.
create table if not exists public.pro_ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  request_kind text not null check (request_kind in ('text', 'transcription')),
  created_at timestamptz not null default now()
);

create index if not exists pro_ai_usage_daily_lookup_idx
  on public.pro_ai_usage(user_id, device_id, request_kind, created_at desc);

alter table public.pro_ai_usage enable row level security;
revoke all on public.pro_ai_usage from anon, authenticated;
grant select, insert, delete on public.pro_ai_usage to service_role;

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
  if p_user_id is null or p_device_id is null then
    return query select false, 0;
    return;
  end if;

  if p_request_kind = 'text' then
    v_limit := 50;
  elsif p_request_kind = 'transcription' then
    v_limit := 360;
  else
    return query select false, 0;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_device_id::text || ':' || p_request_kind, 0));

  select count(*)::integer into v_count
  from public.pro_ai_usage
  where user_id = p_user_id
    and device_id = p_device_id
    and request_kind = p_request_kind
    and created_at >= v_window_start;

  if v_count >= v_limit then
    return query select false, 0;
    return;
  end if;

  insert into public.pro_ai_usage(user_id, device_id, request_kind)
  values (p_user_id, p_device_id, p_request_kind);

  return query select true, greatest(0, v_limit - v_count - 1);
end;
$$;

revoke all on function public.consume_pro_ai_request(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consume_pro_ai_request(uuid, uuid, text) to service_role;
