-- ============================================================================
-- SEC-20 — Migración correctiva (PREPARADA, NO APLICADA)
--   SEC-20-F01: app_private.accept_invitation (membresías suspendidas,
--               concurrencia, idempotencia, rol efectivo)
--   SEC-20-F02: integridad de public.organization_requests
--
-- Aplicar solo con autorización expresa, después de 01_preflight.sql.
-- Todo el archivo es transaccional: si una sentencia falla, nada se aplica.
-- Reversión: 03_rollback.sql.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Salvaguarda: abortar si existen datos que romperían el índice único.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.organization_requests
    WHERE status = 'pending'::public.request_status AND user_id IS NOT NULL
    GROUP BY user_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'SEC-20: existen solicitudes pendientes duplicadas por usuario; depurar antes de migrar';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. SEC-20-F01 — quién aceptó cada invitación (base de la idempotencia).
--    Las invitaciones aceptadas antes de esta migración quedan con NULL y no
--    son idempotentes (se comportan como hasta hoy).
-- ---------------------------------------------------------------------------
ALTER TABLE public.organization_invitations
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS organization_invitations_accepted_by_idx
  ON public.organization_invitations (accepted_by)
  WHERE accepted_by IS NOT NULL;

COMMENT ON COLUMN public.organization_invitations.accepted_by IS
  'Usuario que aceptó la invitación (SEC-20). Solo lo escribe app_private.accept_invitation.';

-- ---------------------------------------------------------------------------
-- 2. SEC-20-F01 — aceptación de invitaciones.
--    Orden: sesión → bloqueo de la invitación → estado → vencimiento →
--    identidad → bloqueo (organización, usuario) → membresía → voluntario →
--    consumo de la invitación.
--    Cualquier RAISE revierte la transacción completa: una membresía
--    suspendida nunca consume la invitación ni se reactiva.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.accept_invitation(_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _inv public.organization_invitations%ROWTYPE;
  _user_email text;
  _member public.organization_members%ROWTYPE;
  _candidates integer := 0;
  _linked integer := 0;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para aceptar la invitación';
  END IF;

  -- Serializa aceptaciones concurrentes del mismo token.
  SELECT * INTO _inv
  FROM public.organization_invitations
  WHERE token = _token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada';
  END IF;

  _user_email := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));

  IF _inv.status = 'accepted'::public.invitation_status THEN
    -- Idempotencia: solo para quien la aceptó y solo si conserva acceso real.
    IF _inv.accepted_by IS NOT NULL AND _inv.accepted_by = _uid THEN
      SELECT * INTO _member
      FROM public.organization_members
      WHERE organization_id = _inv.organization_id AND user_id = _uid;

      IF FOUND AND _member.status = 'active'::public.org_member_status THEN
        RETURN jsonb_build_object(
          'organization_id', _inv.organization_id,
          'role', _member.role,
          'result', 'already_accepted',
          'volunteer_linked', EXISTS (
            SELECT 1 FROM public.volunteers
            WHERE user_id = _uid AND organization_id = _inv.organization_id)
        );
      END IF;

      IF FOUND AND _member.status = 'suspended'::public.org_member_status THEN
        RAISE EXCEPTION 'Tu membresía en esta organización está suspendida. Contacta a un administrador de tu organización.';
      END IF;
    END IF;
    RAISE EXCEPTION 'Esta invitación ya fue %', _inv.status;
  END IF;

  IF _inv.status <> 'pending'::public.invitation_status THEN
    RAISE EXCEPTION 'Esta invitación ya fue %', _inv.status;
  END IF;

  -- (La versión anterior hacía UPDATE status='expired' antes del RAISE; el
  --  RAISE revertía ese UPDATE, así que no tenía efecto y se elimina.)
  IF _inv.expires_at < now() THEN
    RAISE EXCEPTION 'La invitación expiró';
  END IF;

  IF _user_email = '' OR _user_email <> lower(btrim(_inv.email)) THEN
    RAISE EXCEPTION 'Esta invitación es para % y tu sesión es %', _inv.email, _user_email;
  END IF;

  -- Serializa aceptaciones del mismo usuario en la misma organización aunque
  -- provengan de invitaciones distintas (la fila de membresía puede no existir
  -- todavía, así que FOR UPDATE por sí solo no bastaría).
  PERFORM pg_advisory_xact_lock(
    hashtextextended('sec20:accept_invitation:' || _inv.organization_id::text || ':' || _uid::text, 0)
  );

  SELECT * INTO _member
  FROM public.organization_members
  WHERE organization_id = _inv.organization_id AND user_id = _uid
  FOR UPDATE;

  IF FOUND THEN
    IF _member.status = 'suspended'::public.org_member_status THEN
      -- No se reactiva y no se consume la invitación (el RAISE revierte todo).
      RAISE EXCEPTION 'Tu membresía en esta organización está suspendida. Contacta a un administrador de tu organización.';
    END IF;

    IF _member.status = 'invited'::public.org_member_status THEN
      -- Una membresía en espera se activa con el rol que fijó el administrador
      -- en esta invitación (dato del servidor, nunca del cliente).
      UPDATE public.organization_members
      SET status = 'active'::public.org_member_status,
          role = _inv.role,
          invited_by = coalesce(invited_by, _inv.invited_by)
      WHERE id = _member.id
      RETURNING * INTO _member;
    END IF;
    -- Membresía activa: se conserva su rol actual; la invitación no lo cambia.
  ELSE
    INSERT INTO public.organization_members (user_id, organization_id, role, status, invited_by)
    VALUES (_uid, _inv.organization_id, _inv.role, 'active'::public.org_member_status, _inv.invited_by)
    ON CONFLICT (organization_id, user_id) DO NOTHING
    RETURNING * INTO _member;

    IF NOT FOUND THEN
      -- Otra rutina de servidor creó la fila entre la lectura y el INSERT.
      SELECT * INTO _member
      FROM public.organization_members
      WHERE organization_id = _inv.organization_id AND user_id = _uid
      FOR UPDATE;

      IF _member.status <> 'active'::public.org_member_status THEN
        RAISE EXCEPTION 'Tu membresía en esta organización está suspendida. Contacta a un administrador de tu organización.';
      END IF;
    END IF;
  END IF;

  -- Vinculación de ficha: solo rol voluntario, solo fichas sin cuenta, solo si
  -- el correo identifica exactamente una ficha y la cuenta no tiene ya otra.
  -- En los demás casos no se vincula (antes la aceptación fallaba completa por
  -- el índice único volunteers_user_id_key).
  IF _inv.role = 'voluntario'::public.org_role
     AND NOT EXISTS (SELECT 1 FROM public.volunteers WHERE user_id = _uid) THEN
    SELECT count(*) INTO _candidates
    FROM public.volunteers
    WHERE organization_id = _inv.organization_id
      AND lower(btrim(email)) = lower(btrim(_inv.email))
      AND user_id IS NULL;

    IF _candidates = 1 THEN
      UPDATE public.volunteers
      SET user_id = _uid
      WHERE organization_id = _inv.organization_id
        AND lower(btrim(email)) = lower(btrim(_inv.email))
        AND user_id IS NULL;
      GET DIAGNOSTICS _linked = ROW_COUNT;
    END IF;
  END IF;

  UPDATE public.organization_invitations
  SET status = 'accepted'::public.invitation_status,
      accepted_at = now(),
      accepted_by = _uid
  WHERE id = _inv.id;

  RETURN jsonb_build_object(
    'organization_id', _inv.organization_id,
    'role', _member.role,
    'result', 'accepted',
    'volunteer_linked', _linked > 0
  );
END;
$$;

-- CREATE OR REPLACE conserva los permisos; se reafirman explícitamente.
REVOKE ALL ON FUNCTION app_private.accept_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.accept_invitation(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. SEC-20-F02 — una sola solicitud pendiente por usuario (también ante
--    inserciones concurrentes: la segunda recibe 23505).
--    Rechazadas y aprobadas no bloquean una nueva solicitud.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS organization_requests_one_pending_per_user
  ON public.organization_requests (user_id)
  WHERE status = 'pending'::public.request_status;

CREATE INDEX IF NOT EXISTS organization_requests_user_created_idx
  ON public.organization_requests (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. SEC-20-F02 — el servidor fija identidad, correo y estado.
--    SECURITY INVOKER a propósito: current_user es el rol de la sesión API
--    ('authenticated'/'anon'); las rutinas de servidor de confianza (service
--    role, funciones SECURITY DEFINER) no quedan restringidas.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.organization_requests_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  _uid uuid;
  _email text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  _uid := auth.uid();
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para enviar una solicitud' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    _email := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
    IF _email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
      RAISE EXCEPTION 'La sesión no tiene un correo válido' USING ERRCODE = '22023';
    END IF;

    NEW.user_id := _uid;                       -- nunca el valor enviado
    NEW.applicant_email := _email;             -- nunca el valor enviado
    NEW.status := 'pending'::public.request_status;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.created_at := now();

    NEW.organization_name := btrim(coalesce(NEW.organization_name, ''));
    NEW.applicant_name := btrim(coalesce(NEW.applicant_name, ''));
    IF NEW.applicant_name = '' THEN
      NEW.applicant_name := _email;
    END IF;
    NEW.phone := nullif(btrim(coalesce(NEW.phone, '')), '');
    NEW.commune := nullif(btrim(coalesce(NEW.commune, '')), '');
    NEW.region := nullif(btrim(coalesce(NEW.region, '')), '');
    NEW.message := nullif(btrim(coalesce(NEW.message, '')), '');

    IF char_length(NEW.organization_name) NOT BETWEEN 2 AND 200
       OR char_length(NEW.applicant_name) > 200
       OR char_length(coalesce(NEW.phone, '')) > 40
       OR char_length(coalesce(NEW.commune, '')) > 100
       OR char_length(coalesce(NEW.region, '')) > 100
       OR char_length(coalesce(NEW.message, '')) > 2000 THEN
      RAISE EXCEPTION 'Datos de la solicitud fuera de los límites permitidos' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE (la política req_update ya exige superadmin; se repite aquí para
  -- que la integridad no dependa solo de RLS).
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo un superadministrador puede modificar solicitudes' USING ERRCODE = '42501';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.applicant_email IS DISTINCT FROM OLD.applicant_email
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'La identidad del solicitante no se puede modificar' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.reviewed_by := _uid;                   -- revisor real, no el enviado
    NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_organization_requests_guard ON public.organization_requests;
CREATE TRIGGER trg_organization_requests_guard
  BEFORE INSERT OR UPDATE ON public.organization_requests
  FOR EACH ROW EXECUTE FUNCTION public.organization_requests_guard();

REVOKE ALL ON FUNCTION public.organization_requests_guard() FROM PUBLIC, anon, authenticated;
