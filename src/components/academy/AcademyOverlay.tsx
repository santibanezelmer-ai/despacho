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
import { academyReducer, initialAcademyState, busyVehicleIds, type AcademyAction } from '@/lib/academy/engine';
import AcademyEmergencyCard from './AcademyEmergencyCard';
import SystemClock from '@/components/dispatch/SystemClock';
import type { VehicleAvailability } from '@/lib/vehicleAvailability';
import { useHydrants } from '@/hooks/useHydrantsData';
import { useStations } from '@/hooks/useStations';
import { useOperationalSectors } from '@/hooks/useOperationalSectors';
import { useOrganizationLandmarks } from '@/hooks/useOrganizationLandmarks';
import { isHydrantStatus, parseHydrantOutlets } from '@/lib/hydrants';
import type { MapHydrant } from '@/components/map/LeafletMapCanvas';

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
    const h = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (key) setKey(null); else onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose, key]);

  const busy = useMemo(() => busyVehicleIds(state), [state]);
  const open = state.emergencies.filter(e => !e.closedAt);

  const allVehicles = ((vehicles as any[]) ?? []);
  const vehicleItems: VehicleAvailability[] = useMemo(() => allVehicles.map(v => {
    const out = v.status === 'fuera_de_servicio';
    const b = busy.has(v.id);
    return { id: v.id, code: v.code, type: v.type ?? '', assignable: !out && !b,
      kind: out ? 'no_operativo' : b ? 'bloqueado' : 'cuartel',
      label: out ? 'Fuera de servicio' : b ? 'En otra práctica' : 'En cuartel', assignment: null } as VehicleAvailability;
  }), [allVehicles, busy]);
  const availableCount = vehicleItems.filter(v => v.assignable).length;
  // Capas del mapa: solo lectura de datos reales (sin acciones de edición).
  const { data: hydrants } = useHydrants();
  const stations = useStations();
  const { data: orgSectors } = useOperationalSectors();
  const { data: landmarks = [] } = useOrganizationLandmarks();
  const [layers, setLayers] = useState({ stations: true, hydrants: false, sectors: false, quadrants: false });
  const mapHydrants = useMemo<MapHydrant[]>(() => ((hydrants as any[]) ?? []).map(h => ({ id: h.id, latitude: h.latitude, longitude: h.longitude, name: h.name ?? 'Grifo', type: h.type, description: h.description,
    isOwn: false, number: h.hydrant_number, status: isHydrantStatus(h.status) ? h.status : 'sin_informacion', outlets: parseHydrantOutlets(h.outlets),
    flowLpm: h.flow_lpm, pressureBar: h.pressure_bar, location: h.name, lastInspection: h.last_inspection, observations: h.observations, pipeDiameterMm: null, year: null })), [hydrants]);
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

        {key && <AcademyDispatchWindow emergencyKey={key} items={vehicleItems} initialCoords={coords} onCancel={() => setKey(null)} onConfirm={submit} />}
        <div className="flex-1 overflow-auto p-4">
          {tab === 'despacho' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="console-panel p-3"><p className="text-[11px] uppercase text-muted-foreground">Hora</p><SystemClock /></div>
                <Help text="Móviles reales que en la práctica no están ocupados ni fuera de servicio."><div className="console-panel p-3"><p className="text-[11px] uppercase text-muted-foreground">Móviles Disponibles</p><p className="text-xl font-bold">{availableCount}</p></div></Help>
                <div className="console-panel p-3"><p className="text-[11px] uppercase text-muted-foreground">Emergencias de práctica</p><p className="text-xl font-bold">{open.length}</p></div>
                <div className="console-panel p-3"><p className="text-[11px] uppercase text-muted-foreground">Finalizadas</p><p className="text-xl font-bold">{state.emergencies.length - open.length}</p></div>
              </div>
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
              {open.map(e => <AcademyEmergencyCard key={e.id} e={e} dispatch={rawDispatch} vehicleItems={vehicleItems} />)}
              {state.emergencies.some(e => e.closedAt) && <p className="text-xs text-muted-foreground">Finalizadas en esta sesión: {state.emergencies.filter(e => e.closedAt).map(e => e.folio).join(', ')}</p>}
            </div>
          )}

          {tab === 'mapa' && (
            <div className="relative h-[calc(100vh-180px)] min-h-[400px] overflow-hidden rounded-md border border-border">
              <div className="absolute left-3 top-3 z-[1000] flex flex-wrap gap-1.5" role="group" aria-label="Capas">
                {([['stations', 'Cuarteles'], ['hydrants', 'Grifos'], ['sectors', 'Sectores'], ['quadrants', 'Cuadrantes']] as const).map(([k, l]) => (
                  <Help key={k} text={`Muestra u oculta ${l.toLowerCase()} reales de la organización (solo lectura).`}>
                    <Button size="sm" variant={layers[k] ? 'default' : 'secondary'} aria-pressed={layers[k]} className="h-7 text-xs shadow" onClick={() => setLayers(x => ({ ...x, [k]: !x[k] }))}>{l}</Button>
                  </Help>
                ))}
              </div>
              <LeafletMapCanvas emergencies={mapEmergencies} hydrants={mapHydrants} stations={stations} showStations={layers.stations} showVehicles={false}
                showEmergencies showHydrants={layers.hydrants} showQuadrants={layers.quadrants} orgSectors={layers.sectors ? orgSectors : undefined} landmarks={landmarks} clickMode
                onCompatibilityModeChange={() => {}} onMapClick={(ll) => { setCoords(ll); toast.info('Ubicación fijada para el próximo despacho de práctica'); }} />
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
