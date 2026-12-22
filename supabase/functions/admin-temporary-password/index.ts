import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const BodySchema = z.object({
  organization_id: z.string().uuid(),
  target_user_id: z.string().uuid(),
});

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

function randomIndex(max: number): number {
  const limit = 256 - (256 % max);
  const buf = new Uint8Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

function pick(chars: string): string {
  return chars[randomIndex(chars.length)];
}

function generateTemporaryPassword(): string {
  const chars = [
    pick(UPPER), pick(UPPER),
    pick(LOWER), pick(LOWER),
    pick(DIGITS), pick(DIGITS),
    pick(SYMBOLS),
    pick(ALL), pick(ALL), pick(ALL), pick(ALL), pick(ALL),
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'No autenticado' }, 401);

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: userRes, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userRes.user) return json({ error: 'Sesión inválida' }, 401);
    const caller = userRes.user;

    let raw: unknown;
    try { raw = await req.json(); } catch { return json({ error: 'Solicitud inválida' }, 400); }
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) return json({ error: 'Parámetros inválidos' }, 400);
    const { organization_id, target_user_id } = parsed.data;

    if (target_user_id === caller.id) {
      return json({ error: 'No puedes generar una contraseña temporal para tu propia cuenta.' }, 400);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

    const [{ data: callerSuper }, { data: targetSuper }] = await Promise.all([
      admin.from('superadmins').select('user_id').eq('user_id', caller.id).maybeSingle(),
      admin.from('superadmins').select('user_id').eq('user_id', target_user_id).maybeSingle(),
    ]);

    if (targetSuper) {
      return json({ error: 'No se puede asignar contraseña temporal a una cuenta de superadministrador.' }, 403);
    }

    if (!callerSuper) {
      const { data: callerMem, error: callerMemErr } = await admin
        .from('organization_members')
        .select('role, status, company_id')
        .eq('organization_id', organization_id)
        .eq('user_id', caller.id)
        .eq('status', 'active')
        .maybeSingle();
      if (callerMemErr) return json({ error: 'Error al verificar permisos' }, 500);
      if (!callerMem || callerMem.role !== 'admin' || callerMem.company_id !== null) {
        return json({ error: 'Solo un administrador general de la organización o un superadministrador puede generar contraseñas temporales.' }, 403);
      }
    }

    const { data: targetMem, error: targetMemErr } = await admin
      .from('organization_members')
      .select('id, status')
      .eq('organization_id', organization_id)
      .eq('user_id', target_user_id)
      .maybeSingle();
    if (targetMemErr) return json({ error: 'Error al verificar el miembro' }, 500);
    if (!targetMem) return json({ error: 'El usuario no pertenece a esta organización.' }, 404);
    if (targetMem.status === 'suspended') {
      return json({ error: 'No se puede generar una contraseña temporal para un miembro suspendido.' }, 400);
    }

    const { data: targetAuth, error: targetAuthErr } = await admin.auth.admin.getUserById(target_user_id);
    if (targetAuthErr || !targetAuth.user) {
      return json({ error: 'No se encontró la cuenta del usuario.' }, 404);
    }

    const temporaryPassword = generateTemporaryPassword();
    const nowIso = new Date().toISOString();
    const nextAppMetadata = {
      ...(targetAuth.user.app_metadata ?? {}),
      must_change_password: true,
      temp_password_issued_at: nowIso,
    };

    const { error: updateErr } = await admin.auth.admin.updateUserById(target_user_id, {
      password: temporaryPassword,
      app_metadata: nextAppMetadata,
    });
    if (updateErr) {
      return json({ error: 'No se pudo actualizar la contraseña temporal.' }, 500);
    }

    const { error: auditErr } = await admin.from('audit_log').insert({
      organization_id,
      user_id: caller.id,
      action: 'temporary_password_issued',
      table_name: 'organization_members',
      record_id: target_user_id,
      new_data: {
        target_user_id,
        issued_by: caller.id,
        must_change_password: true,
        issued_at: nowIso,
      },
    });
    if (auditErr) {
      console.error('[admin-temporary-password] audit_log insert failed:', auditErr.code);
    }

    return json({ temporary_password: temporaryPassword }, 200);
  } catch (err) {
    console.error('[admin-temporary-password] unexpected error:', err instanceof Error ? err.message : 'unknown');
    return json({ error: 'Error interno al generar contraseña temporal.' }, 500);
  }
});