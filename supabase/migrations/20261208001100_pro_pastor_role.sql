-- Add a pastor role for presentation control without team or settings administration.
alter table public.church_team_memberships
  drop constraint if exists church_team_memberships_role_check;
alter table public.church_team_memberships
  add constraint church_team_memberships_role_check
  check (role in ('owner','admin','operator','pastor'));

alter table public.church_team_invitations
  drop constraint if exists church_team_invitations_role_check;
alter table public.church_team_invitations
  add constraint church_team_invitations_role_check
  check (role in ('admin','operator','pastor'));
