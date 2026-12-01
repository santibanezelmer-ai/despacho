/**
 * Operix Academy — motor de práctica 100% en memoria.
 * No importa Supabase, servicios, hooks ni notificaciones: no puede escribir datos reales.
 */
export type SimVehicleStatus = 'asignado' | '6-0' | '6-3' | '6-7' | '6-9' | '6-8' | '6-10';
export const SIM_STATUS_ORDER: SimVehicleStatus[] = ['asignado', '6-0', '6-3', '6-7', '6-9', '6-8'];

export interface SimVehicleRef { vehicleId: string; code: string; status: SimVehicleStatus; dispatched: boolean; times: Partial<Record<SimVehicleStatus, number>>; }
export interface SimEmergency {
  id: string; folio: string; keyCode: string; keyName: string; color: string;
  address: string; lat: number | null; lng: number | null;
  reference?: string; callerName?: string; callerPhone?: string; observations?: string;
  createdAt: number; closedAt: number | null; vehicles: SimVehicleRef[]; log: { at: number; text: string }[];
  flags?: Partial<Record<SimFlag, boolean>>; controlledAt?: number | null;
  returns?: SimReturn[];
}
export type SimFlag = '10-12' | 'DECL' | '1-0' | '1-2' | '6-16';
export const SIM_FLAGS: SimFlag[] = ['10-12', 'DECL', '1-0', '1-2', '6-16'];
export interface SimReturn { vehicleId: string; odometer: number | null; driver: string; officer: string; }
/** Valida el cierre igual que la consola real: km obligatorio para móviles que salieron;
 * conductor y oficial obligatorios salvo 6-16 (falsa alarma) o móvil que nunca salió. Devuelve mensaje de error o null. */
export function validateReturns(e: SimEmergency, returns: SimReturn[]): string | null {
  const falseAlarm = !!e.flags?.['6-16'];
  for (const v of e.vehicles.filter(x => x.dispatched)) {
    const r = returns.find(x => x.vehicleId === v.vehicleId);
    if (!r || r.odometer == null || !Number.isFinite(r.odometer) || r.odometer <= 0) return `Ingresa el kilometraje de retorno de ${v.code}`;
    if (!falseAlarm && (!r.driver.trim() || !r.officer.trim())) return `Indica conductor y oficial a cargo de ${v.code}`;
  }
  return null;
}
export interface AcademyState { seq: number; emergencies: SimEmergency[]; }
export const initialAcademyState: AcademyState = { seq: 0, emergencies: [] };

export type AcademyAction =
  | { type: 'create'; keyCode: string; keyName: string; color: string; address: string; lat: number | null; lng: number | null; vehicles: { id: string; code: string }[]; now: number; reference?: string; callerName?: string; callerPhone?: string; observations?: string }
  | { type: 'status'; emergencyId: string; vehicleId: string; status: SimVehicleStatus; now: number }
  | { type: 'finalize'; emergencyId: string; now: number; returns?: SimReturn[] }
  | { type: 'flag'; emergencyId: string; flag: SimFlag; now: number }
  | { type: 'controlled'; emergencyId: string; now: number }
  | { type: 'addVehicles'; emergencyId: string; vehicles: { id: string; code: string }[]; now: number }
  | { type: 'note'; emergencyId: string; text: string; now: number }
  | { type: 'reset' };

export const busyVehicleIds = (s: AcademyState) => new Set(
  s.emergencies.filter(e => !e.closedAt).flatMap(e => e.vehicles.filter(v => v.status !== '6-10' && v.status !== '6-9').map(v => v.vehicleId)),
);

export function canFinalize(e: SimEmergency) { return e.vehicles.every(v => v.status === '6-10' || !v.dispatched); }

export function academyReducer(s: AcademyState, a: AcademyAction): AcademyState {
  switch (a.type) {
    case 'reset': return initialAcademyState;
    case 'create': {
      if (!a.address.trim()) throw new Error('Ingresa la dirección');
      if (a.vehicles.length === 0) throw new Error('Selecciona al menos un móvil');
      const busy = busyVehicleIds(s);
      if (a.vehicles.some(v => busy.has(v.id))) throw new Error('Un móvil ya está ocupado en otra emergencia de práctica');
      // 6-9: cierra participación previa (reasignación) sin borrar historial
      const emergencies = s.emergencies.map(e => e.closedAt ? e : ({ ...e, vehicles: e.vehicles.map(v => a.vehicles.some(n => n.id === v.vehicleId) && v.status === '6-9' ? { ...v, status: '6-10' as const, times: { ...v.times, '6-10': a.now } } : v) }));
      const seq = s.seq + 1;
      const em: SimEmergency = {
        id: `sim-${seq}`, folio: `SIM-${String(seq).padStart(4, '0')}`, keyCode: a.keyCode, keyName: a.keyName, color: a.color,
        address: a.address.trim(), reference: a.reference?.trim() || undefined, callerName: a.callerName?.trim() || undefined, callerPhone: a.callerPhone?.trim() || undefined, observations: a.observations?.trim() || undefined, lat: a.lat, lng: a.lng, createdAt: a.now, closedAt: null,
        vehicles: a.vehicles.map(v => ({ vehicleId: v.id, code: v.code, status: 'asignado', dispatched: false, times: { asignado: a.now } })),
        log: [{ at: a.now, text: `Despacho de práctica ${a.keyCode} con ${a.vehicles.map(v => v.code).join(', ')}` }],
      };
      return { seq, emergencies: [em, ...emergencies] };
    }
    case 'status': return { ...s, emergencies: s.emergencies.map(e => {
      if (e.id !== a.emergencyId || e.closedAt) return e;
      const v0 = e.vehicles.find(v => v.vehicleId === a.vehicleId);
      if (!v0) return e;
      return { ...e,
        vehicles: e.vehicles.map(v => v.vehicleId === a.vehicleId ? { ...v, status: a.status, dispatched: v.dispatched || (a.status !== 'asignado' && a.status !== '6-10'), times: { ...v.times, [a.status]: a.now } } : v),
        log: [...e.log, { at: a.now, text: `${v0.code} → ${a.status === 'asignado' ? 'ASIG' : a.status}` }] };
    }) };
    case 'finalize': return { ...s, emergencies: s.emergencies.map(e => {
      if (e.id !== a.emergencyId || e.closedAt) return e;
      if (!canFinalize(e)) throw new Error('Todos los móviles despachados deben marcar 6-10 antes de finalizar');
      const err = validateReturns(e, a.returns ?? []);
      if (err) throw new Error(err);
      return { ...e, closedAt: a.now, returns: a.returns ?? [], vehicles: e.vehicles.map(v => v.dispatched ? v : { ...v, status: '6-10' }), log: [...e.log, { at: a.now, text: 'Emergencia de práctica finalizada' }] };
    }) };
    case 'flag': return mapOpen(s, a.emergencyId, e => {
      const on = !e.flags?.[a.flag];
      return { ...e, flags: { ...e.flags, [a.flag]: on }, log: [...e.log, { at: a.now, text: `${a.flag} ${on ? 'activado' : 'desactivado'}` }] };
    });
    case 'controlled': return mapOpen(s, a.emergencyId, e => e.controlledAt ? e : ({ ...e, controlledAt: a.now, log: [...e.log, { at: a.now, text: 'Emergencia controlada (6-7)' }] }));
    case 'note': {
      if (!a.text.trim()) throw new Error('Escribe el pre-informe');
      return mapOpen(s, a.emergencyId, e => ({ ...e, log: [...e.log, { at: a.now, text: `Pre-informe: ${a.text.trim()}` }] }));
    }
    case 'addVehicles': {
      if (a.vehicles.length === 0) throw new Error('Selecciona al menos un móvil');
      const busy = busyVehicleIds(s);
      if (a.vehicles.some(v => busy.has(v.id))) throw new Error('Un móvil ya está ocupado en otra emergencia de práctica');
      const released = s.emergencies.map(e => e.closedAt || e.id === a.emergencyId ? e : ({ ...e, vehicles: e.vehicles.map(v => a.vehicles.some(n => n.id === v.vehicleId) && v.status === '6-9' ? { ...v, status: '6-10' as const, times: { ...v.times, '6-10': a.now } } : v) }));
      return mapOpen({ ...s, emergencies: released }, a.emergencyId, e => {
        const fresh = a.vehicles.filter(n => !e.vehicles.some(v => v.vehicleId === n.id && v.status !== '6-10'));
        return { ...e, vehicles: [...e.vehicles.filter(v => !fresh.some(n => n.id === v.vehicleId)), ...fresh.map(v => ({ vehicleId: v.id, code: v.code, status: 'asignado' as const, dispatched: false, times: { asignado: a.now } }))],
          log: [...e.log, { at: a.now, text: `Móviles adicionales: ${fresh.map(v => v.code).join(', ')}` }] };
      });
    }
  }
}

function mapOpen(s: AcademyState, id: string, f: (e: SimEmergency) => SimEmergency): AcademyState {
  return { ...s, emergencies: s.emergencies.map(e => e.id === id && !e.closedAt ? f(e) : e) };
}
