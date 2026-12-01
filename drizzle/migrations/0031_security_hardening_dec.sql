CREATE OR REPLACE FUNCTION public.organizations_guard_admin_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_superadmin() AND (
     NEW.status IS DISTINCT FROM OLD.status OR NEW.plan IS DISTINCT FROM OLD.plan OR
     NEW.is_demo IS DISTINCT FROM OLD.is_demo OR NEW.demo_expires_at IS DISTINCT FROM OLD.demo_expires_at) THEN
    RAISE EXCEPTION 'Only a superadmin can change organization status or plan' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS organizations_guard_admin_fields ON public.organizations;
CREATE TRIGGER organizations_guard_admin_fields BEFORE UPDATE ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.organizations_guard_admin_fields();

CREATE OR REPLACE FUNCTION app_private.is_org_member(_org_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members m
    JOIN public.organizations o ON o.id = m.organization_id
    WHERE m.user_id = auth.uid() AND m.organization_id = _org_id
      AND m.status = 'active' AND o.status = 'active'
  )
$function$;

CREATE OR REPLACE FUNCTION app_private.get_invitation_preview(_token uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _inv record;
BEGIN
  SELECT i.email, i.role, i.status, i.expires_at, o.name AS org_name
  INTO _inv
  FROM public.organization_invitations i
  JOIN public.organizations o ON o.id = i.organization_id
  WHERE i.token = _token;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF _inv.status <> 'pending' OR _inv.expires_at <= now() THEN
    RETURN jsonb_build_object('status', CASE WHEN _inv.status = 'pending' THEN 'expired' ELSE _inv.status::text END);
  END IF;
  RETURN jsonb_build_object('email', _inv.email, 'role', _inv.role, 'status', _inv.status,
    'expires_at', _inv.expires_at, 'organization_name', _inv.org_name);
END;
$function$;

CREATE OR REPLACE FUNCTION public.register_device_token(_token text, _platform text, _organization_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF _token IS NULL OR length(_token) < 10 THEN RAISE EXCEPTION 'invalid token'; END IF;
  IF NOT EXISTS (SELECT 1 FROM organization_members WHERE user_id = _uid AND organization_id = _organization_id AND status = 'active') THEN
    RAISE EXCEPTION 'not a member of organization';
  END IF;
  -- Solo el dueño actual puede refrescar su token; al cerrar sesión el token se elimina y queda libre.
  INSERT INTO device_tokens (user_id, organization_id, token, platform, last_seen_at, updated_at)
  VALUES (_uid, _organization_id, _token, _platform, now(), now())
  ON CONFLICT (token) DO UPDATE
    SET organization_id = EXCLUDED.organization_id, platform = EXCLUDED.platform,
        last_seen_at = now(), updated_at = now()
    WHERE device_tokens.user_id = _uid;
END;
$function$;

DROP POLICY IF EXISTS ek_select ON public.emergency_keys;
CREATE POLICY ek_select ON public.emergency_keys FOR SELECT TO authenticated
USING (public.is_superadmin() OR (organization_id IN (SELECT public.get_my_organization_ids())
  AND (active OR public.has_org_role(organization_id, 'admin'::org_role))));

CREATE OR REPLACE FUNCTION public.emergency_keys_validate_color()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.color IS NOT NULL AND NEW.color !~ '^#[0-9a-fA-F]{3,8}$' THEN
    RAISE EXCEPTION 'invalid color' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS emergency_keys_validate_color ON public.emergency_keys;
CREATE TRIGGER emergency_keys_validate_color BEFORE INSERT OR UPDATE OF color ON public.emergency_keys
FOR EACH ROW EXECUTE FUNCTION public.emergency_keys_validate_color();