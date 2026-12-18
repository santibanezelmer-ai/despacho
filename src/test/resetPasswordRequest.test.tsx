import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const invoke = vi.fn();
const updateUser = vi.fn();
let currentSession: unknown = null;

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: currentSession }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      exchangeCodeForSession: vi.fn(),
      updateUser: (...a: unknown[]) => updateUser(...a),
    },
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import ResetPassword from '@/pages/ResetPassword';

const renderPage = () => render(<MemoryRouter><ResetPassword /></MemoryRouter>);

describe('recuperación de contraseña', () => {
  beforeEach(() => { invoke.mockReset().mockResolvedValue({ error: null }); updateUser.mockReset().mockResolvedValue({ error: null }); currentSession = null; });

  it.each([
    ['  Emilio.Becerra@Gmail.COM  ', 'emilio.becerra@gmail.com'],
    ['VOLUNTARIO@BOMBEROS.CL ', 'voluntario@bomberos.cl'],
    ['\tvol@bomberos.cl\n', 'vol@bomberos.cl'],
  ])('envía el correo %j normalizado', async (typed, expected) => {
    const { container } = renderPage();
    const input = await screen.findByPlaceholderText('voluntario@bomberos.cl');
    fireEvent.change(input, { target: { value: typed } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0][0]).toBe('request-password-reset');
    expect(invoke.mock.calls[0][1].body.email).toBe(expected);
  });

  it('no envía nada si el correo solo tiene espacios', async () => {
    const { container } = renderPage();
    const input = await screen.findByPlaceholderText('voluntario@bomberos.cl');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(container.querySelector('form')!);
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('la contraseña nueva se envía exactamente como se escribió', async () => {
    currentSession = { access_token: 't' };
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll('input').length).toBe(2));
    const [pwd, confirm] = Array.from(container.querySelectorAll('input'));
    fireEvent.change(pwd, { target: { value: ' Clave Con Espacios ' } });
    fireEvent.change(confirm, { target: { value: ' Clave Con Espacios ' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ password: ' Clave Con Espacios ' }));
  });
});
