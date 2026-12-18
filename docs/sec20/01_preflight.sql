-- ============================================================================
-- SEC-20 — Validación previa (SOLO LECTURA). Ejecutar antes de 02_migration.sql.
-- Ninguna sentencia modifica datos. Resultado esperado indicado en cada bloque.
-- ============================================================================

-- A. Solicitudes pendientes duplicadas por usuario (bloquearían el índice único).
--    Esperado: 0 filas.
SELECT user_id, count(*) AS pendientes
FROM public.organization_requests
WHERE status = 'pending'::public.request_status
GROUP BY user_id
HAVING count(*) > 1;

-- B. Resumen de datos afectados. Informativo.
SELECT
  (SELECT count(*) FROM public.organization_requests)                                  AS solicitudes_total,
  (SELECT count(*) FROM public.organization_requests WHERE status = 'pending')         AS solicitudes_pendientes,
  (SELECT count(*) FROM public.organization_requests WHERE user_id IS NULL)            AS solicitudes_sin_usuario,
  (SELECT count(*) FROM public.organization_requests r JOIN auth.users u ON u.id = r.user_id
     WHERE lower(btrim(r.applicant_email)) <> lower(btrim(u.email)))                    AS solicitudes_correo_distinto,
  (SELECT count(*) FROM public.organization_members WHERE status = 'suspended')        AS miembros_suspendidos,
  (SELECT count(*) FROM public.organization_members WHERE status = 'invited')          AS miembros_en_espera,
  (SELECT count(*) FROM public.organization_invitations WHERE status = 'pending')      AS invitaciones_pendientes,
  (SELECT count(*) FROM public.organization_invitations
     WHERE status = 'pending' AND expires_at < now())                                  AS invitaciones_pendientes_vencidas;

-- C. Invitaciones pendientes cuyo destinatario ya tiene membresía suspendida en
--    esa organización (tras migrar, aceptarlas devolverá "suspendida").
--    Informativo; esperado hoy: 0.
SELECT i.id, i.organization_id, i.role
FROM public.organization_invitations i
JOIN auth.users u ON lower(btrim(u.email)) = lower(btrim(i.email))
JOIN public.organization_members m ON m.organization_id = i.organization_id AND m.user_id = u.id
WHERE i.status = 'pending' AND m.status = 'suspended';

-- D. Fichas de voluntario sin cuenta con el mismo correo en la misma
--    organización (tras migrar, no se vinculan automáticamente). Esperado: 0.
SELECT organization_id, lower(btrim(email)) AS correo, count(*)
FROM public.volunteers
WHERE user_id IS NULL AND coalesce(btrim(email), '') <> ''
GROUP BY 1, 2
HAVING count(*) > 1;

-- E. Objetos que la migración crea: deben NO existir todavía.
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'organization_invitations'
            AND column_name = 'accepted_by')                                            AS existe_accepted_by,
  EXISTS (SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = 'organization_requests_one_pending_per_user') AS existe_indice_pendiente,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_organization_requests_guard')   AS existe_trigger_guard;

-- F. Huella de la función vigente: debe coincidir con la copia de 03_rollback.sql
--    Esperado (18-dic-2026): 484ea98c2b0255066b625d3a2066fe8c. Si difiere, la
--    producción cambió: NO aplicar y regenerar 03_rollback.sql.
SELECT md5(pg_get_functiondef('app_private.accept_invitation(uuid)'::regprocedure)) AS md5_accept_invitation,
       (SELECT proacl FROM pg_proc WHERE oid = 'app_private.accept_invitation(uuid)'::regprocedure) AS acl_actual;

-- G. Políticas vigentes de las tablas afectadas (no cambian con la migración).
SELECT polrelid::regclass AS tabla, polname, polcmd,
       pg_get_expr(polqual, polrelid) AS using_expr,
       pg_get_expr(polwithcheck, polrelid) AS check_expr
FROM pg_policy
WHERE polrelid IN ('public.organization_requests'::regclass,
                   'public.organization_invitations'::regclass,
                   'public.organization_members'::regclass)
ORDER BY 1, 2;
