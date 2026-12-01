import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import AcademyOverlay from '@/components/academy/AcademyOverlay';

vi.mock('@/hooks/useVehicles', () => ({ useVehicles: () => ({ data: [{ id: 'v1', code: 'B-1' }] }) }));
vi.mock('@/hooks/useEmergencies', () => ({ useActiveEmergencies: () => ({ data: [] }) }));
vi.mock('@/hooks/useHydrantsData', () => ({ useHydrants: () => ({ data: [] }) }));
vi.mock('@/hooks/useStations', () => ({ useStations: () => [] }));
vi.mock('@/hooks/useOperationalSectors', () => ({ useOperationalSectors: () => ({ data: [] }) }));
vi.mock('@/hooks/useOrganizationLandmarks', () => ({ useOrganizationLandmarks: () => ({ data: [] }) }));
vi.mock('@/components/map/LeafletMapCanvas', () => ({ default: () => null }));
vi.mock('@/components/dispatch/SystemClock', () => ({ default: () => null }));
vi.mock('@/components/dispatch/VehicleAvailabilityPicker', () => ({ default: () => null }));
vi.mock('@/components/dispatch/EmergencyKeyGrid', () => ({
  default: ({ onSelectKey }: any) => <button onClick={() => onSelectKey({ code: '10-9', name: 'Otros servicios', color: 'red' })}>Crear práctica</button>,
}));
vi.mock('@/components/academy/AcademyDispatchWindow', () => ({
  default: ({ onConfirm }: any) => <button onClick={() => onConfirm({ address: 'Calle de práctica', lat: null, lng: null, vehicleIds: ['v1'] })}>Confirmar práctica</button>,
}));

afterEach(cleanup);

function createPractice() {
  const onClose = vi.fn();
  render(<AcademyOverlay onClose={onClose} />);
  fireEvent.click(screen.getByRole('button', { name: 'Crear práctica' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar práctica' }));
  return onClose;
}

describe('Escape dentro de Academy', () => {
  it('cierra Finalizar sin salir ni perder emergencia, bitácora o kilometraje pendiente', () => {
    const onClose = createPractice();
    fireEvent.click(screen.getByRole('button', { name: /B-1 ASIG/ }));
    fireEvent.click(screen.getByRole('button', { name: /^6-0/ }));
    // El menú permanece abierto al seleccionar una clave.
    fireEvent.click(screen.getByRole('button', { name: /^6-10/ }));
    fireEvent.keyDown(screen.getByRole('button', { name: /^6-10/ }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    fireEvent.change(screen.getByPlaceholderText('Novedades del lugar...'), { target: { value: 'Prueba en curso' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pre-informe' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    // Abrir el diálogo no mueve el foco del botón Finalizar: también debe consumir Escape.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Finalizar' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Finalizar emergencia de práctica' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    const km = screen.getByRole('spinbutton', { name: 'Km retorno B-1' });
    fireEvent.change(km, { target: { value: '17080' } });
    fireEvent.keyDown(km, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Finalizar emergencia de práctica' })).not.toBeInTheDocument();
    expect(screen.getByText('SIM-0001')).toBeInTheDocument();
    expect(screen.getByText(/Pre-informe: Prueba en curso/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(screen.getByRole('spinbutton', { name: 'Km retorno B-1' })).toHaveValue(17080);
  });

  it('cierra el menú de claves sin salir; un segundo Escape sin diálogo permite salir', () => {
    const onClose = createPractice();
    const trigger = screen.getByRole('button', { name: /B-1 ASIG/ });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('button', { name: /^6-0/ }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^6-0/ })).not.toBeInTheDocument();
    expect(screen.getByText('SIM-0001')).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('respeta Escape ya atendido por un control interno y conserva el cierre de la ventana de despacho', () => {
    const onClose = vi.fn();
    render(<AcademyOverlay onClose={onClose} />);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Crear práctica' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Confirmar práctica' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(within(screen.getByRole('dialog', { name: 'Operix Academy' })).queryByRole('button', { name: 'Confirmar práctica' })).not.toBeInTheDocument();
  });
});