import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const TOKEN = '11111111-1111-4111-8111-111111111111';
const rpc = vi.fn();
const signUp = vi.fn();
const signInWithPassword = vi.fn();
const signOut = vi.fn();
const toastCalls: string[] = [];
let authUser: { id: string; email: string } | null = null;

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: authUser, loading: false }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    auth: {
      signUp: (...a: unknown[]) => signUp(...a),
      signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
      signOut: (...a: unknown[]) => signOut(...a),
    },
  },
}));
vi.mock('sonner', () => ({
  toast: {
    error: (m: string) => toastCalls.push('error:' + m),
    info: (m: string) => toastCalls.push('info:' + m),
    success: (m: string) => toastCalls.push('success:' + m),
  },
}));

import AcceptInvitation from '@/pages/AcceptInvitation';
import { acceptErrorMessage, ACCEPT_GENERIC_MESSAGE } from '@/lib/invitationMessages';

const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const basePreview = { organization_name: 'Bomberos de Prueba', role: 'oficial', email: 'Invitado@Bomberos.cl', status: 'pending', expires_at: future };
const EXISTING = { message: 'User already registered', status: 422, code: 'user_already_exists' };

function mount(preview: Record<string, unknown> = basePreview) {
  rpc.mockImplementation(async (name: string) => {
    if (name === 'get_invitation_preview') return { data: preview, error: null };
    return { data: { organization_id: 'org-1', role: preview.role }, error: null };
  });
  return render(
    <MemoryRouter initialEntries={[`/invite/${TOKEN}`]}>
      <Routes><Route path="/invite/:token" element={<AcceptInvitation />} /><Route path="*" element={<div>otra-ruta</div>} /></Routes>
    </MemoryRouter>,
  );
}
const acceptCalls = () => rpc.mock.calls.filter(c => c[0] === 'accept_invitation');

async function signupSubmit(password = 'ClaveNueva2026') {
  const view = mount();
  await screen.findByText('Bomberos de Prueba');
  fireEvent.change(screen.getByPlaceholderText('Nombre completo'), { target: { value: 'Ana Pérez' } });
  fireEvent.change(screen.getByPlaceholderText('Mínimo 6 caracteres'), { target: { value: password } });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(signUp).toHaveBeenCalled());
  await screen.findByText('Revisa tu correo');
  const seen = { text: view.container.textContent, toasts: [...toastCalls] };
  cleanup();
  return seen;
}

beforeEach(() => {
  cleanup();
  rpc.mockReset(); signUp.mockReset(); signInWithPassword.mockReset(); signOut.mockReset();
  toastCalls.length = 0; authUser = null;
});

describe('invitaciones: alta con cuenta nueva o existente', () => {
  it('cuenta nueva, cuenta existente (error) y cuenta existente (sin identidades) muestran lo mismo', async () => {
    signUp.mockResolvedValueOnce({ data: { user: { identities: [{ id: 'i' }] }, session: null }, error: null });
    const fresh = await signupSubmit();
    signUp.mockResolvedValueOnce({ data: { user: null, session: null }, error: EXISTING });
    const existingError = await signupSubmit();
    signUp.mockResolvedValueOnce({ data: { user: { identities: [] }, session: null }, error: null });
    const existingNoIdentities = await signupSubmit();

    expect(existingError).toEqual(fresh);
    expect(existingNoIdentities).toEqual(fresh);
    expect(JSON.stringify(fresh)).not.toMatch(/ya tienes una cuenta|ya tiene cuenta|already|registered/i);
    expect(acceptCalls()).toHaveLength(0);          // sin sesión no hay aceptación
    expect(signInWithPassword).not.toHaveBeenCalled(); // el alta nunca valida contraseñas
  });

  it('el correo se envía normalizado, la contraseña intacta y sin organización ni rol elegidos por el cliente', async () => {
    signUp.mockResolvedValueOnce({ data: { user: { identities: [{}] }, session: null }, error: null });
    await signupSubmit(' Clave Con Espacios ');
    const arg = signUp.mock.calls[0][0];
    expect(arg.email).toBe('invitado@bomberos.cl');
    expect(arg.password).toBe(' Clave Con Espacios ');
    expect(JSON.stringify(arg.options.data)).not.toMatch(/role|organization/i);
  });

  it('un error ajeno a la cuenta no muestra el texto del servidor', async () => {
    const view = mount();
    await screen.findByText('Bomberos de Prueba');
    signUp.mockResolvedValueOnce({ data: { user: null, session: null }, error: { message: 'duplicate key value violates constraint "users_pkey"', status: 500 } });
    fireEvent.change(screen.getByPlaceholderText('Nombre completo'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByPlaceholderText('Mínimo 6 caracteres'), { target: { value: 'ClaveNueva2026' } });
    fireEvent.submit(view.container.querySelector('form')!);
    await waitFor(() => expect(toastCalls).toHaveLength(1));
    expect(toastCalls[0]).not.toMatch(/duplicate|constraint|users_pkey/);
    expect(screen.queryByText('Revisa tu correo')).toBeNull();
  });

  it('contraseña incorrecta al iniciar sesión: mensaje unificado, sin aceptar y sin texto del servidor', async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' } });
    const view = mount();
    await screen.findByText('Bomberos de Prueba');
    fireEvent.click(screen.getByRole('button', { name: 'Ya tengo cuenta' }));
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'equivocada' } });
    fireEvent.submit(view.container.querySelector('form')!);
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalled());
    await waitFor(() => expect(toastCalls).toHaveLength(1));
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'invitado@bomberos.cl', password: 'equivocada' });
    expect(toastCalls[0]).not.toMatch(/invalid|credentials/i);
    expect(acceptCalls()).toHaveLength(0);
  });
});

describe('invitaciones: sesión abierta y estado de la invitación', () => {
  it('sesión de otra cuenta: no se acepta, no se ofrece aceptar y solo se ofrece cerrar sesión', async () => {
    authUser = { id: 'u-otro', email: 'otra.persona@bomberos.cl' };
    mount();
    await screen.findByText(/pero estás conectado como/);
    expect(screen.queryByRole('button', { name: /Aceptar invitación/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    await new Promise(r => setTimeout(r, 50));
    expect(acceptCalls()).toHaveLength(0);
  });

  it.each([
    ['consumida', { ...basePreview, status: 'accepted' }, /ya fue accepted/],
    ['vencida', { ...basePreview, expires_at: past }, /expiró/],
  ])('invitación %s con la sesión correcta: no se intenta aceptar', async (_n, preview, text) => {
    authUser = { id: 'u1', email: 'invitado@bomberos.cl' };
    mount(preview);
    await screen.findByText(text);
    await new Promise(r => setTimeout(r, 50));
    expect(acceptCalls()).toHaveLength(0);
  });

  it('sesión con el mismo correo (distinta capitalización): una sola aceptación, solo con el token', async () => {
    authUser = { id: 'u1', email: 'INVITADO@bomberos.cl' };
    const view = mount();
    await waitFor(() => expect(acceptCalls()).toHaveLength(1));
    expect(acceptCalls()[0]).toEqual(['accept_invitation', { _token: TOKEN }]); // organización y rol no salen del cliente
    // Reintentos de renderizado (cambio del objeto de sesión) no repiten la aceptación.
    authUser = { id: 'u1', email: 'INVITADO@bomberos.cl' };
    view.rerender(
      <MemoryRouter initialEntries={[`/invite/${TOKEN}`]}>
        <Routes><Route path="/invite/:token" element={<AcceptInvitation />} /></Routes>
      </MemoryRouter>,
    );
    await new Promise(r => setTimeout(r, 50));
    expect(acceptCalls()).toHaveLength(1);
  });

  it('con una aceptación en curso el botón queda bloqueado y un clic extra no envía otra solicitud', async () => {
    authUser = { id: 'u1', email: 'invitado@bomberos.cl' };
    let release: (v: unknown) => void = () => {};
    rpc.mockImplementation((name: string) => name === 'get_invitation_preview'
      ? Promise.resolve({ data: basePreview, error: null })
      : new Promise(res => { release = res; }));
    render(<MemoryRouter initialEntries={[`/invite/${TOKEN}`]}><Routes><Route path="/invite/:token" element={<AcceptInvitation />} /></Routes></MemoryRouter>);
    const button = await screen.findByRole('button', { name: /Aceptar invitación/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(button);
    expect(acceptCalls()).toHaveLength(1);
    await act(async () => { release({ data: { organization_id: 'o', role: 'oficial' }, error: null }); });
  });

  it('un rechazo del servidor (invitación ya usada) se informa sin reintentar solo', async () => {
    authUser = { id: 'u1', email: 'invitado@bomberos.cl' };
    rpc.mockImplementation(async (name: string) => name === 'get_invitation_preview'
      ? { data: basePreview, error: null }
      : { data: null, error: { message: 'Esta invitación ya fue accepted' } });
    render(<MemoryRouter initialEntries={[`/invite/${TOKEN}`]}><Routes><Route path="/invite/:token" element={<AcceptInvitation />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(toastCalls).toContain('error:Esta invitación ya fue accepted'));
    await new Promise(r => setTimeout(r, 50));
    expect(acceptCalls()).toHaveLength(1);
  });
});

describe('mensajes de error de aceptación', () => {
  it('muestra los textos propios del servidor y oculta cualquier otro', () => {
    expect(acceptErrorMessage('La invitación expiró')).toBe('La invitación expiró');
    expect(acceptErrorMessage('Esta invitación es para a@x.cl y tu sesión es b@x.cl')).toMatch(/^Esta invitación es para/);
    expect(acceptErrorMessage('duplicate key value violates unique constraint "organization_members_pkey"')).toBe(ACCEPT_GENERIC_MESSAGE);
    expect(acceptErrorMessage(undefined)).toBe(ACCEPT_GENERIC_MESSAGE);
  });
});

/**
 * Reglas que viven en el servidor. Estas pruebas NO ejecutan la función (no se ejecuta SQL):
 * leen su definición versionada y comprueban que las cláusulas que garantizan cada regla siguen
 * presentes. La definición realmente desplegada no se verifica aquí.
 */
describe('accept_invitation (definición versionada en las migraciones)', () => {
  const sql = readFileSync('supabase/migrations/20260617011300_0d2699ba-ebc9-4577-834f-ffa64a045518.sql', 'utf8');
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION app_private.accept_invitation');
  const body = sql.slice(start, sql.indexOf('GRANT EXECUTE', start));
  const members = readFileSync('supabase/migrations/20260330024316_e153d4c9-a57c-4abd-8fed-79d8faa36d31.sql', 'utf8');

  it('exige sesión, invitación pendiente y vigente, y correo del JWT igual al de la invitación', () => {
    expect(body).toMatch(/auth\.uid\(\) IS NULL/);
    expect(body).toMatch(/_inv\.status <> 'pending'/);
    expect(body).toMatch(/_inv\.expires_at < now\(\)/);
    expect(body).toMatch(/lower\(auth\.jwt\(\) ->> 'email'\)/);
    expect(body).toMatch(/IS DISTINCT FROM lower\(_inv\.email\)/);
  });
  it('organización y rol salen de la fila de la invitación, no de parámetros del cliente', () => {
    expect(body).toMatch(/accept_invitation\(_token uuid\)/);
    expect(body).toMatch(/VALUES \(auth\.uid\(\), _inv\.organization_id, _inv\.role, 'active'/);
  });
  it('una membresía existente (también suspendida) no se reactiva ni se cambia: ON CONFLICT DO NOTHING', () => {
    expect(body).toMatch(/ON CONFLICT DO NOTHING/);
    expect(body).not.toMatch(/DO UPDATE/);
    expect(members).toMatch(/UNIQUE\(organization_id, user_id\)/);
  });
  it('solo vincula fichas de voluntario sin cuenta (user_id IS NULL) de la misma organización y correo', () => {
    expect(body).toMatch(/AND user_id IS NULL/);
    expect(body).toMatch(/organization_id = _inv\.organization_id/);
  });
  it('limitaciones conocidas del servidor (documentadas, no corregidas en esta intervención)', () => {
    expect(body).not.toMatch(/FOR UPDATE/);          // sin bloqueo de la fila de invitación
    expect(body).toMatch(/Esta invitación ya fue %/); // un reintento tras el éxito se rechaza, no es idempotente
  });
});
