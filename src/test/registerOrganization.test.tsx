import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const signUp = vi.fn();
const signInWithPassword = vi.fn();
const insert = vi.fn();
const getSession = vi.fn(async (..._a: unknown[]) => ({ data: { session: null }, error: null }));
const toastCalls: string[] = [];

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signUp }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => getSession(...a),
      signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
    },
    from: () => ({ insert: (...a: unknown[]) => insert(...a) }),
  },
}));
vi.mock('sonner', () => ({
  toast: {
    error: (m: string) => toastCalls.push('error:' + m),
    info: (m: string) => toastCalls.push('info:' + m),
    success: (m: string) => toastCalls.push('success:' + m),
  },
}));

import RegisterOrganization from '@/pages/RegisterOrganization';

/** Fills and submits the form; returns everything the visitor can observe. */
async function register(email: string, password = ' Clave Segura 2026 ') {
  toastCalls.length = 0;
  const { container } = render(<HelmetProvider><MemoryRouter><RegisterOrganization /></MemoryRouter></HelmetProvider>);
  const inputs = Array.from(container.querySelectorAll('input'));
  const set = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
  set(inputs[0], 'Ana Pérez');
  set(container.querySelector('input[type="email"]')!, email);
  set(container.querySelector('input[type="password"]')!, password);
  set(screen.getByPlaceholderText('Cuerpo de Bomberos de...'), 'Cuerpo de Bomberos de Prueba');
  const select = container.querySelector('select');
  if (select) set(select, 'Los Lagos');
  const required = Array.from(container.querySelectorAll('input[required]'));
  set(required[required.length - 1], 'Puyehue');
  fireEvent.submit(container.querySelector('form')!);
  await waitFor(() => expect(signUp).toHaveBeenCalled());
  await waitFor(() => expect(container.querySelector('button[type="submit"][disabled]')).toBeNull());
  const seen = { text: container.textContent, toasts: [...toastCalls] };
  cleanup();
  return seen;
}

const EXISTING = { message: 'User already registered', status: 422, code: 'user_already_exists' };

describe('registro de organización sin enumeración de cuentas', () => {
  beforeEach(() => {
    signUp.mockReset(); insert.mockReset().mockResolvedValue({ error: null });
    signInWithPassword.mockReset().mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
    getSession.mockClear();
    localStorage.clear();
  });

  it('correo nuevo: pantalla neutral, sin sesión ni solicitud enviada desde el formulario', async () => {
    signUp.mockResolvedValueOnce({ error: null });
    const seen = await register('persona@bomberos.cl');
    expect(seen.text).toContain('Solicitud recibida');
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('correo existente con contraseña incorrecta y con contraseña correcta son indistinguibles de un correo nuevo', async () => {
    signUp.mockResolvedValueOnce({ error: null });                      // nuevo
    const fresh = await register('persona@bomberos.cl');

    signUp.mockResolvedValueOnce({ error: EXISTING });                   // existente, contraseña incorrecta
    const wrongPassword = await register('persona@bomberos.cl', 'otra-clave-equivocada');

    signUp.mockResolvedValueOnce({ error: EXISTING });                   // existente, contraseña correcta
    const rightPassword = await register('persona@bomberos.cl', 'la-clave-real-de-la-cuenta');

    signUp.mockResolvedValueOnce({ error: null });                      // existente, respuesta ofuscada del servidor
    const obfuscated = await register('persona@bomberos.cl');

    expect(wrongPassword).toEqual(fresh);
    expect(rightPassword).toEqual(fresh);
    expect(obfuscated).toEqual(fresh);
    expect(JSON.stringify(rightPassword)).not.toMatch(/already|registered|ya está registrad|ya existe|Solicitud Enviada/i);
    // Ninguna de las variantes abre sesión ni la usa como comprobación de contraseña.
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('la contraseña nunca se guarda en el almacenamiento del navegador', async () => {
    signUp.mockResolvedValueOnce({ error: EXISTING });
    await register('persona@bomberos.cl', 'secreto-que-no-debe-guardarse');
    const dump = JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
    expect(dump).not.toContain('secreto-que-no-debe-guardarse');
    expect(JSON.parse(localStorage.getItem('operix.pendingOrgRequest')!)).toMatchObject({ email: 'persona@bomberos.cl', orgName: 'Cuerpo de Bomberos de Prueba' });
  });

  it('normaliza el correo y envía la contraseña tal como se escribió', async () => {
    signUp.mockResolvedValueOnce({ error: null });
    await register('  Persona@Bomberos.CL ');
    expect(signUp).toHaveBeenCalledWith('persona@bomberos.cl', ' Clave Segura 2026 ', 'Ana Pérez');
  });

  it('un error no relacionado con la cuenta no muestra el texto del servidor ni deja solicitud pendiente', async () => {
    signUp.mockResolvedValueOnce({ error: { message: 'duplicate key value violates unique constraint "users_email_key"', status: 500 } });
    const seen = await register('persona@bomberos.cl');
    expect(seen.toasts).toHaveLength(1);
    expect(seen.toasts[0]).not.toMatch(/duplicate|unique|users_email/);
    expect(seen.text).toContain('Registrar Organización');
    expect(localStorage.getItem('operix.pendingOrgRequest')).toBeNull();
  });
});
