/**
 * Ventana de despacho de Academy: misma disposición que DispatchForm real (dos columnas),
 * pero sin escrituras, tonos ni push. Solo componentes de lectura/render + callback local.
 */
import { useState } from 'react';
import LocationSearch from '@/components/dispatch/LocationSearch';
import { X, MapPin, User, Phone, MessageSquare, Truck, Gamepad2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import MapPointPicker from '@/components/dispatch/MapPointPicker';
import ManualCoordsInput from '@/components/dispatch/ManualCoordsInput';
import TerritoryStatus from '@/components/dispatch/TerritoryStatus';
import VehicleAvailabilityPicker from '@/components/dispatch/VehicleAvailabilityPicker';
import type { VehicleAvailability } from '@/lib/vehicleAvailability';
import type { EmergencyKeyRow } from '@/hooks/useEmergencyKeys';

export interface AcademyDispatchData {
  address: string; reference: string; callerName: string; callerPhone: string; observations: string;
  lat: number | null; lng: number | null; vehicleIds: string[];
}

export default function AcademyDispatchWindow({ emergencyKey, items, initialCoords, onCancel, onConfirm }: {
  emergencyKey: EmergencyKeyRow;
  items: VehicleAvailability[];
  initialCoords: { lat: number; lng: number } | null;
  onCancel: () => void;
  onConfirm: (d: AcademyDispatchData) => boolean;
}) {
  const [address, setAddress] = useState('');
  const [reference, setReference] = useState('');
  const [callerName, setCallerName] = useState('');
  const [callerPhone, setCallerPhone] = useState('');
  const [observations, setObservations] = useState('');
  const [coords, setCoords] = useState(initialCoords);
  const [selected, setSelected] = useState<string[]>([]);
  const [flash, setFlash] = useState(false);
  const [addrError, setAddrError] = useState(false);

  const [focusTick, setFocusTick] = useState(0);
  const toggle = (id: string) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const pick = (lat: number, lng: number) => setCoords({ lat, lng });

  const confirm = () => {
    if (!address.trim()) { setAddrError(true); return; }
    if (selected.length === 0) { setFlash(true); setTimeout(() => setFlash(false), 1500); return; }
    onConfirm({ address, reference, callerName, callerPhone, observations, lat: coords?.lat ?? null, lng: coords?.lng ?? null, vehicleIds: selected });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-background/80 text-foreground backdrop-blur-sm">
      <div className="console-panel w-full max-w-6xl max-h-[92vh] overflow-y-auto m-4 flex flex-col ring-2 ring-warning">
        <div className="flex items-center gap-2 bg-warning px-4 py-1 text-xs font-bold text-warning-foreground">
          <Gamepad2 className="h-3.5 w-3.5" /> PRÁCTICA — sin tonos, sin avisos a voluntarios, sin registro real
        </div>
        <div className="flex items-center justify-between p-4 border-b border-border" style={{ borderBottomColor: emergencyKey.color }}>
          <div className="flex items-center gap-3">
            <span className="rounded px-3 py-1 text-sm font-mono font-bold" style={{ backgroundColor: emergencyKey.color, color: '#fff' }}>{emergencyKey.code}</span>
            <h2 className="text-lg font-bold text-foreground">{emergencyKey.name}</h2>
          </div>
          <button onClick={onCancel} aria-label="Cerrar ventana de despacho" className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="space-y-4 min-w-0">
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground"><MapPin className="h-3.5 w-3.5" /> Ubicación del incidente</h3>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Dirección *</label>
                <Input value={address} onChange={e => { setAddress(e.target.value); setAddrError(false); }} onFocus={() => setFocusTick(t => t + 1)} placeholder="Ej: Av. Libertador B. O'Higgins 1234" className={`bg-muted/50 ${addrError ? 'border-emergency' : ''}`} spellCheck lang="es-CL" autoCorrect="off" />
                {addrError && <p className="mt-1 text-xs text-emergency">Ingresa la dirección para despachar.</p>}
                <p className="mt-1 text-[10px] text-muted-foreground">Igual que en la consola real: la ubicación se reconoce al escribir (calle y comuna, ruta y km, puente o hito local). Elegir una sugerencia fija el punto.</p>
                <LocationSearch query={address} searchSignal={focusTick} onSelect={c => setCoords({ lat: c.latitude, lng: c.longitude })} />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Referencia</label>
                <Input value={reference} onChange={e => setReference(e.target.value)} placeholder="Ej: Frente al mall" className="bg-muted/50" spellCheck lang="es-CL" autoCorrect="off" />
              </div>
              <MapPointPicker latitude={coords?.lat ?? null} longitude={coords?.lng ?? null} centerLat={null} centerLng={null} onPick={pick} />
              <ManualCoordsInput latitude={coords?.lat ?? null} longitude={coords?.lng ?? null} onSubmit={pick} />
              {coords && <TerritoryStatus latitude={coords.lat} longitude={coords.lng} />}
            </section>

            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground"><User className="h-3.5 w-3.5" /> Contacto</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><User className="h-3.5 w-3.5" /> Solicitante</label>
                  <Input value={callerName} onChange={e => setCallerName(e.target.value)} placeholder="Nombre del solicitante" className="bg-muted/50" autoComplete="off" />
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Phone className="h-3.5 w-3.5" /> Teléfono</label>
                  <Input value={callerPhone} onChange={e => setCallerPhone(e.target.value)} placeholder="+56 9 XXXX XXXX" className="bg-muted/50" />
                </div>
                <p className="md:col-span-2 text-[11px] text-muted-foreground">En la consola real aquí puedes pedir la ubicación por SMS/WhatsApp al solicitante. En práctica no se envían mensajes.</p>
              </div>
            </section>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><MessageSquare className="h-3.5 w-3.5" /> Observaciones</label>
              <Textarea value={observations} onChange={e => setObservations(e.target.value)} placeholder="Detalles adicionales de la emergencia..." rows={3} className="bg-muted/50" spellCheck lang="es-CL" />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3 lg:border-l lg:border-border lg:pl-4">
            <div className={`flex-1 rounded-md transition-shadow ${flash ? 'animate-pulse ring-2 ring-emergency' : ''}`}>
              <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Truck className="h-3.5 w-3.5" /> Asignar Móviles ({selected.length} seleccionados)</label>
              <VehicleAvailabilityPicker items={items} selected={selected} onToggle={toggle} />
            </div>
            <div className="sticky bottom-0 border-t border-border bg-card pt-3 pb-1">
              <div role="status" className={`mb-2 rounded-md border px-3 py-1.5 text-center text-sm font-bold ${selected.length ? 'border-success/50 bg-success/15 text-success' : 'border-warning/60 bg-warning/15 text-warning'}`}>
                {selected.length ? `✓ ${selected.length} móvil(es) asignado(s)` : '⚠️ Falta asignar móvil(es)'}
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={onCancel} className="flex-1 rounded-md border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
                <button type="button" onClick={confirm} className="flex-[2] rounded-md bg-emergency px-4 py-2 text-sm font-bold text-emergency-foreground hover:bg-emergency/90">Despachar Emergencia (práctica)</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
