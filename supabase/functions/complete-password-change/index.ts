import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const BodySchema = z.object({
  new_password: z.string().min(8).max(128),
});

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

    if (caller.app_metadata?.must_change_password !== true) {
      return json({ error: 'No tienes un cambio de contraseña obligatorio pendiente.' }, 400);
    }

    let raw: unknown;
    try { raw = await req.json(); } catch { return json({ error: 'Solicitud inválida' }, 400); }
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' }, 400);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const nowIso = new Date().toISOString();
    const nextAppMetadata = {
      ...(caller.app_metadata ?? {}),
      must_change_password: false,
      password_changed_at: nowIso,
    };

    const { error: updateErr } = await admin.auth.admin.updateUserById(caller.id, {
      password: parsed.data.new_password,
      app_metadata: nextAppMetadata,
    });
    if (updateErr) {
      return json({ error: updateErr.message || 'No se pudo actualizar la contraseña.' }, 400);
    }

    return json({ ok: true }, 200);
  } catch (err) {
    console.error('[complete-password-change] unexpected error:', err instanceof Error ? err.message : 'unknown');
    return json({ error: 'Error interno al actualizar la contraseña.' }, 500);
  }
});