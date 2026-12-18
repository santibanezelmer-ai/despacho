import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { restoreNativeAuthSession } from '../services/nativeAuthStorage';
import { unregisterDeviceToken } from '../services/pushService';
import { Preferences } from '@capacitor/preferences';
import { SAVED_LOGIN_KEY } from '../lib/loginCredentials';

// The Capacitor plugin object is a proxy and cannot be spied on directly: wrap it
// with pass-through functions so single calls can be paused or made to fail.
vi.mock('@capacitor/preferences', async (importOriginal) => {
  const real = (await importOriginal<typeof import('@capacitor/preferences')>()).Preferences;
  return {
    Preferences: {
      get: vi.fn((o: { key: string }) => real.get(o)),
      set: vi.fn((o: { key: string; value: string }) => real.set(o)),
      remove: vi.fn((o: { key: string }) => real.remove(o)),
      clear: () => real.clear(),
    },
  };
});
const resetStore = () => { vi.mocked(Preferences.get).mockReset(); vi.mocked(Preferences.set).mockReset(); vi.mocked(Preferences.remove).mockReset(); };

vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      setSession: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
      signInWithPassword: vi.fn(),
    },
    rpc: vi.fn(),
  }
}));

vi.mock('../services/nativeAuthStorage', () => ({
  restoreNativeAuthSession: vi.fn(),
  persistNativeAuthSession: vi.fn(),
  clearNativeAuthSession: vi.fn(),
}));

vi.mock('../services/pushService', () => ({
  unregisterDeviceToken: vi.fn(),
}));

function TestComponent() {
  const { session, isPendingValidation, retryValidation, signOut, signIn } = useAuth();

  return (
    <div>
      <div data-testid="pending">{isPendingValidation ? 'yes' : 'no'}</div>
      <div data-testid="session">{session ? 'yes' : 'no'}</div>
      <button onClick={signOut} data-testid="btn-signout">Sign Out</button>
      <button onClick={retryValidation} data-testid="btn-retry">Retry</button>
      <button onClick={() => signIn('test@test.com', 'pwd')} data-testid="btn-signin">Sign In</button>
      <button onClick={() => signIn('  Emilio@Gmail.COM ', ' Clave Con Espacios ')} data-testid="btn-signin-raw">Sign In Raw</button>
    </div>
  );
}

describe('AuthContext Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Recuperación de conexión', async () => {
    // 1. Initial state: network error
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as any);
    vi.mocked(restoreNativeAuthSession).mockResolvedValue({
      state: 'PENDING_VALIDATION',
      session: { access_token: '123' } as any
    });

    render(<AuthProvider><TestComponent /></AuthProvider>);

    await waitFor(() => expect(screen.getByTestId('pending').textContent).toBe('yes'));
    expect(screen.getByTestId('session').textContent).toBe('no');

    // 2. Simulate recovery
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: '123' } }, error: null } as any);
    vi.mocked(restoreNativeAuthSession).mockResolvedValue({
      state: 'AUTHENTICATED',
      session: { access_token: '123' } as any
    });

    await act(async () => {
      screen.getByTestId('btn-retry').click();
    });

    await waitFor(() => expect(screen.getByTestId('pending').textContent).toBe('no'));
    expect(screen.getByTestId('session').textContent).toBe('yes');
  });

  it('Logout manual durante una restauración pendiente', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as any);
    vi.mocked(restoreNativeAuthSession).mockResolvedValue({
      state: 'PENDING_VALIDATION',
      session: { access_token: '123' } as any
    });

    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('pending').textContent).toBe('yes'));

    await act(async () => {
      screen.getByTestId('btn-signout').click();
    });

    await waitFor(() => expect(screen.getByTestId('pending').textContent).toBe('no'));
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('Error de FCM durante el logout no bloquea el cierre', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: '123' } }, error: null } as any);
    vi.mocked(unregisterDeviceToken).mockRejectedValue(new Error('FCM Network Error'));

    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('yes'));

    await act(async () => {
      screen.getByTestId('btn-signout').click();
    });

    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('no'));
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('Inicio de sesión con una segunda cuenta después del logout', async () => {
    // Initial user logged in
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: '123' } }, error: null } as any);
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('yes'));

    // Logout
    await act(async () => {
      screen.getByTestId('btn-signout').click();
    });
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('no'));

    // Second login
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ error: null } as any);
    await act(async () => {
      screen.getByTestId('btn-signin').click();
    });

    // Simulate Supabase firing the SIGNED_IN event
    // The implementation relies on onAuthStateChange, but we just want to ensure manualLogoutRef is cleared
    expect(supabase.auth.signInWithPassword).toHaveBeenCalled();
  });

  it('Normaliza solo el correo; la contraseña se envía tal como se escribió', async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as any);
    vi.mocked(restoreNativeAuthSession).mockResolvedValue({ state: 'UNAUTHENTICATED', session: null });
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ error: null } as any);
    render(<AuthProvider><TestComponent /></AuthProvider>);

    await act(async () => { screen.getByTestId('btn-signin-raw').click(); });

    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'emilio@gmail.com', password: ' Clave Con Espacios ' });
  });

  it('El cierre de sesión elimina la contraseña recordada y conserva el correo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email: 'vol@bomberos.cl', password: 'clave-antigua' }) });
    vi.mocked(unregisterDeviceToken).mockResolvedValue(undefined);
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: '123' } }, error: null } as any);
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('yes'));
    // Simulate a password written after start by an older cached build.
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email: 'vol@bomberos.cl', password: 'clave-antigua' }) });

    await act(async () => { screen.getByTestId('btn-signout').click(); });
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('no'));

    const { value } = await Preferences.get({ key: SAVED_LOGIN_KEY });
    expect(JSON.parse(value!)).toEqual({ email: 'vol@bomberos.cl' });
  });

  it('Cierra la sesión aunque falle la limpieza del almacenamiento local, sin registrar credenciales, y purga después', async () => {
    const { clearNativeAuthSession } = await import('../services/nativeAuthStorage');
    const { isLoginCleanupPending, purgeSavedPassword } = await import('../lib/loginCredentials');
    const legacy = JSON.stringify({ email: 'vol@bomberos.cl', password: 'clave-antigua' });
    vi.mocked(unregisterDeviceToken).mockResolvedValue(undefined);
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: '123' } }, error: null } as any);
    render(<AuthProvider><TestComponent /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('yes'));

    await Preferences.set({ key: SAVED_LOGIN_KEY, value: legacy });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failSet = vi.mocked(Preferences.set).mockRejectedValue(new Error('storage down clave-antigua'));
    const failGet = vi.mocked(Preferences.get).mockRejectedValue(new Error('storage down clave-antigua'));
    vi.mocked(clearNativeAuthSession).mockRejectedValueOnce(new Error('storage down'));
    vi.mocked(supabase.auth.signOut).mockClear();

    await act(async () => { screen.getByTestId('btn-signout').click(); });

    await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('no'));
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
    expect(isLoginCleanupPending()).toBe(true);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/clave-antigua|vol@bomberos/);

    failSet.mockReset(); failGet.mockReset(); warn.mockRestore(); void resetStore;
    await purgeSavedPassword(); // lo que hace la pantalla de acceso al abrirse
    const { value } = await Preferences.get({ key: SAVED_LOGIN_KEY });
    expect(JSON.parse(value!)).toEqual({ email: 'vol@bomberos.cl' });
    expect(isLoginCleanupPending()).toBe(false);
  });
});
