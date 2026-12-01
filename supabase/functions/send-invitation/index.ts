import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3.23.8';
import { sendTemplateEmail } from '../_shared/transactional-email-templates/send-email.ts';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  operador: 'Operador',
  oficial: 'Oficial',
  visor: 'Voluntario (PWA)',
  voluntario: 'Voluntario (PWA)',
};


const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BodySchema = z.object({
  organization_id: z.string().uuid(),
  email: z.string().email().max(255),
  role: z.enum(['admin', 'operador', 'oficial', 'visor', 'voluntario']),
  expires_in_days: z.number().int().min(1).max(90).optional(),
  resend: z.boolean().optional(),
});

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) {
      return json({ error: 'No autenticado' }, 401);
    }

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userRes, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userRes.user) return json({ error: 'Sesión inválida' }, 401);
    const caller = userRes.user;

    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) return json({ error: parsed.error.errors[0].message }, 400);
    const { organization_id, role, expires_in_days } = parsed.data;
    const email = parsed.data.email.toLowerCase().trim();
    const ttlDays = expires_in_days ?? 7;
    const newExpiresAt = new Date(Date.now() + ttlDays * 24 * 3600 * 1000).toISOString();
    const nowIso = new Date().toISOString();

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    // Verify caller is admin of the org
    const { data: membership, error: memErr } = await admin
      .from('organization_members')
      .select('role, status')
      .eq('organization_id', organization_id)
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .maybeSingle();
    if (memErr) return json({ error: memErr.message }, 500);
    if (!membership || membership.role !== 'admin') {
      return json({ error: 'Solo un administrador puede invitar' }, 403);
    }

    const { data: org } = await admin.from('organizations').select('status').eq('id', organization_id).maybeSingle();
    if (!org || org.status !== 'active') return json({ error: 'La organización no está activa' }, 403);

    // Límite diario de envíos por organización para evitar uso abusivo del correo.
    const sinceIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count: sentToday } = await admin
      .from('organization_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organization_id)
      .gte('last_sent_at', sinceIso);
    if ((sentToday ?? 0) >= 150) return json({ error: 'Se alcanzó el límite diario de invitaciones. Intente mañana.' }, 429);

    // Check if already a member
    const { data: existingUser } = await admin
      .from('profiles')
      .select('user_id')
      .eq('email', email)
      .maybeSingle();
    if (existingUser) {
      const { data: existingMem } = await admin
        .from('organization_members')
        .select('id')
        .eq('organization_id', organization_id)
        .eq('user_id', existingUser.user_id)
        .maybeSingle();
      if (existingMem) return json({ error: 'Este usuario ya pertenece a la organización' }, 400);
    }

    // Reuse a pending invitation or create a new one
    const { data: pending } = await admin
      .from('organization_invitations')
      .select('*')
      .eq('organization_id', organization_id)
      .eq('email', email)
      .eq('status', 'pending')
      .maybeSingle();

    let invitation = pending;
    if (invitation) {
      const { data: upd, error: updErr } = await admin
        .from('organization_invitations')
        .update({
          role,
          invited_by: caller.id,
          expires_at: newExpiresAt,
          last_sent_at: nowIso,
          resend_count: (invitation.resend_count ?? 0) + 1,
          status: 'pending',
        })
        .eq('id', invitation.id)
        .select()
        .single();
      if (updErr) return json({ error: updErr.message }, 500);
      invitation = upd;
    } else {
      const { data: ins, error: insErr } = await admin
        .from('organization_invitations')
        .insert({
          organization_id, email, role, invited_by: caller.id,
          expires_at: newExpiresAt, last_sent_at: nowIso, resend_count: 0,
        })
        .select()
        .single();
      if (insErr) return json({ error: insErr.message }, 500);
      invitation = ins;
    }

    // Build redirect URL back to the invite acceptance page
    const ALLOWED_ORIGINS = ['https://operixdispatch.com', 'https://www.operixdispatch.com'];
    const reqOrigin = req.headers.get('origin') ?? '';
    const origin = ALLOWED_ORIGINS.includes(reqOrigin) ? reqOrigin : 'https://operixdispatch.com';
    const redirectTo = `${origin.replace(/\/$/, '')}/invite/${invitation.token}`;

    // Organization name for the email body
    const { data: org } = await admin
      .from('organizations')
      .select('name')
      .eq('id', organization_id)
      .maybeSingle();

    try {
      const result = await sendTemplateEmail('organization-invitation', email, {
        templateData: {
          organizationName: org?.name ?? 'Operix Dispatch',
          roleLabel: ROLE_LABELS[role] ?? role,
          inviteUrl: redirectTo,
          expiresAt: new Date(newExpiresAt).toLocaleDateString('es-CL'),
        },
        idempotencyKey: `org-invite-${invitation.id}-${invitation.resend_count ?? 0}`,
      });

      if (!result.sent) {
        return json({
          success: true,
          email_sent: false,
          invitation,
          invite_url: redirectTo,
          warning: 'Este correo está dado de baja o bloqueado — comparte el link manualmente',
        }, 200);
      }

      return json({ success: true, email_sent: true, invitation, invite_url: redirectTo }, 200);
    } catch (mailErr) {
      console.error('sendTemplateEmail failed', mailErr);
      return json(
        {
          success: true,
          email_sent: false,
          invitation,
          invite_url: redirectTo,
          warning:
            'La invitación se creó pero no se pudo enviar el email: ' +
            (mailErr instanceof Error ? mailErr.message : 'error desconocido'),
        },
        200,
      );
    }

  } catch (e) {
    console.error('send-invitation error', e);
    return json({ error: e instanceof Error ? e.message : 'Error interno' }, 500);
  }
});

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
