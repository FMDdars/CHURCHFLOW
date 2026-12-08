-- Encrypted, account-scoped ChurchFlow Pro cloud backup storage.
-- The server stores ciphertext only; encryption/decryption stays on the user's device.
create table if not exists public.pro_cloud_backups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  format_version integer not null check (format_version = 1),
  ciphertext text not null,
  ciphertext_bytes integer not null check (ciphertext_bytes > 0 and ciphertext_bytes <= 8388608),
  updated_by_device uuid not null,
  updated_at timestamptz not null default now(),
  constraint pro_cloud_backups_ciphertext_size
    check (octet_length(ciphertext) <= 11184817)
);

alter table public.pro_cloud_backups enable row level security;
-- No browser/client policies: access is only through the authenticated Edge Function.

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
     or p_ciphertext_bytes < 1 or p_ciphertext_bytes > 8388608
     or octet_length(p_ciphertext) > 11184812 then
    raise exception 'invalid backup payload' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select revision into current_revision
    from public.pro_cloud_backups
    where user_id = p_user_id
    for update;

  if not found then
    if p_expected_revision <> 0 then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', 0);
    end if;
    insert into public.pro_cloud_backups
      (user_id, revision, format_version, ciphertext, ciphertext_bytes, updated_by_device)
    values
      (p_user_id, 1, p_format_version, p_ciphertext, p_ciphertext_bytes, p_device_id)
    returning revision, updated_at into next_revision, saved_at;
  else
    if current_revision <> p_expected_revision then
      return jsonb_build_object('ok', false, 'conflict', true, 'revision', current_revision);
    end if;
    update public.pro_cloud_backups
      set revision = current_revision + 1,
          format_version = p_format_version,
          ciphertext = p_ciphertext,
          ciphertext_bytes = p_ciphertext_bytes,
          updated_by_device = p_device_id,
          updated_at = now()
      where user_id = p_user_id
      returning revision, updated_at into next_revision, saved_at;
  end if;

  return jsonb_build_object('ok', true, 'revision', next_revision, 'updatedAt', saved_at);
end;
$$;

revoke all on function public.save_pro_cloud_backup(uuid, bigint, integer, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.save_pro_cloud_backup(uuid, bigint, integer, text, integer, uuid) to service_role;
