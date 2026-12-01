import { describe, it, expect } from 'vitest';
import { academyReducer, initialAcademyState as S0, canFinalize } from '@/lib/academy/engine';
import { readFileSync } from 'fs';

const create = (s = S0, ids = ['a']) => academyReducer(s, { type: 'create', keyCode: '10-0', keyName: 'Fuego', color: '#f00', address: 'X', lat: null, lng: null, vehicles: ids.map(id => ({ id, code: id.toUpperCase() })), now: 1 });

describe('Academy engine', () => {
  it('no permite despachar sin dirección', () => { expect(() => academyReducer(S0, { type: 'create', keyCode: '10-0', keyName: 'F', color: '#f00', address: '  ', lat: null, lng: null, vehicles: [{ id: 'a', code: 'A' }], now: 1 })).toThrow(); });
  it('no permite despachar sin móviles', () => { expect(() => create(S0, [])).toThrow(); });
  it('usa folio SIM- y estado inicial asignado', () => {
    const s = create(); expect(s.emergencies[0].folio).toBe('SIM-0001'); expect(s.emergencies[0].vehicles[0].status).toBe('asignado');
  });
  it('bloquea móvil ocupado y permite reasignar en 6-9', () => {
    let s = create(); expect(() => create(s)).toThrow();
    s = academyReducer(s, { type: 'status', emergencyId: 'sim-1', vehicleId: 'a', status: '6-9', now: 2 });
    s = create(s); expect(s.emergencies[1].vehicles[0].status).toBe('6-10');
  });
  it('exige 6-10 de móviles despachados para finalizar; no despachados quedan eximidos', () => {
    let s = create();
    expect(canFinalize(s.emergencies[0])).toBe(true);
    s = academyReducer(s, { type: 'status', emergencyId: 'sim-1', vehicleId: 'a', status: '6-0', now: 2 });
    expect(() => academyReducer(s, { type: 'finalize', emergencyId: 'sim-1', now: 3 })).toThrow();
  });
  it('el motor no importa servicios reales', () => {
    const src = readFileSync('src/lib/academy/engine.ts', 'utf8');
    expect(src).not.toMatch(/^import/m);
  });
});

describe('Academy cierre y acciones', () => {
  const out = (s: any) => academyReducer(s, { type: 'status', emergencyId: 'sim-1', vehicleId: 'a', status: '6-0', now: 2 });
  const back = (s: any) => academyReducer(s, { type: 'status', emergencyId: 'sim-1', vehicleId: 'a', status: '6-10', now: 3 });
  it('exige km de retorno y tripulación para móvil que salió', () => {
    const s = back(out(create()));
    expect(() => academyReducer(s, { type: 'finalize', emergencyId: 'sim-1', now: 4, returns: [{ vehicleId: 'a', odometer: null, driver: 'J', officer: 'O' }] })).toThrow(/kilometraje/);
    expect(() => academyReducer(s, { type: 'finalize', emergencyId: 'sim-1', now: 4, returns: [{ vehicleId: 'a', odometer: 100, driver: '', officer: '' }] })).toThrow(/conductor/);
    const f = academyReducer(s, { type: 'finalize', emergencyId: 'sim-1', now: 4, returns: [{ vehicleId: 'a', odometer: 100, driver: 'J', officer: 'O' }] });
    expect(f.emergencies[0].closedAt).toBe(4);
  });
  it('6-16 permite cerrar sin conductor ni oficial pero con km', () => {
    let s = back(out(create()));
    s = academyReducer(s, { type: 'flag', emergencyId: 'sim-1', flag: '6-16', now: 3 });
    const f = academyReducer(s, { type: 'finalize', emergencyId: 'sim-1', now: 4, returns: [{ vehicleId: 'a', odometer: 50, driver: '', officer: '' }] });
    expect(f.emergencies[0].closedAt).toBe(4);
  });
  it('móvil en ASIG cierra sin km ni tripulación', () => {
    const f = academyReducer(create(), { type: 'finalize', emergencyId: 'sim-1', now: 4, returns: [] });
    expect(f.emergencies[0].closedAt).toBe(4);
  });
  it('agrega móviles adicionales y bloquea ocupados', () => {
    let s = create(S0, ['a']);
    s = academyReducer(s, { type: 'addVehicles', emergencyId: 'sim-1', vehicles: [{ id: 'b', code: 'B' }], now: 2 });
    expect(s.emergencies[0].vehicles.map(v => v.vehicleId)).toEqual(['a', 'b']);
    expect(() => create(s, ['b'])).toThrow();
  });
});
