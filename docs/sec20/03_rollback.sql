-- ============================================================================
-- SEC-20 — Reversión íntegra de 02_migration.sql (PREPARADA, NO EJECUTADA).
-- Transaccional. Restaura exactamente la definición de producción de
-- app_private.accept_invitation leída el 18-dic-2026 (pg_get_functiondef).
-- Pérdida de datos: solo la columna accepted_by (quién aceptó cada invitación
-- después de migrar); status y accepted_at se conservan.
-- ============================================================================

DROP TRIGGER IF EXISTS trg_organization_requests_guard ON public.organization_requests;
DROP FUNCTION IF EXISTS public.organization_requests_guard();

DROP INDEX IF EXISTS public.organization_requests_one_pending_per_user;
DROP INDEX IF EXISTS public.organization_requests_user_created_idx;

CREATE OR REPLACE FUNCTION app_private.accept_invitation(_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _inv record;
  _user_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para aceptar la invitación';
  END IF;

  SELECT * INTO _inv
  FROM public.organization_invitations
  WHERE token = _token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada';
  END IF;

  IF _inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Esta invitación ya fue %', _inv.status;
  END IF;

  IF _inv.expires_at < now() THEN
    UPDATE public.organization_invitations
    SET status = 'expired'
    WHERE id = _inv.id;
    RAISE EXCEPTION 'La invitación expiró';
  END IF;

  _user_email := lower(auth.jwt() ->> 'email');
  IF _user_email IS DISTINCT FROM lower(_inv.email) THEN
    RAISE EXCEPTION 'Esta invitación es para % y tu sesión es %', _inv.email, _user_email;
  END IF;

  INSERT INTO public.organization_members (user_id, organization_id, role, status, invited_by)
  VALUES (auth.uid(), _inv.organization_id, _inv.role, 'active', _inv.invited_by)
  ON CONFLICT DO NOTHING;

  IF _inv.role = 'voluntario'::public.org_role THEN
    UPDATE public.volunteers
    SET user_id = auth.uid()
    WHERE organization_id = _inv.organization_id
      AND lower(email) = lower(_inv.email)
      AND user_id IS NULL;
  END IF;

  UPDATE public.organization_invitations
  SET status = 'accepted', accepted_at = now()
  WHERE id = _inv.id;

  RETURN jsonb_build_object('organization_id', _inv.organization_id, 'role', _inv.role);
END;
$function$;

-- ACL previa exacta (proacl leído el 18-dic-2026):
--   {=X/postgres, postgres=X/postgres, authenticated=X/postgres, service_role=X/postgres}
-- La migración retiró EXECUTE a PUBLIC (endurecimiento). Para una reversión
-- fiel se restaura; omitir la línea siguiente si se quiere conservar el
-- endurecimiento (la función ya rechaza sesiones sin usuario).
GRANT EXECUTE ON FUNCTION app_private.accept_invitation(uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.accept_invitation(uuid) TO authenticated, service_role;

DROP INDEX IF EXISTS public.organization_invitations_accepted_by_idx;
ALTER TABLE public.organization_invitations DROP COLUMN IF EXISTS accepted_by;
