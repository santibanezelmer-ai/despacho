import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), insert: vi.fn(), created: vi.fn(), error: vi.fn(), success: vi.fn(),
  user: { id: 'user-1', email: 'persona@bomberos.cl', user_metadata: { full_name: 'Ana' } },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, signOut: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: mocks.success } }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({
    select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: mocks.fetch }) }) }) }),
    insert: (...args: unknown[]) => {
      mocks.insert(...args);
      return { select: () => ({ maybeSingle: mocks.created }) };
    },
  }) },
}));

import PendingApproval from '@/pages/PendingApproval';

const key = 'operix.pendingOrgRequest';
const draft = { email: 'persona@bomberos.cl', orgName: 'Nueva postulación', name: 'Ana' };
const historical = { id: 'old', organization_name: 'Solicitud anterior', status: 'rejected' };

describe('consumo de postulaciones guardadas tras iniciar sesión', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem(key, JSON.stringify(draft));
    mocks.fetch.mockResolvedValue({ data: historical, error: null });
    mocks.created.mockResolvedValue({ data: { id: 'new', organization_name: draft.orgName, status: 'pending' }, error: null });
  });
  afterEach(cleanup);

  it('envía una nueva postulación después del rechazo y conserva el historial sin actualizarlo', async () => {
    render(<PendingApproval />);
    await screen.findByText('Nueva postulación');
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', applicant_email: draft.email, organization_name: draft.orgName }));
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('envía la primera solicitud si no hay historial', async () => {
    mocks.fetch.mockResolvedValue({ data: null, error: null });
    render(<PendingApproval />);
    await screen.findByText('Nueva postulación');
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it.each(['pending', 'approved'])('no duplica una solicitud %s existente', async status => {
    mocks.fetch.mockResolvedValue({ data: { ...historical, status }, error: null });
    render(<PendingApproval />);
    await screen.findByText('Solicitud anterior');
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(JSON.stringify(draft));
  });

  it('otra cuenta no consume ni muestra los datos del borrador', async () => {
    localStorage.setItem(key, JSON.stringify({ ...draft, email: 'otra@bomberos.cl' }));
    render(<PendingApproval />);
    await screen.findByText('Rechazada');
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(screen.queryByText('Nueva postulación')).not.toBeInTheDocument();
    expect(localStorage.getItem(key)).not.toBeNull();
  });

  it('mantiene el rechazo sin nueva postulación guardada', async () => {
    localStorage.removeItem(key);
    render(<PendingApproval />);
    await screen.findByText('Rechazada');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('conserva el borrador si el envío falla y permite reintentar al volver a entrar', async () => {
    mocks.created.mockResolvedValueOnce({ data: null, error: { code: 'network_error' } });
    const view = render(<PendingApproval />);
    await screen.findByText('Rechazada');
    expect(localStorage.getItem(key)).toBe(JSON.stringify(draft));
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('Conservamos los datos'));
    view.unmount();
    render(<PendingApproval />);
    await screen.findByText('Nueva postulación');
    expect(mocks.insert).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('no inserta cuando no pudo comprobar las solicitudes existentes', async () => {
    mocks.fetch.mockResolvedValue({ data: null, error: { code: 'network_error' } });
    render(<PendingApproval />);
    await screen.findByText('Sin organización asignada');
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).not.toBeNull();
  });
});