-- Keep SECURITY DEFINER membership helpers outside the exposed public API schema.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_church_team_admin(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.church_team_memberships m
    WHERE m.team_id = p_team_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND m.role IN ('owner', 'admin')
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_church_team_member(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.church_team_memberships m
    WHERE m.team_id = p_team_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
  );
$function$;

REVOKE ALL ON FUNCTION private.is_church_team_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_church_team_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_church_team_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_church_team_member(uuid) TO authenticated, service_role;

ALTER POLICY "Team administrators can view invitations"
  ON public.church_team_invitations
  USING ((SELECT private.is_church_team_admin(team_id)));

ALTER POLICY "Team members can view shared media metadata"
  ON public.church_team_media
  USING ((SELECT private.is_church_team_member(team_id)));

ALTER POLICY "Members can view their own membership and teammates"
  ON public.church_team_memberships
  USING ((SELECT private.is_church_team_member(team_id)));

ALTER POLICY "Team members can view their team"
  ON public.church_teams
  USING ((SELECT private.is_church_team_member(id)));

REVOKE ALL ON FUNCTION public.is_church_team_admin(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_church_team_member(uuid) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION public.is_church_team_admin(uuid);
DROP FUNCTION public.is_church_team_member(uuid);
