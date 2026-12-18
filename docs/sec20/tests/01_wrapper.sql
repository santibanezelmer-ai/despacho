-- Envoltorio público vigente (SECURITY INVOKER), igual que producción.
CREATE OR REPLACE FUNCTION public.accept_invitation(_token uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS
$$ SELECT app_private.accept_invitation(_token) $$;
REVOKE EXECUTE ON FUNCTION public.accept_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid) TO authenticated, service_role;
