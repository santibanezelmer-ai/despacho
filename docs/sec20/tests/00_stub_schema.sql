-- Esquema mínimo que reproduce, para pruebas LOCALES, los objetos de producción
-- que toca SEC-20 (tipos, tablas, restricciones, RLS de organization_requests,
-- trigger de identidad de voluntarios y la función accept_invitation vigente).
-- Nunca se ejecuta contra Lovable Cloud.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE SCHEMA app_private;
GRANT USAGE ON SCHEMA auth, app_private, public TO anon, authenticated, service_role;

CREATE TABLE auth.users (id uuid PRIMARY KEY, email text NOT NULL);

CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
$$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(auth.jwt() ->> 'sub', '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO anon, authenticated, service_role;

CREATE TYPE public.org_role AS ENUM ('admin','operador','oficial','visor','voluntario');
CREATE TYPE public.org_member_status AS ENUM ('active','invited','suspended');
CREATE TYPE public.invitation_status AS ENUM ('pending','accepted','expired','cancelled');
CREATE TYPE public.request_status AS ENUM ('pending','approved','rejected');
CREATE TYPE public.volunteer_status AS ENUM ('activo','inactivo','licencia');

CREATE TABLE public.organizations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
CREATE TABLE public.superadmins (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL);

CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.org_role NOT NULL DEFAULT 'visor',
  status public.org_member_status NOT NULL DEFAULT 'active',
  invited_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE public.organization_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.org_role NOT NULL DEFAULT 'visor',
  invited_by uuid REFERENCES auth.users(id),
  token uuid NOT NULL DEFAULT gen_random_uuid(),
  status public.invitation_status NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz
);

CREATE TABLE public.organization_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  organization_name text NOT NULL,
  applicant_name text NOT NULL,
  applicant_email text NOT NULL,
  phone text, commune text, region text, message text,
  status public.request_status NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.volunteers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  name text NOT NULL,
  email text,
  status public.volunteer_status NOT NULL DEFAULT 'activo',
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX volunteers_user_id_key ON public.volunteers(user_id) WHERE user_id IS NOT NULL;

CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.superadmins WHERE user_id = auth.uid()) $$;
CREATE FUNCTION public.has_org_role(_org_id uuid, _role public.org_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = auth.uid() AND organization_id = _org_id AND role = _role AND status = 'active') $$;
GRANT EXECUTE ON FUNCTION public.is_superadmin(), public.has_org_role(uuid, public.org_role) TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_requests, public.organization_members,
  public.organization_invitations, public.volunteers TO authenticated, service_role;

-- RLS de organization_requests tal como está en producción (pg_policy, 18-dic-2026).
ALTER TABLE public.organization_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY req_select ON public.organization_requests FOR SELECT TO authenticated USING (is_superadmin() OR user_id = auth.uid());
CREATE POLICY req_insert ON public.organization_requests FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY req_update ON public.organization_requests FOR UPDATE TO authenticated USING (is_superadmin()) WITH CHECK (is_superadmin());
CREATE POLICY req_delete_own ON public.organization_requests FOR DELETE TO authenticated USING (user_id = auth.uid() AND status = 'pending');

-- Trigger de identidad de voluntarios (drizzle/migrations/0032).
CREATE FUNCTION public.volunteers_guard_identity() RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS NOT NULL THEN RAISE EXCEPTION 'vinculo directo' USING ERRCODE = '42501'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'vinculo directo' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_volunteers_guard_identity BEFORE INSERT OR UPDATE ON public.volunteers
FOR EACH ROW EXECUTE FUNCTION public.volunteers_guard_identity();

