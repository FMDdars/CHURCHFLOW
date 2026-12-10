-- Fine-grained read permissions for ChurchFlow administrators.
alter table public.churchflow_admin_roles
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists updated_by uuid references auth.users(id);

alter table public.churchflow_admin_roles
  drop constraint if exists churchflow_admin_roles_permissions_object;
alter table public.churchflow_admin_roles
  add constraint churchflow_admin_roles_permissions_object
  check (jsonb_typeof(permissions) = 'object');

comment on column public.churchflow_admin_roles.permissions is
  'Optional per-admin read permission overrides. manageAdminRoles and account enforcement actions are never grantable through this JSON.';
comment on column public.churchflow_admin_roles.updated_by is
  'User ID of the PRO_CONTROLLER who last changed this administrator access record.';
