-- Datos de prueba locales.
CREATE OR REPLACE FUNCTION public.t_assert(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FALLO: %', label; END IF;
  RAISE NOTICE 'OK: %', label;
END; $$;
CREATE OR REPLACE FUNCTION public.t_expect_error(stmt text, pattern text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE _msg text; _state text;
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS _msg = MESSAGE_TEXT, _state = RETURNED_SQLSTATE;
    IF (_state || ' ' || _msg) ~* pattern THEN RAISE NOTICE 'OK: % [% %]', label, _state, _msg; RETURN; END IF;
    RAISE EXCEPTION 'FALLO: % — error inesperado [% %]', label, _state, _msg;
  END;
  RAISE EXCEPTION 'FALLO: % — no hubo error', label;
END; $$;
GRANT EXECUTE ON FUNCTION public.t_assert(boolean, text), public.t_expect_error(text, text, text) TO PUBLIC;

CREATE OR REPLACE FUNCTION public.t_login(_uid text, _email text) RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', json_build_object('sub', _uid, 'email', _email, 'role', 'authenticated')::text, false) $$;
GRANT EXECUTE ON FUNCTION public.t_login(text, text) TO PUBLIC;

INSERT INTO public.organizations (id, name) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Bomberos Uno'),
  ('a0000000-0000-4000-8000-000000000002', 'Bomberos Dos');

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000a0', 'super@x.cl'),
  ('00000000-0000-4000-8000-000000000001', 'u1@x.cl'),
  ('00000000-0000-4000-8000-000000000002', 'u2@x.cl'),
  ('00000000-0000-4000-8000-000000000003', 'u3@x.cl'),
  ('00000000-0000-4000-8000-000000000004', 'u4@x.cl'),
  ('00000000-0000-4000-8000-000000000005', 'u5@x.cl'),
  ('00000000-0000-4000-8000-000000000006', 'u6@x.cl'),
  ('00000000-0000-4000-8000-000000000007', 'u7@x.cl'),
  ('00000000-0000-4000-8000-000000000008', 'u8@x.cl'),
  ('00000000-0000-4000-8000-000000000009', 'u9@x.cl'),
  ('00000000-0000-4000-8000-000000000010', 'u10@x.cl'),
  ('00000000-0000-4000-8000-000000000011', 'u11@x.cl'),
  ('00000000-0000-4000-8000-000000000012', 'u12@x.cl');
INSERT INTO public.superadmins (user_id) VALUES ('00000000-0000-4000-8000-0000000000a0');

-- Membresías previas
INSERT INTO public.organization_members (organization_id, user_id, role, status) VALUES
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'operador', 'suspended'),
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'oficial',  'active'),
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'visor',    'invited'),
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', 'operador', 'active');

-- Invitaciones (token = 1000...NN)
INSERT INTO public.organization_invitations (organization_id, email, role, token, status, expires_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', ' U1@X.cl ', 'operador',  '10000000-0000-4000-8000-000000000001', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u2@x.cl',   'admin',     '10000000-0000-4000-8000-000000000002', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u3@x.cl',   'visor',     '10000000-0000-4000-8000-000000000003', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u4@x.cl',   'oficial',   '10000000-0000-4000-8000-000000000004', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u5@x.cl',   'visor',     '10000000-0000-4000-8000-000000000005', 'pending', now() - interval '1 minute'),
  ('a0000000-0000-4000-8000-000000000001', 'otro@x.cl', 'visor',     '10000000-0000-4000-8000-000000000006', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u6@x.cl',   'visor',     '10000000-0000-4000-8000-000000000016', 'cancelled', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u7@x.cl',   'voluntario','10000000-0000-4000-8000-000000000007', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u8@x.cl',   'voluntario','10000000-0000-4000-8000-000000000008', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u9@x.cl',   'operador',  '10000000-0000-4000-8000-000000000009', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000002', 'u5@x.cl',   'voluntario','10000000-0000-4000-8000-000000000025', 'pending', now() + interval '1 day'),
  ('a0000000-0000-4000-8000-000000000001', 'u11@x.cl',  'voluntario','10000000-0000-4000-8000-000000000011', 'pending', now() + interval '1 day');

-- Fichas de voluntario
INSERT INTO public.volunteers (organization_id, name, email, user_id) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Siete', ' U7@x.cl', NULL),           -- única coincidencia → se vincula
  ('a0000000-0000-4000-8000-000000000001', 'Ocho A', 'u8@x.cl', NULL),            -- dos coincidencias → no se vincula
  ('a0000000-0000-4000-8000-000000000001', 'Ocho B', 'u8@x.cl', NULL),
  ('a0000000-0000-4000-8000-000000000001', 'Ajena', 'u11@x.cl', '00000000-0000-4000-8000-000000000012'), -- ligada a otra cuenta
  ('a0000000-0000-4000-8000-000000000001', 'Cinco previa', 'u5@x.cl', '00000000-0000-4000-8000-000000000005'), -- u5 ya ligado
  ('a0000000-0000-4000-8000-000000000002', 'Cinco org2', 'u5@x.cl', NULL);
