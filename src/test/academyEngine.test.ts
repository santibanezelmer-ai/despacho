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
