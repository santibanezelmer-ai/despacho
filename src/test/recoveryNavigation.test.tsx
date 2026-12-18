import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
let authEvent: (event: string) => void;
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: {
  onAuthStateChange: vi.fn((callback) => {
    authEvent = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  }),
} } }));
import RecoveryNavigation, { isRecoveryLocation } from '@/RecoveryNavigation';
function Destination() {
  const l = useLocation();
  const navigate = useNavigate();
  return <><div data-testid="destination">{l.pathname + l.search + l.hash}</div><button onClick={() => navigate('/')}>Finalizar</button></>;
}
function open(url: string) {
  render(<MemoryRouter initialEntries={[url]}><RecoveryNavigation><Destination /></RecoveryNavigation></MemoryRouter>);
}
describe('recovery navigation', () => {
  it('rescues a recovery fragment from the landing without dropping its parameters', async () => {
    open('/?keep=1#type=recovery&access_token=test-only');
    expect(await screen.findByTestId('destination')).toHaveTextContent('/reset-password?keep=1#type=recovery&access_token=test-only');
  });
  it('handles PASSWORD_RECOVERY after the client has consumed the fragment', async () => {
    open('/');
    act(() => authEvent('PASSWORD_RECOVERY'));
    expect(await screen.findByTestId('destination')).toHaveTextContent('/reset-password');
  });
  it('preserves an explicit recovery code from any route', async () => {
    open('/voluntario?type=recovery&code=test-code');
    expect(await screen.findByTestId('destination')).toHaveTextContent('/reset-password?type=recovery&code=test-code');
  });
  it('never interprets other auth links as recovery', () => {
    expect(isRecoveryLocation('?code=invite', '#type=signup')).toBe(false);
    open('/');
    act(() => authEvent('SIGNED_IN'));
    expect(screen.getByTestId('destination').textContent).toBe('/');
  });
  it('does not redirect an existing recovery page', () => {
    open('/reset-password#type=recovery');
    expect(screen.getByTestId('destination')).toHaveTextContent('/reset-password#type=recovery');
  });
  it('allows leaving the form after recovery completes', async () => {
    open('/');
    act(() => authEvent('PASSWORD_RECOVERY'));
    expect(await screen.findByTestId('destination')).toHaveTextContent('/reset-password');
    act(() => screen.getByRole('button', { name: 'Finalizar' }).click());
    expect(screen.getByTestId('destination').textContent).toBe('/');
  });
});