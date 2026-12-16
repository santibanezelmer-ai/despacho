CREATE OR REPLACE FUNCTION public.volunteers_guard_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
BEGIN
  -- Only direct API sessions are restricted. Trusted server routines
  -- (invitation acceptance, activation, signup) run under their owner role.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS NOT NULL THEN
      RAISE EXCEPTION 'La cuenta de un voluntario solo se vincula mediante invitación o activación'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    IF NEW.user_id IS NOT NULL THEN
      RAISE EXCEPTION 'La cuenta de un voluntario solo se vincula mediante invitación o activación'
        USING ERRCODE = '42501';
    END IF;
    IF NOT (public.is_superadmin() OR public.has_org_role(OLD.organization_id, 'admin'::public.org_role)) THEN
      RAISE EXCEPTION 'Solo un administrador puede desvincular la cuenta de un voluntario'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status = 'activo'::public.volunteer_status
     AND OLD.user_id IS NOT NULL
     AND OLD.user_id = auth.uid()
     AND NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'No puede activar su propia ficha de voluntario; debe hacerlo otro responsable'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_volunteers_guard_identity ON public.volunteers;
CREATE TRIGGER trg_volunteers_guard_identity
BEFORE INSERT OR UPDATE ON public.volunteers
FOR EACH ROW EXECUTE FUNCTION public.volunteers_guard_identity();