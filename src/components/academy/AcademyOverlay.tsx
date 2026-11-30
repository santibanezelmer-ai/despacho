/**
 * Operix Academy: overlay sobre la consola real (que sigue montada).
 * Solo LECTURA de datos reales (claves, móviles, emergencias reales para la alerta prioritaria).
 * Toda acción de práctica va al motor en memoria `academyReducer`; ningún servicio de escritura se importa aquí.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Gamepad2, X, Siren, Map as MapIcon, ListChecks, HelpCircle, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import EmergencyKeyGrid from '@/components/dispatch/EmergencyKeyGrid';
import LeafletMapCanvas from '@/components/map/LeafletMapCanvas';
import { useVehicles } from '@/hooks/useVehicles';
import { useActiveEmergencies } from '@/hooks/useEmergencies';
import type { EmergencyKeyRow } from '@/hooks/useEmergencyKeys';
import { Button } from '@/components/ui/button';
import AcademyDispatchWindow, { type AcademyDispatchData } from './AcademyDispatchWindow';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { academyReducer, initialAcademyState, busyVehicleIds, canFinalize, SIM_STATUS_ORDER, type AcademyAction, type SimVehicleStatus } from '@/lib/academy/engine';

const STATUS_HELP: Record<SimVehicleStatus, string> = {
  asignado: 'ASIG: móvil asignado, aún en cuartel. Si no sale, se libera sin exigir conductor ni oficial.',
  '6-0': '6-0: el móvil sale al llamado. Desde aquí cuenta como despachado y deberá retornar con 6-10.',
  '6-3': '6-3: llegada al lugar. Se usa para calcular el tiempo de respuesta.',
  '6-7': '6-7: emergencia controlada.',
  '6-9': '6-9: se retira del lugar. Puede reasignarse a otro llamado antes de llegar a cuartel.',
  '6-8': '6-8: disponible en el lugar, a la espera de órdenes.',
  '6-10': '6-10: en cuartel. En la consola real aquí se registra el odómetro de retorno.',
};

function Help({ text, children }: { text: string; children: React.ReactNode }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent className="max-w-xs text-xs">{text}</TooltipContent></Tooltip>;
}

type Tab = 'despacho' | 'activas' | 'mapa';

export default function AcademyOverlay({ onClose }: { onClose: () => void }) {
  const [state, rawDispatch] = useReducer((s: typeof initialAcademyState, a: AcademyAction) => {
    try { return academyReducer(s, a); } catch (e: any) { queueMicrotask(() => toast.error(`Academy: ${e.message}`)); return s; }
  }, initialAcademyState);
  const [tab, setTab] = useState<Tab>('despacho');
  const [key, setKey] = useState<EmergencyKeyRow | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const { data: vehicles } = useVehicles();
  const { data: realActive } = useActiveEmergencies();
  const realCount = (realActive as any[] | undefined)?.length ?? 0;
  const prevReal = useRef<number | null>(null);
  const [realAlert, setRealAlert] = useState(false);

  useEffect(() => {
    if (prevReal.current !== null && realCount > prevReal.current) setRealAlert(true);
    prevReal.current = realCount;
  }, [realCount]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (key) setKey(null); else onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose, key]);

  const busy = useMemo(() => busyVehicleIds(state), [state]);
  const open = state.emergencies.filter(e => !e.closedAt);

  const allVehicles = ((vehicles as any[]) ?? []);
  const submit = (d: AcademyDispatchData) => {
    if (!key) return false;
    rawDispatch({ type: 'create', keyCode: key.code, keyName: key.name, color: key.color, address: d.address, lat: d.lat, lng: d.lng,
      reference: d.reference, callerName: d.callerName, callerPhone: d.callerPhone, observations: d.observations,
      vehicles: d.vehicleIds.map(id => ({ id, code: allVehicles.find(v => v.id === id)?.code ?? id })), now: Date.now() });
    toast.success('Despacho de práctica creado (no afecta datos reales)');
    setKey(null); setCoords(null); setTab('activas');
    return true;
  };

  const mapEmergencies = open.filter(e => e.lat != null).map(e => ({ id: e.id, latitude: e.lat!, longitude: e.lng!, code: e.keyCode, name: e.keyName, folio: e.folio,
    address: e.address, statusLabel: 'Práctica', statusColor: e.color, color: e.color, vehicleCodes: e.vehicles.map(v => v.code) }));

  const tabs: { id: Tab; label: string; icon: any; help: string }[] = [
    { id: 'despacho', label: 'Consola de Despacho', icon: Siren, help: 'Practica crear un despacho: clave, dirección y móviles. Igual que la consola real, no se puede despachar sin móviles.' },
    { id: 'activas', label: `Emergencias Activas (${open.length})`, icon: ListChecks, help: 'Practica cambiar claves de cada móvil y finalizar emergencias.' },
    { id: 'mapa', label: 'Mapa Operativo', icon: MapIcon, help: 'Ve tus emergencias de práctica en el mapa. Haz clic para fijar la ubicación del próximo despacho.' },
  ];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="fixed inset-0 z-[60] flex flex-col bg-background text-foreground ring-4 ring-inset ring-warning" role="dialog" aria-label="Operix Academy">
        <div className="flex items-center justify-between gap-3 bg-warning px-4 py-2 text-warning-foreground">
          <div className="flex items-center gap-2 font-bold"><Gamepad2 className="h-5 w-5" /> OPERIX ACADEMY · MODO SIMULACIÓN — nada de lo que hagas aquí afecta la operación real</div>
          <Button size="sm" variant="secondary" onClick={onClose}><X className="mr-1 h-4 w-4" /> Volver a la consola real (Esc)</Button>
        </div>
        {realAlert && (
          <div className="flex items-center justify-between bg-emergency px-4 py-2 text-emergency-foreground font-semibold animate-pulse">
            <span className="flex items-center gap-2"><AlertTriangle className="h-5 w-5" /> EMERGENCIA REAL NUEVA — atiéndela en la consola real</span>
            <Button size="sm" variant="secondary" onClick={onClose}>Ir a la consola real</Button>
          </div>
        )}
        <div className="flex gap-2 border-b border-border px-4 py-2">
          {tabs.map(t => (
            <Help key={t.id} text={t.help}>
              <Button size="sm" variant={tab === t.id ? 'default' : 'outline'} onClick={() => setTab(t.id)}><t.icon className="mr-1.5 h-4 w-4" />{t.label}</Button>
            </Help>
          ))}
          <Help text="Borra todas tus emergencias de práctica. Solo existen en esta pantalla y se pierden al salir o recargar.">
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => rawDispatch({ type: 'reset' })}>Reiniciar práctica</Button>
          </Help>
        </div>

        {key && <AcademyDispatchWindow emergencyKey={key} vehicles={allVehicles} busy={busy} initialCoords={coords} onCancel={() => setKey(null)} onConfirm={submit} />}
        <div className="flex-1 overflow-auto p-4">
          {tab === 'despacho' && (
            <div className="space-y-4">
              <div className="console-panel p-4">
                <h2 className="mb-1 text-sm font-semibold flex items-center gap-2">Claves de Despacho <Help text="Presiona una clave para abrir la ventana de despacho, igual que en la consola real. Aquí no suenan tonos ni se avisa a voluntarios."><HelpCircle className="h-4 w-4 text-muted-foreground" /></Help></h2>
                <EmergencyKeyGrid onSelectKey={setKey} />
              </div>
              {coords && <p className="text-xs text-muted-foreground">Punto del mapa listo para el próximo despacho: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}</p>}
            </div>
          )}

          {tab === 'activas' && (
            <div className="space-y-3">
              {open.length === 0 && <p className="text-sm text-muted-foreground">No hay emergencias de práctica activas. Crea una en Consola de Despacho.</p>}
              {open.map(e => (
                <div key={e.id} className="console-panel p-4 space-y-3" style={{ borderLeft: `4px solid ${e.color}` }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><span className="font-mono text-xs text-warning">{e.folio}</span> <b>{e.keyCode} — {e.keyName}</b><p className="text-xs text-muted-foreground">{e.address}</p></div>
                    <Help text="Cierra la emergencia. Igual que en la real: todo móvil que salió (6-0 o más) debe marcar 6-10; los que quedaron en ASIG se liberan sin exigir conductor ni oficial.">
                      <Button size="sm" variant={canFinalize(e) ? 'default' : 'outline'} onClick={() => rawDispatch({ type: 'finalize', emergencyId: e.id, now: Date.now() })}>Finalizar</Button>
                    </Help>
                  </div>
                  {e.vehicles.map(v => (
                    <div key={v.vehicleId} className="flex flex-wrap items-center gap-1.5">
                      <span className="w-16 font-semibold">{v.code}</span>
                      {[...SIM_STATUS_ORDER, '6-10' as const].map(st => (
                        <Help key={st} text={STATUS_HELP[st]}>
                          <Button size="sm" className="h-7 px-2 text-xs" variant={v.status === st ? 'default' : 'outline'} disabled={v.status === '6-10'}
                            onClick={() => rawDispatch({ type: 'status', emergencyId: e.id, vehicleId: v.vehicleId, status: st, now: Date.now() })}>{st === 'asignado' ? 'ASIG' : st}</Button>
                        </Help>
                      ))}
                    </div>
                  ))}
                  <details className="text-xs text-muted-foreground"><summary>Bitácora de práctica</summary>
                    {e.log.map((l, i) => <div key={i}>{new Date(l.at).toLocaleTimeString()} · {l.text}</div>)}
                  </details>
                </div>
              ))}
              {state.emergencies.some(e => e.closedAt) && <p className="text-xs text-muted-foreground">Finalizadas en esta sesión: {state.emergencies.filter(e => e.closedAt).map(e => e.folio).join(', ')}</p>}
            </div>
          )}

          {tab === 'mapa' && (
            <div className="h-[calc(100vh-180px)] min-h-[400px] overflow-hidden rounded-md border border-border">
              <LeafletMapCanvas emergencies={mapEmergencies} hydrants={[]} showEmergencies showHydrants={false} clickMode
                onCompatibilityModeChange={() => {}} onMapClick={(ll) => { setCoords(ll); toast.info('Ubicación fijada para el próximo despacho de práctica'); }} />
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
