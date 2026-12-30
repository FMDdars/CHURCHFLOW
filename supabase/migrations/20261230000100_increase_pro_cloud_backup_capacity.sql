-- ChurchFlow Cloud: private object storage for encrypted Pro backups.
-- Backup payloads are encrypted on the desktop; the cloud stores opaque ciphertext only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('churchflow-cloud-backups', 'churchflow-cloud-backups', false, 67108864, array['application/octet-stream'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.pro_cloud_backups
  drop constraint if exists pro_cloud_backups_ciphertext_size;
alter table public.pro_cloud_backups
  drop constraint if exists pro_cloud_backups_ciphertext_bytes_check;
alter table public.pro_cloud_backups
  add constraint pro_cloud_backups_ciphertext_bytes_check
  check (ciphertext_bytes > 0 and ciphertext_bytes <= 67108864);
alter table public.pro_cloud_backups
  add constraint pro_cloud_backups_ciphertext_size
  check (ciphertext is null or octet_length(ciphertext) <= 89478485);
alter table public.pro_cloud_backups
  add column if not exists object_path text;
alter table public.pro_cloud_backups
  alter column ciphertext drop not null;
create unique index if not exists pro_cloud_backups_object_path_unique
  on public.pro_cloud_backups(object_path) where object_path is not null;

alter table public.pro_cloud_backups
  add constraint pro_cloud_backups_storage_reference_check
  check (
    (object_path is not null and ciphertext is null)
    or (object_path is null and ciphertext is not null)
  );

-- Storage access is scoped to the authenticated account's UUID folder.
-- The bucket is private; no public download path is granted.
drop policy if exists "ChurchFlow users upload their own encrypted backups" on storage.objects;
create policy "ChurchFlow users upload their own encrypted backups"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'churchflow-cloud-backups'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
drop policy if exists "ChurchFlow users read their own encrypted backups" on storage.objects;
create policy "ChurchFlow users read their own encrypted backups"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'churchflow-cloud-backups'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
drop policy if exists "ChurchFlow users delete their own encrypted backups" on storage.objects;
create policy "ChurchFlow users delete their own encrypted backups"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'churchflow-cloud-backups'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "ChurchFlow users update their own encrypted backups" on storage.objects;
create policy "ChurchFlow users update their own encrypted backups"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'churchflow-cloud-backups'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'churchflow-cloud-backups'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

-- Preserve the legacy database-payload save path for old desktop clients.
create or replace function public.save_pro_cloud_backup(
  p_user_id uuid,
  p_expected_revision bigint,
  p_format_version integer,
  p_ciphertext text,
  p_ciphertext_bytes integer,
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_revision bigint;
  next_revision bigint;
  saved_at timestamptz;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_user_id is null or p_device_id is null or p_expected_revision < 0
     or p_format_version <> 1 or p_ciphertext is null
     or p_ciphertext_bytes < 1 or p_ciphertext_bytes > 67108864
     or octet_length(p_ciphertext) > 89478485 then
    raise exception 'invalid backup payload' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select revision into current_revision from public.pro_cloud_backups
    where user_id = p_user_id for update;

  if not found then
    if p_expected_revision <> 0 then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', 0);
    end if;
    insert into public.pro_cloud_backups
      (user_id, revision, format_version, ciphertext, ciphertext_bytes, updated_by_device, object_path)
    values (p_user_id, 1, p_format_version, p_ciphertext, p_ciphertext_bytes, p_device_id, null)
    returning revision, updated_at into next_revision, saved_at;
  else
    if current_revision <> p_expected_revision then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
    end if;
    update public.pro_cloud_backups
      set revision = current_revision + 1, format_version = p_format_version,
          ciphertext = p_ciphertext, ciphertext_bytes = p_ciphertext_bytes,
          updated_by_device = p_device_id, object_path = null, updated_at = now()
      where user_id = p_user_id
      returning revision, updated_at into next_revision, saved_at;
  end if;
  return jsonb_build_object('ok', true, 'revision', next_revision, 'updatedAt', saved_at);
end;
$$;

-- Atomic revision-checked pointer swap after Storage confirms the uploaded object exists.
create or replace function public.save_pro_cloud_backup_object(
  p_user_id uuid,
  p_expected_revision bigint,
  p_format_version integer,
  p_object_path text,
  p_ciphertext_bytes integer,
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_revision bigint;
  next_revision bigint;
  saved_at timestamptz;
  previous_path text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_user_id is null or p_device_id is null or p_expected_revision < 0
     or p_format_version <> 1 or p_object_path is null
     or p_object_path !~ ('^' || p_user_id::text || '/[a-f0-9-]{36}\.cfb$')
     or p_ciphertext_bytes < 46 or p_ciphertext_bytes > 67108864 then
    raise exception 'invalid backup object reference' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select revision, object_path into current_revision, previous_path
    from public.pro_cloud_backups where user_id = p_user_id for update;

  if not found then
    if p_expected_revision <> 0 then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', 0);
    end if;
    insert into public.pro_cloud_backups
      (user_id, revision, format_version, ciphertext, ciphertext_bytes, updated_by_device, object_path)
    values (p_user_id, 1, p_format_version, null, p_ciphertext_bytes, p_device_id, p_object_path)
    returning revision, updated_at into next_revision, saved_at;
  else
    if current_revision <> p_expected_revision then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
    end if;
    update public.pro_cloud_backups
      set revision = current_revision + 1, format_version = p_format_version,
          ciphertext = null, ciphertext_bytes = p_ciphertext_bytes,
          updated_by_device = p_device_id, object_path = p_object_path, updated_at = now()
      where user_id = p_user_id
      returning revision, updated_at into next_revision, saved_at;
  end if;
  return jsonb_build_object('ok', true, 'revision', next_revision, 'updatedAt', saved_at,
    'previousObjectPath', previous_path);
end;
$$;

revoke all on function public.save_pro_cloud_backup(uuid, bigint, integer, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.save_pro_cloud_backup(uuid, bigint, integer, text, integer, uuid) to service_role;
revoke all on function public.save_pro_cloud_backup_object(uuid, bigint, integer, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.save_pro_cloud_backup_object(uuid, bigint, integer, text, integer, uuid) to service_role;
