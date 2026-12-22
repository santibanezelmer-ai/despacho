import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { requiresPasswordChange, validateNewPassword } from '@/lib/temporaryPassword';

const invokeMock = vi.fn();
const signInWithPasswordMock = vi.fn();
const signOutMock = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    auth: {
      signInWithPassword: (...args: unknown[]) => signInWithPasswordMock(...args),
      refreshSession: vi.fn(),
    },
  },
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'emilio@example.com', app_metadata: { must_change_password: true } },
    signOut: signOutMock,
  }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import TemporaryPasswordDialog from '@/components/admin/TemporaryPasswordDialog';
import ForcePasswordChange from '@/components/security/ForcePasswordChange';

describe('temporaryPassword helpers', () => {
  it('detects must_change_password only when strictly true in app_metadata', () => {
    expect(requiresPasswordChange({ app_metadata: { must_change_password: true } })).toBe(true);
    expect(requiresPasswordChange({ app_metadata: { must_change_password: false } })).toBe(false);
    expect(requiresPasswordChange({ app_metadata: {} })).toBe(false);
    expect(requiresPasswordChange(null)).toBe(false);
  });

  it('validates minimum length and confirmation match', () => {
    expect(validateNewPassword('1234567', '1234567')).toContain('8');
    expect(validateNewPassword('Segura123!', 'Otra1234!')).toContain('no coinciden');
    expect(validateNewPassword('Segura123!', 'Segura123!')).toBeNull();
  });
});

describe('TemporaryPasswordDialog', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('invokes admin-temporary-password and displays the generated password once', async () => {
    invokeMock.mockResolvedValueOnce({ data: { temporary_password: 'Ab3!-Cd4@-Ef5#' }, error: null });
    const onClose = vi.fn();
    render(
      <TemporaryPasswordDialog
        target={{
          userId: 'target-1',
          organizationId: 'org-1',
          displayName: 'Emilio Becerra',
          email: 'emilio@example.com',
        }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Generar contraseña temporal/i }));

    await waitFor(() => {
      expect(screen.getByText('Ab3!-Cd4@-Ef5#')).toBeInTheDocument();
    });
    expect(invokeMock).toHaveBeenCalledWith('admin-temporary-password', {
      body: { organization_id: 'org-1', target_user_id: 'target-1' },
    });
  });
});

describe('ForcePasswordChange', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    signInWithPasswordMock.mockReset();
    signOutMock.mockReset();
  });

  it('calls complete-password-change and re-authenticates with the new password', async () => {
    invokeMock.mockResolvedValueOnce({ data: { ok: true }, error: null });
    signInWithPasswordMock.mockResolvedValueOnce({ data: { session: {} }, error: null });

    render(<ForcePasswordChange />);

    fireEvent.change(screen.getByLabelText(/^Nueva contraseña$/i), { target: { value: 'MiClaveSegura2026!' } });
    fireEvent.change(screen.getByLabelText(/Confirmar nueva contraseña/i), { target: { value: 'MiClaveSegura2026!' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar contraseña y continuar/i }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('complete-password-change', {
        body: { new_password: 'MiClaveSegura2026!' },
      });
    });
    expect(signInWithPasswordMock).toHaveBeenCalledWith({
      email: 'emilio@example.com',
      password: 'MiClaveSegura2026!',
    });
  });
});