import { useEffect, useMemo, useRef, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addBaseTileLayer, OSM_TILE_URL } from '@/lib/mapTiles';
import { drawQuadrantGrid } from '@/lib/quadrantGrid';
import { renderSectorLayer, type OperationalSectorLayerInput as OperationalSector } from '@/lib/sectorLayer';
import { buildTerritorialLayerGroups, loadTerritorialDataset, type TerritorialLayerId } from '@/lib/territorialLayers';
import { HYDRANT_STATUS, type HydrantOutlet, type HydrantStatus } from '@/lib/hydrants';
import type { LocalLandmark } from '@/lib/localLandmarks';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const DEFAULT_CENTER: [number, number] = [-33.4489, -70.6693];


export type MapEmergency = {
  id: string;
  latitude: number;
  longitude: number;
  code: string;
  name: string;
  folio: string;
  address: string;
  statusLabel: string;
  statusColor: string;
  color: string;
  vehicleCodes: string[];
  sector?: string | null;
  quadrant?: string | null;
};

export type MapHydrant = {
  id: string;
  latitude: number;
  longitude: number;
  name: string;
  type: string | null;
  description: string | null;
  isOwn?: boolean;
  organizationId?: string;
  number: string | null;
  status: HydrantStatus;
  outlets: HydrantOutlet[];
  flowLpm: number | null;
  pressureBar: number | null;
  location: string | null;
  lastInspection: string | null;
  observations: string | null;
  pipeDiameterMm: number | null;
  year: number | null;
};

export type MapStation = {
  id: string;
  latitude: number;
  longitude: number;
  labels: string[];
  address: string | null;
};

export type MapVehicle = {
  vehicleId: string;
  code: string;
  type: string | null;
  status: string | null;
  latitude: number;
  longitude: number;
  heading: number | null;
  speed: number | null;
  emergencyFolio: string | null;
  hasEmergency: boolean;
  ageLabel: string;
  stale: boolean;
};

type LeafletMapCanvasProps = {
  emergencies: MapEmergency[];
  hydrants: MapHydrant[];
  stations?: MapStation[];
  vehicles?: MapVehicle[];
  showEmergencies: boolean;
  showHydrants: boolean;
  showStations?: boolean;
  showVehicles?: boolean;
  onCompatibilityModeChange: (enabled: boolean) => void;
  onBoundsChange?: (bounds: { north: number; south: number; east: number; west: number }) => void;
  onMapClick?: (latlng: { lat: number; lng: number }) => void;
  clickMode?: boolean;
  onHydrantAction?: (action: 'edit' | 'delete' | 'details', hydrant: MapHydrant) => void;

  locateRequested?: number; // increment to trigger geolocation
  onLocateResult?: (latlng: { lat: number; lng: number } | null) => void;
  /** Ubicación en vivo compartida por el solicitante de una emergencia */
  liveLocation?: { lat: number; lng: number; accuracy: number | null; ts: number } | null;
  /** Capas territoriales visibles (solo visualización, Fase 5) */
  territorialLayers?: TerritorialLayerId[];
  /** Cuadrícula táctica de cuadrantes */
  showQuadrants?: boolean;
  /** Puntos locales del CB (nombres coloquiales), siempre visibles */
  landmarks?: LocalLandmark[];
  onLandmarkEdit?: (l: LocalLandmark) => void;
  /** Sectores/cuadrantes propios de la organización */
  orgSectors?: OperationalSector[];
};

const EMPTY_LANDMARKS: LocalLandmark[] = [];
const EMPTY_SECTORS: OperationalSector[] = [];
const landmarkIcon = L.divIcon({
  className: '',
  html: `<div style="width:22px;height:22px;transform:rotate(45deg);background:hsl(var(--warning));border:2px solid white;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.5);"></div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const emergencyIconCache = new Map<string, L.DivIcon>();
const getEmergencyIcon = (rawColor: string) => {
  const color = /^#[0-9a-fA-F]{3,8}$/.test(rawColor ?? '') ? rawColor : '#dc2626';
  if (emergencyIconCache.has(color)) return emergencyIconCache.get(color)!;

  const icon = L.divIcon({
    className: '',
    html: `<div style="background:${color};width:32px;height:32px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><path d="M12 2L2 22h20L12 2z"/></svg>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

  emergencyIconCache.set(color, icon);
  return icon;
};

const hydrantIconCache = new Map<HydrantStatus, L.DivIcon>();
const getHydrantIcon = (status: HydrantStatus) => {
  const cached = hydrantIconCache.get(status);
  if (cached) return cached;
  const color = HYDRANT_STATUS[status].color;
  const icon = L.divIcon({
    className: '',
    html: `<div style="background:${color};width:26px;height:26px;border-radius:6px;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5"><path d="M7 21v-8a5 5 0 0 1 10 0v8"/><path d="M5 21h14M9 8V5h6v3M5 14h3M16 14h3"/></svg>
    </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
  hydrantIconCache.set(status, icon);
  return icon;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const buildEmergencyPopup = (emergency: MapEmergency) => {
  const vehicles = emergency.vehicleCodes.length > 0 ? emergency.vehicleCodes.join(', ') : 'Ninguno';

  return `
    <div style="font-size:13px;line-height:1.35;min-width:180px;display:flex;flex-direction:column;gap:4px;">
      <div style="font-weight:700;">${escapeHtml(emergency.code)} - ${escapeHtml(emergency.name)}</div>
      <div style="font-size:12px;">${escapeHtml(emergency.folio)}</div>
      <div style="font-size:12px;">${escapeHtml(emergency.address)}</div>
      ${emergency.sector || emergency.quadrant ? `<div style="font-size:12px;font-weight:600;">Sector: ${escapeHtml(emergency.sector ?? 'No identificado')}${emergency.quadrant ? ` · Cuadrante ${escapeHtml(emergency.quadrant)}` : ''}</div>` : ''}
      <div style="font-size:12px;font-weight:700;color:${emergency.statusColor};margin-top:2px;">${escapeHtml(emergency.statusLabel)}</div>
      <div style="font-size:12px;color:hsl(var(--muted-foreground));">Móviles: ${escapeHtml(vehicles)}</div>
    </div>
  `;
};

const buildHydrantPopup = (hydrant: MapHydrant) => {
  const status = HYDRANT_STATUS[hydrant.status];
  const outlets = hydrant.outlets.length > 0
    ? hydrant.outlets.map((outlet, index) => `<span style="display:inline-flex;align-items:center;padding:4px 7px;border-radius:4px;background:hsl(var(--info) / .14);color:hsl(var(--info));font-weight:700;font-family:monospace;">B${index + 1} · ${outlet.diameterMm} mm</span>`).join('')
    : '<span style="font-size:12px;color:hsl(var(--muted-foreground));">Sin información de bocas</span>';
  const rows = [
    `<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;"><div><div style="font-size:11px;color:hsl(var(--muted-foreground));">GRIFO</div><div style="font-weight:700;font-size:15px;">${escapeHtml(hydrant.number || hydrant.name || 'Sin número')}</div></div><span style="padding:3px 7px;border-radius:4px;background:${status.color};color:white;font-size:11px;font-weight:700;white-space:nowrap;">${status.label}</span></div>`,
    hydrant.type ? `<div style="font-size:12px;">Tipo: ${escapeHtml(hydrant.type)}</div>` : '',
    `<div style="margin-top:5px;"><div style="font-size:11px;color:hsl(var(--muted-foreground));margin-bottom:4px;">BOCAS / SALIDAS</div><div style="display:flex;gap:4px;flex-wrap:wrap;">${outlets}</div></div>`,
    `<div style="font-size:12px;margin-top:3px;">Caudal: ${hydrant.flowLpm != null ? `${hydrant.flowLpm} L/min` : 'Sin información'} · Presión: ${hydrant.pressureBar != null ? `${hydrant.pressureBar} bar` : 'Sin información'}</div>`,
    `<div style="font-size:12px;">Ubicación: ${escapeHtml(hydrant.location || `${hydrant.latitude.toFixed(6)}, ${hydrant.longitude.toFixed(6)}`)}</div>`,
    `<div style="font-size:12px;">Última inspección: ${hydrant.lastInspection ? escapeHtml(hydrant.lastInspection) : 'Sin información'}</div>`,
    hydrant.observations || hydrant.description ? `<div style="font-size:12px;color:hsl(var(--muted-foreground));">${escapeHtml(hydrant.observations || hydrant.description || '')}</div>` : '',
    `<button data-hydrant-action="details" data-hydrant-id="${hydrant.id}" style="width:100%;margin-top:6px;font-size:12px;padding:6px 10px;background:hsl(var(--secondary));color:hsl(var(--secondary-foreground));border:1px solid hsl(var(--border));border-radius:4px;cursor:pointer;font-weight:600;">Ver ficha completa</button>`,
  ].filter(Boolean);

  if (hydrant.isOwn) {
    rows.push(`<div style="margin-top:6px;display:flex;gap:4px;">
      <button data-hydrant-action="edit" data-hydrant-id="${hydrant.id}" style="font-size:11px;padding:2px 8px;background:#3b82f6;color:white;border:none;border-radius:4px;cursor:pointer;">Editar</button>
      <button data-hydrant-action="delete" data-hydrant-id="${hydrant.id}" style="font-size:11px;padding:2px 8px;background:#dc2626;color:white;border:none;border-radius:4px;cursor:pointer;">Eliminar</button>
    </div>`);
  }

  return `<div style="font-size:13px;line-height:1.35;display:flex;flex-direction:column;gap:4px;min-width:250px;max-width:310px;">${rows.join('')}</div>`;
};

const stationIcon = L.divIcon({
  className: '',
  html: `<div style="background:#f59e0b;width:26px;height:26px;border-radius:6px;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M10 21v-6h4v6"/></svg>
  </div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

const buildStationPopup = (station: MapStation) => {
  const title = station.labels.length > 1 ? 'Cuarteles en esta ubicación' : 'Cuartel';
  const list = station.labels.map((l) => `<div style="font-size:12px;">• ${escapeHtml(l)}</div>`).join('');
  return `<div style="font-size:13px;line-height:1.35;display:flex;flex-direction:column;gap:3px;min-width:160px;">
    <div style="font-weight:700;">${title}</div>
    ${list}
    ${station.address ? `<div style="font-size:12px;color:hsl(var(--muted-foreground));margin-top:2px;">${escapeHtml(station.address)}</div>` : ''}
  </div>`;
};

const buildVehicleIcon = (vehicle: MapVehicle) => {
  const bg = vehicle.stale ? '#6b7280' : vehicle.hasEmergency ? '#dc2626' : '#22c55e';
  const rotation = vehicle.heading != null && !vehicle.stale ? vehicle.heading : null;
  const arrow =
    rotation != null
      ? `<div style="position:absolute;top:-9px;left:50%;transform:translateX(-50%) rotate(${rotation}deg);transform-origin:50% 22px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:8px solid ${bg};"></div>`
      : '';
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
      ${arrow}
      <div style="background:${bg};color:#fff;font-size:11px;font-weight:700;padding:2px 6px;border-radius:5px;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.45);white-space:nowrap;${vehicle.stale ? 'opacity:0.75;' : ''}">${escapeHtml(vehicle.code)}</div>
    </div>`,
    iconSize: [44, 22],
    iconAnchor: [22, 11],
  });
};

const buildVehiclePopup = (vehicle: MapVehicle) => {
  const rows = [
    `<div style="font-weight:700;">Móvil ${escapeHtml(vehicle.code)}</div>`,
    vehicle.type ? `<div style="font-size:12px;">Tipo: ${escapeHtml(vehicle.type)}</div>` : '',
    vehicle.status ? `<div style="font-size:12px;">Estado: ${escapeHtml(vehicle.status)}</div>` : '',
    vehicle.hasEmergency
      ? `<div style="font-size:12px;font-weight:700;color:#dc2626;">En emergencia${vehicle.emergencyFolio ? ` · ${escapeHtml(vehicle.emergencyFolio)}` : ''}</div>`
      : `<div style="font-size:12px;color:hsl(var(--muted-foreground));">Sin emergencia asociada</div>`,
    `<div style="font-size:12px;">Velocidad: ${vehicle.speed != null ? `${Math.round(vehicle.speed)} km/h` : 'N/D'}</div>`,
    `<div style="font-size:12px;">Última posición: ${escapeHtml(vehicle.ageLabel)}</div>`,
    `<div style="font-size:11px;">${vehicle.latitude.toFixed(5)}, ${vehicle.longitude.toFixed(5)}</div>`,
    vehicle.stale ? `<div style="font-size:12px;font-weight:700;color:#f59e0b;">GPS desactualizado</div>` : '',
  ].filter(Boolean);
  return `<div style="font-size:13px;line-height:1.35;display:flex;flex-direction:column;gap:3px;min-width:180px;">${rows.join('')}</div>`;
};

export default function LeafletMapCanvas({
  emergencies,
  hydrants,
  stations = [],
  vehicles = [],
  showEmergencies,
  showHydrants,
  showStations = true,
  showVehicles = true,
  onCompatibilityModeChange,
  onBoundsChange,
  onMapClick,
  clickMode,
  onHydrantAction,
  locateRequested,
  onLocateResult,
  liveLocation,
  territorialLayers = [],
  showQuadrants = false,
  landmarks = EMPTY_LANDMARKS,
  onLandmarkEdit,
  orgSectors = EMPTY_SECTORS,
}: LeafletMapCanvasProps) {

  const hydrantsRef = useRef(hydrants);
  hydrantsRef.current = hydrants;
  const onHydrantActionRef = useRef(onHydrantAction);
  onHydrantActionRef.current = onHydrantAction;
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const emergencyLayerRef = useRef<L.LayerGroup | null>(null);
  const hydrantLayerRef = useRef<L.LayerGroup | null>(null);
  const stationLayerRef = useRef<L.LayerGroup | null>(null);
  const initialFitDoneRef = useRef(false);

  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const tileUrlRef = useRef(OSM_TILE_URL);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    onCompatibilityModeChange(false);

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: false,
    });
    // Zoom abajo a la derecha: libre de barras y leyendas superpuestas (TV y escritorio).
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    mapRef.current = map;

    const reportBounds = () => {
      if (!onBoundsChange) return;
      const b = map.getBounds();
      onBoundsChange({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    };

    map.on('moveend', reportBounds);
    // Report initial bounds after map is ready
    window.setTimeout(reportBounds, 200);

    const emergencyLayer = L.layerGroup().addTo(map);
    const hydrantLayer = L.layerGroup().addTo(map);
    const stationLayer = L.layerGroup().addTo(map);
    emergencyLayerRef.current = emergencyLayer;
    hydrantLayerRef.current = hydrantLayer;
    stationLayerRef.current = stationLayer;


    tileUrlRef.current = OSM_TILE_URL;
    tileLayerRef.current = addBaseTileLayer(map);

    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
    });
    observer.observe(map.getContainer());

    // Event delegation for hydrant edit/delete buttons
    const handlePopupClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest('[data-hydrant-action]') as HTMLElement | null;
      if (!btn) return;
       const action = btn.dataset.hydrantAction as 'edit' | 'delete' | 'details';
      const id = btn.dataset.hydrantId;
      if (!action || !id) return;
      const h = hydrantsRef.current.find(h => h.id === id);
      if (h) onHydrantActionRef.current?.(action, h);
    };
    map.getContainer().addEventListener('click', handlePopupClick);

    // Auto-geolocate on mount
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        map.setView([latitude, longitude], 14);
      },
      () => {}, // silently fall back to default center
      { enableHighAccuracy: true, timeout: 8000 }
    );

    const timer = window.setTimeout(() => map.invalidateSize({ pan: false }), 150);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      map.getContainer().removeEventListener('click', handlePopupClick);
      map.remove();
      mapRef.current = null;
      emergencyLayerRef.current = null;
      hydrantLayerRef.current = null;
      tileLayerRef.current = null;
      tileUrlRef.current = OSM_TILE_URL;
    };
  }, [onCompatibilityModeChange, onBoundsChange]);

  // Handle click mode for placing hydrants
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const container = map.getContainer();
    if (clickMode) {
      container.style.cursor = 'crosshair';
      const handleClick = (e: L.LeafletMouseEvent) => {
        onMapClick?.({ lat: e.latlng.lat, lng: e.latlng.lng });
      };
      map.on('click', handleClick);
      return () => {
        container.style.cursor = '';
        map.off('click', handleClick);
      };
    } else {
      container.style.cursor = '';
    }
  }, [clickMode, onMapClick]);

  const positions = useMemo<[number, number][]>(() => {
    const points: [number, number][] = [];
    if (showEmergencies) emergencies.forEach((e) => points.push([e.latitude, e.longitude]));
    if (showHydrants) hydrants.forEach((h) => points.push([h.latitude, h.longitude]));
    if (showStations) stations.forEach((s) => points.push([s.latitude, s.longitude]));
    return points;
  }, [emergencies, hydrants, stations, showEmergencies, showHydrants, showStations]);

  useEffect(() => {
    if (!mapRef.current || !emergencyLayerRef.current || !hydrantLayerRef.current) return;

    emergencyLayerRef.current.clearLayers();
    hydrantLayerRef.current.clearLayers();
    stationLayerRef.current?.clearLayers();

    if (showStations && stationLayerRef.current) {
      stations.forEach((station) => {
        L.marker([station.latitude, station.longitude], { icon: stationIcon })
          .bindPopup(buildStationPopup(station))
          .addTo(stationLayerRef.current!);
      });
    }



    if (showEmergencies) {
      emergencies.forEach((emergency) => {
        L.marker([emergency.latitude, emergency.longitude], {
          icon: getEmergencyIcon(emergency.color),
        })
          .bindPopup(buildEmergencyPopup(emergency))
          .addTo(emergencyLayerRef.current!);
      });
    }

    if (showHydrants) {
      hydrants.forEach((hydrant) => {
        L.marker([hydrant.latitude, hydrant.longitude], { icon: getHydrantIcon(hydrant.status) })
          .bindPopup(buildHydrantPopup(hydrant))
          .addTo(hydrantLayerRef.current!);
      });
    }

    if (!initialFitDoneRef.current && positions.length > 0) {
      const bounds = L.latLngBounds(positions.map((position) => L.latLng(position[0], position[1])));
      mapRef.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
      initialFitDoneRef.current = true;
    }
  }, [emergencies, hydrants, stations, positions, showEmergencies, showHydrants, showStations]);

  // Puntos locales del Cuerpo de Bomberos: siempre visibles.
  const onLandmarkEditRef = useRef(onLandmarkEdit);
  onLandmarkEditRef.current = onLandmarkEdit;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    landmarks.forEach((l) => {
      const popup = document.createElement('div');
      popup.style.cssText = 'font-size:13px;line-height:1.35;min-width:170px;display:flex;flex-direction:column;gap:3px;';
      popup.innerHTML = [
        `<div style="font-size:11px;color:hsl(var(--muted-foreground));">PUNTO LOCAL${l.category ? ' · ' + escapeHtml(l.category) : ''}</div>`,
        `<div style="font-weight:700;font-size:15px;">${escapeHtml(l.name)}</div>`,
        l.aliases?.length ? `<div style="font-size:12px;">También: ${escapeHtml(l.aliases.join(', '))}</div>` : '',
        l.notes ? `<div style="font-size:12px;color:hsl(var(--muted-foreground));">${escapeHtml(l.notes)}</div>` : '',
        `<div style="font-size:11px;font-family:monospace;">${l.latitude.toFixed(5)}, ${l.longitude.toFixed(5)}</div>`,
      ].join('');
      if (onLandmarkEditRef.current) {
        const btn = document.createElement('button');
        btn.textContent = 'Editar';
        btn.style.cssText = 'margin-top:4px;font-size:12px;padding:4px 8px;background:hsl(var(--secondary));color:hsl(var(--secondary-foreground));border:1px solid hsl(var(--border));border-radius:4px;cursor:pointer;';
        btn.onclick = () => { map.closePopup(); onLandmarkEditRef.current?.(l); };
        popup.appendChild(btn);
      }
      L.marker([l.latitude, l.longitude], { icon: landmarkIcon })
        .bindTooltip(escapeHtml(l.name), { direction: 'top', offset: [0, -14] })
        .bindPopup(popup)
        .addTo(layer);
    });
    return () => { layer.remove(); };
  }, [landmarks]);

  // Móviles con GPS (Operix Móvil) — marcadores persistentes, actualizados en sitio
  const vehicleMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = vehicleMarkersRef.current;

    if (!showVehicles) {
      markers.forEach((m) => m.remove());
      markers.clear();
      return;
    }

    const seen = new Set<string>();
    vehicles.forEach((v) => {
      seen.add(v.vehicleId);
      const latlng: [number, number] = [v.latitude, v.longitude];
      let marker = markers.get(v.vehicleId);
      if (!marker) {
        marker = L.marker(latlng, { icon: buildVehicleIcon(v), zIndexOffset: 800 }).addTo(map);
        markers.set(v.vehicleId, marker);
      } else {
        marker.setLatLng(latlng);
        marker.setIcon(buildVehicleIcon(v));
      }
      marker.bindPopup(buildVehiclePopup(v));
    });

    markers.forEach((marker, id) => {
      if (!seen.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    });
  }, [vehicles, showVehicles]);

  useEffect(() => {
    const markers = vehicleMarkersRef.current;
    return () => {
      markers.forEach((m) => m.remove());
      markers.clear();
    };
  }, []);

  // Capas territoriales: se cargan una vez (al activarse la primera) y se reutilizan
  const territorialGroupsRef = useRef<Map<TerritorialLayerId, L.LayerGroup> | null>(null);
  const territorialKey = territorialLayers.join(',');
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!territorialLayers.length && !territorialGroupsRef.current) return;
    let cancelled = false;
    const apply = () => {
      const groups = territorialGroupsRef.current;
      if (!groups || cancelled) return;
      const wanted = new Set(territorialLayers);
      groups.forEach((g, id) => {
        if (wanted.has(id)) { if (!map.hasLayer(g)) g.addTo(map); }
        else if (map.hasLayer(g)) g.remove();
      });
    };
    if (territorialGroupsRef.current) apply();
    else loadTerritorialDataset().then((ds) => {
      if (cancelled || mapRef.current !== map) return;
      territorialGroupsRef.current ??= buildTerritorialLayerGroups(map, ds);
      apply();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [territorialKey]);

  // Sectores/cuadrantes propios del cuerpo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !orgSectors.length) return;
    const layer = renderSectorLayer(orgSectors).addTo(map);
    return () => { layer.remove(); };
  }, [orgSectors]);

  // Cuadrícula de cuadrantes: se redibuja al mover el mapa
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !showQuadrants) return;
    const group = L.layerGroup().addTo(map);
    const redraw = () => drawQuadrantGrid(map, group);
    redraw();
    map.on('moveend zoomend', redraw);
    return () => { map.off('moveend zoomend', redraw); group.remove(); };
  }, [showQuadrants]);

  // Geolocation

  const locationMarkerRef = useRef<L.Marker | null>(null);
  useEffect(() => {
    if (!locateRequested || !mapRef.current) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const map = mapRef.current!;
        map.setView([latitude, longitude], 15);
        if (locationMarkerRef.current) locationMarkerRef.current.remove();
        locationMarkerRef.current = L.marker([latitude, longitude], {
          icon: L.divIcon({
            className: '',
            html: `<div style="width:18px;height:18px;background:#3b82f6;border:3px solid white;border-radius:50%;box-shadow:0 0 8px rgba(59,130,246,0.6);"></div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          }),
        }).addTo(map).bindPopup('Tu ubicación').openPopup();
        onLocateResult?.({ lat: latitude, lng: longitude });
      },
      () => {
        onLocateResult?.(null);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [locateRequested, onLocateResult]);

  // Ubicación en vivo del solicitante (marcador rojo + círculo de precisión)
  const liveMarkerRef = useRef<L.Marker | null>(null);
  const liveCircleRef = useRef<L.Circle | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!liveLocation) {
      liveMarkerRef.current?.remove();
      liveCircleRef.current?.remove();
      liveMarkerRef.current = null;
      liveCircleRef.current = null;
      return;
    }

    const latlng: [number, number] = [liveLocation.lat, liveLocation.lng];
    const radius = liveLocation.accuracy && liveLocation.accuracy > 0 ? liveLocation.accuracy : 25;

    if (!liveMarkerRef.current) {
      liveMarkerRef.current = L.marker(latlng, {
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: '',
          html: `<div style="width:20px;height:20px;background:#dc2626;border:3px solid white;border-radius:50%;box-shadow:0 0 10px rgba(220,38,38,0.8);"></div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
      }).addTo(map);
    } else {
      liveMarkerRef.current.setLatLng(latlng);
    }
    liveMarkerRef.current.bindPopup(
      `Ubicación del solicitante<br/>Precisión: ${Math.round(radius)} m`
    );

    if (!liveCircleRef.current) {
      liveCircleRef.current = L.circle(latlng, {
        radius,
        color: '#dc2626',
        fillColor: '#dc2626',
        fillOpacity: 0.15,
        weight: 1,
      }).addTo(map);
    } else {
      liveCircleRef.current.setLatLng(latlng);
      liveCircleRef.current.setRadius(radius);
    }

    map.setView(latlng, Math.max(map.getZoom(), 16));
  }, [liveLocation]);

  return <div ref={mapContainerRef} className="h-full w-full bg-muted" />;
}