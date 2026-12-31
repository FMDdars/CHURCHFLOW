-- Restrict the public-schema event-trigger function to database owners.
-- PostgreSQL invokes event-trigger functions through the registered event trigger;
-- ordinary API roles do not need EXECUTE permission on this function.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;
