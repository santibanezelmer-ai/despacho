/**
 * Tarjeta de emergencia de práctica: replica ActiveEmergencyCard (cronómetro, indicadores, claves por móvil,
 * Controlada 6-7, Más acciones y cierre con km) pero solo emite acciones al motor en memoria.
 */
import { useEffect, useMemo, useState } from 'react';
import { Clock, ChevronDown, MoreHorizontal, CheckCircle2, Flag, Plus, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import VehicleAvailabilityPicker from '@/components/dispatch/VehicleAvailabilityPicker';
import type { VehicleAvailability } from '@/lib/vehicleAvailability';
import { canFinalize, validateReturns, SIM_FLAGS, SIM_STATUS_ORDER, type AcademyAction, type SimEmergency, type SimFlag, type SimReturn, type SimVehicleStatus } from '@/lib/academy/engine';

export const STATUS_HELP: Record<SimVehicleStatus, string> = {
  asignado: 'ASIG: móvil asignado, aún en cuartel. Si no sale, se libera sin exigir conductor ni oficial.',
  '6-0': '6-0: el móvil sale al llamado. Desde aquí cuenta como despachado y deberá retornar con 6-10.',
  '6-3': '6-3: llegada al lugar. Se usa para calcular el tiempo de respuesta.',
  '6-7': '6-7: emergencia controlada.',
  '6-9': '6-9: se retira del lugar. Puede reasignarse a otro llamado antes de llegar a cuartel.',
  '6-8': '6-8: disponible en el lugar, a la espera de órdenes.',
  '6-10': '6-10: en cuartel. Al finalizar se registra el kilometraje de retorno.',
};
const FLAG_HELP: Record<SimFlag, string> = {
  '10-12': '10-12: apoyo de otro cuerpo o institución externa.',
  DECL: 'DECL: la alarma se declara (confirmada).',
  '1-0': '1-0: se solicita o está presente Carabineros.',
  '1-2': '1-2: se solicita o está presente ambulancia.',
  '6-16': '6-16: falsa alarma. Permite cerrar sin conductor ni oficial; el 6-10 sigue siendo obligatorio.',
};

function Help({ text, children }: { text: string; children: React.ReactNode }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent className="max-w-xs text-xs">{text}</TooltipContent></Tooltip>;
}

function elapsed(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
}
const label = (s: SimVehicleStatus) => (s === 'asignado' ? 'ASIG' : s);

export default function AcademyEmergencyCard({ e, dispatch, vehicleItems }: {
  e: SimEmergency;
  dispatch: (a: AcademyAction) => void;
  vehicleItems: VehicleAvailability[];
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const [actions, setActions] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [finalizing, setFinalizing] = useState(false);
  useEffect(() => {
    if (!finalizing) return;
    const dismiss = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || ev.defaultPrevented) return;
      ev.preventDefault();
      ev.stopPropagation();
      setFinalizing(false);
    };
    // Capture before background tooltips and the overlay, even if focus is still on Finalizar.
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [finalizing]);
  const [returns, setReturns] = useState<SimReturn[]>([]);
  const dispatched = e.vehicles.filter(v => v.dispatched);
  const ready = canFinalize(e);

  const openFinalize = () => {
    setReturns(dispatched.map(v => returns.find(r => r.vehicleId === v.vehicleId) ?? { vehicleId: v.vehicleId, odometer: null, driver: '', officer: '' }));
    setFinalizing(true);
  };
  const setR = (id: string, patch: Partial<SimReturn>) => setReturns(rs => rs.map(r => (r.vehicleId === id ? { ...r, ...patch } : r)));
  const returnError = useMemo(() => validateReturns(e, returns), [e, returns]);

  return (
    <div className="console-panel p-4 space-y-3" style={{ borderLeft: `4px solid ${e.color}` }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="font-mono text-xs text-warning">{e.folio}</span>{' '}
          <span className="rounded px-2 py-0.5 text-xs font-mono font-bold text-white" style={{ backgroundColor: e.color }}>{e.keyCode}</span>{' '}
          <b>{e.keyName}</b>
          <p className="text-xs text-muted-foreground">{e.address}{e.reference ? ` · ${e.reference}` : ''}</p>
        </div>
        <Help text="Tiempo transcurrido desde el despacho de práctica.">
          <span className="flex items-center gap-1 font-mono text-lg font-bold tabular-nums"><Clock className="h-4 w-4 text-muted-foreground" />{elapsed(now - e.createdAt)}</span>
        </Help>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {SIM_FLAGS.map(f => (
          <Help key={f} text={FLAG_HELP[f]}>
            <Button size="sm" className="h-6 px-2 text-[11px]" variant={e.flags?.[f] ? 'default' : 'outline'} onClick={() => dispatch({ type: 'flag', emergencyId: e.id, flag: f, now: Date.now() })}>{f}</Button>
          </Help>
        ))}
        {e.controlledAt && <span className="ml-1 rounded bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">Controlada {new Date(e.controlledAt).toLocaleTimeString()}</span>}
      </div>

      <div className="flex flex-wrap gap-2">
        {e.vehicles.map(v => (
          <Popover key={v.vehicleId}>
            <Help text="Abre las claves del móvil. Cada cambio queda en la bitácora de práctica con su hora.">
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="h-8 gap-1" disabled={v.status === '6-10'}>
                  <b>{v.code}</b><span className="rounded bg-muted px-1.5 font-mono text-[11px]">{label(v.status)}</span><ChevronDown className="h-3 w-3" />
                </Button>
              </PopoverTrigger>
            </Help>
            <PopoverContent className="z-[80] w-56 p-1" onEscapeKeyDown={ev => ev.stopPropagation()}>
              {[...SIM_STATUS_ORDER, '6-10' as const].map(st => (
                <button key={st} type="button" title={STATUS_HELP[st]}
                  className={`block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted ${v.status === st ? 'bg-muted font-bold' : ''}`}
                  onClick={() => dispatch({ type: 'status', emergencyId: e.id, vehicleId: v.vehicleId, status: st, now: Date.now() })}>
                  <span className="font-mono font-semibold">{label(st)}</span>
                  <span className="block text-[10px] text-muted-foreground">{STATUS_HELP[st].split(': ')[1]}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Help text="Marca la emergencia como controlada (6-7). Queda registrada la hora; los móviles conservan su clave.">
          <Button size="sm" variant="outline" disabled={!!e.controlledAt} onClick={() => dispatch({ type: 'controlled', emergencyId: e.id, now: Date.now() })}><CheckCircle2 className="mr-1 h-4 w-4" />Controlada (6-7)</Button>
        </Help>
        <Help text="Despachar móviles adicionales, escribir pre-informes y revisar la bitácora.">
          <Button size="sm" variant={actions ? 'secondary' : 'outline'} onClick={() => setActions(a => !a)}><MoreHorizontal className="mr-1 h-4 w-4" />Más acciones</Button>
        </Help>
        <Help text="Cierra la emergencia. Todo móvil que salió debe estar en 6-10 y registrar kilometraje; conductor y oficial son obligatorios salvo 6-16. Los móviles en ASIG se liberan sin exigir nada.">
          <Button size="sm" className="ml-auto" variant={ready ? 'default' : 'outline'} onClick={() => (ready ? openFinalize() : dispatch({ type: 'finalize', emergencyId: e.id, now: Date.now() }))}><Flag className="mr-1 h-4 w-4" />Finalizar</Button>
        </Help>
      </div>

      {actions && (
        <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="flex items-center gap-1 text-xs font-semibold"><Plus className="h-3.5 w-3.5" />Despachar móviles adicionales</p>
            <VehicleAvailabilityPicker items={vehicleItems} selected={extra} onToggle={id => setExtra(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]))} />
            <Button size="sm" disabled={!extra.length} onClick={() => { dispatch({ type: 'addVehicles', emergencyId: e.id, vehicles: extra.map(id => ({ id, code: vehicleItems.find(v => v.id === id)?.code ?? id })), now: Date.now() }); setExtra([]); }}>Agregar a la emergencia</Button>
          </div>
          <div className="space-y-2">
            <p className="flex items-center gap-1 text-xs font-semibold"><FileText className="h-3.5 w-3.5" />Pre-informe</p>
            <Textarea rows={3} value={note} onChange={ev => setNote(ev.target.value)} placeholder="Novedades del lugar..." className="bg-muted/50" spellCheck lang="es-CL" />
            <Button size="sm" variant="outline" onClick={() => { dispatch({ type: 'note', emergencyId: e.id, text: note, now: Date.now() }); setNote(''); }}>Registrar pre-informe</Button>
            <div className="max-h-40 overflow-auto text-xs text-muted-foreground">
              {e.log.map((l, i) => <div key={i}>{new Date(l.at).toLocaleTimeString()} · {l.text}</div>)}
            </div>
          </div>
        </div>
      )}

      {finalizing && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-background/80 backdrop-blur-sm" role="dialog" aria-label="Finalizar emergencia de práctica">
          <div className="console-panel m-4 w-full max-w-xl space-y-3 p-4 ring-2 ring-warning">
            <h3 className="font-bold">Finalizar {e.folio} — {e.keyCode}</h3>
            {dispatched.length === 0 && <p className="text-sm text-muted-foreground">Ningún móvil salió del cuartel: se liberan sin exigir kilometraje ni tripulación.</p>}
            {e.flags?.['6-16'] && <p className="text-xs text-warning">6-16 activo: conductor y oficial no son obligatorios.</p>}
            {dispatched.map(v => {
              const r = returns.find(x => x.vehicleId === v.vehicleId)!;
              return (
                <div key={v.vehicleId} className="grid grid-cols-3 gap-2 rounded border border-border p-2">
                  <p className="col-span-3 text-sm font-semibold">{v.code} · 6-10</p>
                  <Input aria-label={`Km retorno ${v.code}`} type="number" inputMode="numeric" placeholder="Km retorno *" value={r.odometer ?? ''} onChange={ev => setR(v.vehicleId, { odometer: ev.target.value ? Number(ev.target.value) : null })} />
                  <Input aria-label={`Conductor ${v.code}`} placeholder="Conductor" value={r.driver} onChange={ev => setR(v.vehicleId, { driver: ev.target.value })} />
                  <Input aria-label={`Oficial ${v.code}`} placeholder="Oficial a cargo" value={r.officer} onChange={ev => setR(v.vehicleId, { officer: ev.target.value })} />
                </div>
              );
            })}
            {returnError && <p className="text-xs text-emergency">{returnError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setFinalizing(false)}>Cancelar</Button>
              <Button disabled={!!returnError} onClick={() => { dispatch({ type: 'finalize', emergencyId: e.id, now: Date.now(), returns }); setFinalizing(false); }}>Confirmar cierre (práctica)</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
