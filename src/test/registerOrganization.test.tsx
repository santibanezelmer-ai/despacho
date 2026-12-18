import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const signUp = vi.fn();
const signInWithPassword = vi.fn();
const insert = vi.fn();
const toastCalls: string[] = [];

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signUp }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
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
async function register(email: string) {
  toastCalls.length = 0;
  const { container } = render(<HelmetProvider><MemoryRouter><RegisterOrganization /></MemoryRouter></HelmetProvider>);
  const inputs = Array.from(container.querySelectorAll('input'));
  const set = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
  set(inputs[0], 'Ana Pérez');
  set(container.querySelector('input[type="email"]')!, email);
  set(container.querySelector('input[type="password"]')!, ' Clave Segura 2026 ');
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

describe('registro de organización sin enumeración de cuentas', () => {
  beforeEach(() => {
    signUp.mockReset(); insert.mockReset().mockResolvedValue({ error: null });
    signInWithPassword.mockReset().mockResolvedValue({ data: { session: null }, error: { message: 'Invalid login credentials' } });
    localStorage.clear();
  });

  it('un correo nuevo y uno ya registrado producen exactamente la misma pantalla y avisos', async () => {
    signUp.mockResolvedValueOnce({ error: null });                                  // correo nuevo
    const fresh = await register('persona@bomberos.cl');

    signUp.mockResolvedValueOnce({ error: { message: 'User already registered', status: 422, code: 'user_already_exists' } });
    const existingError = await register('persona@bomberos.cl');

    signUp.mockResolvedValueOnce({ error: null });                                  // existente, respuesta ofuscada del servidor
    const existingObfuscated = await register('persona@bomberos.cl');

    expect(fresh.text).toContain('Confirma tu correo');
    expect(existingError).toEqual(fresh);
    expect(existingObfuscated).toEqual(fresh);
    expect(JSON.stringify(existingError)).not.toMatch(/already|registered|ya está registrad|ya existe/i);
  });

  it('normaliza el correo y envía la contraseña tal como se escribió', async () => {
    signUp.mockResolvedValueOnce({ error: null });
    await register('  Persona@Bomberos.CL ');
    expect(signUp).toHaveBeenCalledWith('persona@bomberos.cl', ' Clave Segura 2026 ', 'Ana Pérez');
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'persona@bomberos.cl', password: ' Clave Segura 2026 ' });
  });

  it('nunca muestra el texto del servidor ante otros errores', async () => {
    signUp.mockResolvedValueOnce({ error: { message: 'duplicate key value violates unique constraint "users_email_key"', status: 500 } });
    const seen = await register('persona@bomberos.cl');
    expect(seen.toasts).toHaveLength(1);
    expect(seen.toasts[0]).not.toMatch(/duplicate|unique|users_email/);
    expect(seen.text).toContain('Registrar Organización');
  });
});
