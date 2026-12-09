-- Enforce Pro device limits atomically under concurrent activations.
-- The Edge Function verifies the caller and active entitlement before invoking this
-- service-role-only function. Advisory locks serialize activations for the user/team.
create or replace function public.activate_pro_device(
  p_user_id uuid,
  p_device_id uuid,
  p_device_name text,
  p_team_id uuid,
  p_max_devices integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $activation$
declare
  existing public.pro_device_activations%rowtype;
  active_count integer;
  safe_limit integer := greatest(1, least(50, coalesce(p_max_devices, 2)));
  activation_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_user_id is null or p_device_id is null then
    raise exception 'user and device identifiers are required' using errcode = '22023';
  end if;

  -- Always acquire locks in this order to avoid deadlocks. The user lock also
  -- serializes moving an existing device between personal and team licences.
  perform pg_advisory_xact_lock(hashtextextended('user:' || p_user_id::text, 0));
  if p_team_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('team:' || p_team_id::text, 0));
  end if;

  select * into existing
    from public.pro_device_activations
    where user_id = p_user_id and device_id = p_device_id
    for update;

  if found and existing.status = 'active' and existing.team_id is not distinct from p_team_id then
    update public.pro_device_activations
      set device_name = left(coalesce(nullif(btrim(p_device_name), ''), 'ChurchFlow device'), 80),
          last_seen_at = now()
      where id = existing.id;
    return jsonb_build_object('ok', true, 'device_id', p_device_id, 'team_id', p_team_id, 'max_devices', safe_limit);
  end if;

  select count(*)::integer into active_count
    from public.pro_device_activations
    where status = 'active'
      and (
        (p_team_id is not null and team_id = p_team_id)
        or (p_team_id is null and user_id = p_user_id and team_id is null)
      );

  if active_count >= safe_limit then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_LIMIT');
  end if;

  if existing.id is null then
    insert into public.pro_device_activations(
      user_id, device_id, device_name, status, team_id, activated_at, last_seen_at, deactivated_at
    ) values (
      p_user_id, p_device_id,
      left(coalesce(nullif(btrim(p_device_name), ''), 'ChurchFlow device'), 80),
      'active', p_team_id, now(), now(), null
    ) returning id into activation_id;
  else
    update public.pro_device_activations
      set device_name = left(coalesce(nullif(btrim(p_device_name), ''), 'ChurchFlow device'), 80),
          status = 'active', team_id = p_team_id,
          activated_at = now(), last_seen_at = now(), deactivated_at = null
      where id = existing.id
      returning id into activation_id;
  end if;

  return jsonb_build_object('ok', true, 'device_id', p_device_id, 'team_id', p_team_id, 'max_devices', safe_limit);
end;
$activation$;

revoke all on function public.activate_pro_device(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.activate_pro_device(uuid, uuid, text, uuid, integer) to service_role;
