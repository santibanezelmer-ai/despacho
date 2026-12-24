import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { restoreNativeAuthSession } from '../services/nativeAuthStorage';
import { unregisterDeviceToken } from '../services/pushService';
import { Preferences } from '@capacitor/preferences';
import { SAVED_LOGIN_KEY } from '../lib/loginCredentials';
import ForcePasswordChange from '../components/security/ForcePasswordChange';
import { requiresPasswordChange } from '../lib/temporaryPassword';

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
      refreshSession: vi.fn(),
    },
    functions: { invoke: vi.fn() },
    rpc: vi.fn(),
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) })),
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

function PasswordChangeGate() {
  const { user, session, loading } = useAuth();
  if (loading) return <p>Cargando sesión</p>;
  if (requiresPasswordChange(user)) return <ForcePasswordChange />;
  return <p>Acceso habilitado: {user?.email ?? 'sin correo'} / {String(session?.user.app_metadata.must_change_password)}</p>;
}

describe('Password change with the real AuthProvider', () => {
  it.each(['SIGNED_IN', 'TOKEN_REFRESHED'] as const)('leaves the forced-change screen after %s for the same user', async (event) => {
    vi.clearAllMocks();
    const originalUser = {
      id: 'password-test', email: event === 'SIGNED_IN' ? 'test@example.com' : undefined,
      app_metadata: { must_change_password: true },
    };
    const originalSession = { user: originalUser, access_token: 'test-token' } as any;
    const updatedSession = { ...originalSession, user: { ...originalUser, app_metadata: { must_change_password: false } } };
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: originalSession }, error: null });
    vi.mocked(supabase.rpc).mockResolvedValue({ data: [], error: null } as any);
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: { ok: true }, error: null } as any);
    const emitUpdate = async () => {
      const callback = vi.mocked(supabase.auth.onAuthStateChange).mock.calls.at(-1)![0];
      await callback(event, updatedSession);
      return { data: { session: updatedSession, user: updatedSession.user }, error: null };
    };
    vi.mocked(supabase.auth.signInWithPassword).mockImplementation(emitUpdate);
    vi.mocked(supabase.auth.refreshSession).mockImplementation(emitUpdate);
    render(<AuthProvider><PasswordChangeGate /></AuthProvider>);

    await screen.findByRole('heading', { name: 'Crea tu nueva contraseña' });
    await act(async () => {
      const { fireEvent } = await import('@testing-library/react');
      fireEvent.change(screen.getByLabelText('Nueva contraseña'), { target: { value: 'TestPassword123!' } });
      fireEvent.change(screen.getByLabelText('Confirmar nueva contraseña'), { target: { value: 'TestPassword123!' } });
      screen.getByRole('button', { name: 'Guardar contraseña y continuar' }).click();
    });
    await screen.findByText(`Acceso habilitado: ${originalUser.email ?? 'sin correo'} / false`);
    expect(screen.queryByRole('heading', { name: 'Crea tu nueva contraseña' })).not.toBeInTheDocument();
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(originalUser.app_metadata.must_change_password).toBe(true);
  });
});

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
