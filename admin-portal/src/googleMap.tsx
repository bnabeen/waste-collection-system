import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { OsmMap } from './osmMap';

/** Points are [longitude, latitude], the same order as GeoJSON and the rest of the portal. */
export type LngLat = number[];
export type MapShape =
  | { kind: 'polygon'; id: string; rings: LngLat[][]; color: string; fillOpacity?: number; weight?: number; title?: string; onClick?: () => void }
  | { kind: 'line'; id: string; path: LngLat[]; color: string; weight?: number; dashed?: boolean }
  | { kind: 'circle'; id: string; center: LngLat; radiusM: number; color: string; fillOpacity?: number }
  | { kind: 'dot'; id: string; at: LngLat; color: string; size?: number; title?: string; label?: string; labelColor?: string; icon?: 'truck'; onClick?: () => void; selected?: boolean };

/** Truck outline (24px grid), drawn inside vehicle markers so a truck reads as a truck, not as one more dot. */
export const TRUCK_SVG = '<svg viewBox="0 0 24 24" width="62%" height="62%" fill="white" stroke="#142d23" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6H14V16H3V6Z"/><path d="M14 9H18L21 12V16H14"/><path d="M8.5 17.5C8.5 18.6046 7.60457 19.5 6.5 19.5C5.39543 19.5 4.5 18.6046 4.5 17.5C4.5 16.3954 5.39543 15.5 6.5 15.5C7.60457 15.5 8.5 16.3954 8.5 17.5Z"/><path d="M19.5 17.5C19.5 18.6046 18.6046 19.5 17.5 19.5C16.3954 19.5 15.5 18.6046 15.5 17.5C15.5 16.3954 16.3954 15.5 17.5 15.5C18.6046 15.5 19.5 16.3954 19.5 17.5Z"/></svg>';

const KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
// Google's demo map id: lets AdvancedMarkerElement work without creating a map style in Cloud Console.
const MAP_ID = 'DEMO_MAP_ID';

type Status = 'loading' | 'ready' | 'nokey' | 'error';
let loader: Promise<void> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();

/** Loads the Maps JavaScript API once per page (async loading, as Google recommends). */
function loadGoogleMaps(key: string) {
  if (loader) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const w = window as unknown as Record<string, unknown>;
    w.__safaiRouteMapsReady = () => resolve();
    // Google calls this when the key is invalid, not enabled for Maps JavaScript API, or not allowed for this site.
    w.gm_authFailure = () => { authFailed = true; authListeners.forEach(f => f()); };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&libraries=maps,marker&callback=__safaiRouteMapsReady`;
    script.async = true;
    script.onerror = () => { loader = null; script.remove(); reject(new Error('load')); };
    document.head.appendChild(script);
  });
  return loader;
}

const toLatLng = ([lng, lat]: LngLat) => ({ lat, lng });

/**
 * A Google map (Maps JavaScript API) with shapes drawn from plain data. When Google Maps cannot be used
 * (no key, a rejected key, or the demo key's daily limit), the same shapes are drawn on OpenStreetMap
 * instead (`OsmMap`), with a short note saying so. `fit` lists the points that must
 * be visible; the map refits only when one of them leaves the view, so polling doesn't undo the user's panning.
 */
type MapProps = {
  label: string; fit: LngLat[]; shapes: MapShape[]; height?: number | string; className?: string;
  /** Pan (and zoom in) to this point whenever it changes, e.g. the truck picked in a list. */
  focus?: LngLat | null;
  /** Fewer controls and one-finger/scroll-wheel zoom without Ctrl, for dashboard maps. */
  simple?: boolean;
  /** Called with the clicked point when the user clicks the map (not a clickable shape), e.g. to place a pin. */
  onPick?: (at: LngLat) => void;
};

/**
 * Catches anything the Google map throws (its code runs inside our effects) and shows the OpenStreetMap
 * version instead, so a map problem never blanks the whole page.
 */
class MapBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.warn('Google map failed; showing OpenStreetMap instead.', error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function GoogleMap(props: MapProps) {
  const { label, fit, shapes, height = 400, className = '', focus } = props;
  return <MapBoundary fallback={<section className={`google-map ${className}`} aria-label={label}>
    <OsmMap fit={fit} shapes={shapes} height={height} focus={focus} onPick={props.onPick} />
    <p className="map-fallback-note">OpenStreetMap (Google Maps is unavailable right now)</p>
  </section>}>
    <GoogleMapInner {...props} />
  </MapBoundary>;
}

function GoogleMapInner({ label, fit, shapes, height = 400, className = '', focus, simple, onPick }: MapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [status, setStatus] = useState<Status>(KEY ? 'loading' : 'nokey');
  const fitted = useRef(false);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => { if (e.latLng && pick.current) pick.current([e.latLng.lng(), e.latLng.lat()]); });
    return () => listener.remove();
  }, [map]);

  useEffect(() => {
    if (!KEY || !box.current) return;
    let cancelled = false;
    // A rejected key or a used-up quota: drop the Google map so nothing more is drawn on it.
    const onAuthFail = () => { setStatus('error'); setMap(null); };
    authListeners.add(onAuthFail);
    (async () => {
      try {
        await loadGoogleMaps(KEY);
        await google.maps.importLibrary('marker');
        const { Map } = await google.maps.importLibrary('maps') as google.maps.MapsLibrary;
        if (cancelled || !box.current) return;
        if (authFailed) { setStatus('error'); return; }
        setMap(new Map(box.current, {
          mapId: MAP_ID, center: { lat: 27.697516, lng: 85.3674499 }, zoom: 15,
          streetViewControl: false, clickableIcons: false, fullscreenControl: true, mapTypeControl: !simple,
          ...(simple ? { gestureHandling: 'greedy', cameraControl: false } : {}),
        }));
        if (authFailed) { setMap(null); setStatus('error'); return; }
        setStatus('ready');
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();
    return () => { cancelled = true; authListeners.delete(onAuthFail); };
  }, []);

  // Draw the shapes; redraw from scratch when they change (the lists are small).
  useEffect(() => {
    if (!map) return;
    const drawn: { setMap(m: google.maps.Map | null): void }[] = [];
    const markers: google.maps.marker.AdvancedMarkerElement[] = [];
    for (const s of shapes) {
      if (s.kind === 'polygon') {
        const p = new google.maps.Polygon({ map, paths: s.rings.map(r => r.map(toLatLng)), strokeColor: s.color, strokeWeight: s.weight ?? 2, fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.25, clickable: !!s.onClick });
        if (s.onClick) p.addListener('click', s.onClick);
        drawn.push(p);
      } else if (s.kind === 'line') {
        drawn.push(new google.maps.Polyline({
          map, path: s.path.map(toLatLng), strokeColor: s.color, strokeWeight: s.weight ?? 3, clickable: false,
          ...(s.dashed ? { strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 2 }, offset: '0', repeat: '10px' }] } : { strokeOpacity: 0.9 }),
        }));
      } else if (s.kind === 'circle') {
        drawn.push(new google.maps.Circle({ map, center: toLatLng(s.center), radius: s.radiusM, strokeColor: s.color, strokeWeight: 1, fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.2, clickable: false }));
      } else {
        const el = document.createElement('div');
        el.className = 'gm-dot';
        const dot = document.createElement('span');
        dot.style.background = s.color;
        dot.style.width = dot.style.height = `${s.size ?? (s.icon ? 34 : 12)}px`;
        if (s.icon === 'truck') { el.classList.add('gm-truck'); dot.innerHTML = TRUCK_SVG; }
        if (s.selected) el.classList.add('is-selected');
        if (s.onClick) el.classList.add('is-clickable');
        el.appendChild(dot);
        if (s.label) {
          const text = document.createElement('b');
          text.textContent = s.label;
          if (s.labelColor) text.style.color = s.labelColor;
          el.appendChild(text);
        }
        const marker = new google.maps.marker.AdvancedMarkerElement({ map, position: toLatLng(s.at), content: el, title: s.title ?? s.label ?? '', zIndex: s.selected ? 2000 : s.icon === 'truck' ? 1000 : 1, gmpClickable: !!s.onClick });
        if (s.onClick) marker.addListener('click', s.onClick);
        markers.push(marker);
      }
    }
    return () => {
      // After a quota or key failure Google may already have torn the map down; removing shapes then throws inside
      // its code. The map is being dropped anyway, so ignore that.
      try {
        drawn.forEach(o => o.setMap(null));
        markers.forEach(m => { m.map = null; });
      } catch { /* map already gone */ }
    };
  }, [map, shapes]);

  // Fit the view: always the first time, later only when a point is outside the current view.
  useEffect(() => {
    if (!map || !fit.length) return;
    const view = map.getBounds();
    if (fitted.current && view && fit.every(p => view.contains(toLatLng(p)))) return;
    if (fit.length === 1) { map.setCenter(toLatLng(fit[0])); map.setZoom(17); }
    else {
      const bounds = new google.maps.LatLngBounds();
      fit.forEach(p => bounds.extend(toLatLng(p)));
      map.fitBounds(bounds, 40);
    }
    fitted.current = true;
  }, [map, fit]);

  // Move to the picked point; the automatic fit then leaves the view alone while every point stays in it.
  const focusKey = focus ? focus.join(',') : '';
  useEffect(() => {
    if (!map || !focus) return;
    map.panTo(toLatLng(focus));
    if ((map.getZoom() ?? 0) < 15) map.setZoom(15);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey]);

  const fallback = status === 'nokey' || status === 'error';
  return <section className={`google-map ${className}`} aria-label={label}>
    {fallback ? <>
      <OsmMap fit={fit} shapes={shapes} height={height} focus={focus} onPick={onPick} />
      <p className="map-fallback-note" title={status === 'nokey' ? 'Set VITE_GOOGLE_MAPS_API_KEY in admin-portal/.env.local and restart the dev server.' : 'The key was rejected or its daily limit was reached.'}>
        {status === 'nokey' ? 'OpenStreetMap (no Google Maps key set)' : 'OpenStreetMap (Google Maps is unavailable right now)'}
      </p>
    </> : null}
    {/* Stays in the page even after a failure: Google still holds this element, and removing it under Google
        makes its own clean-up throw. */}
    {status !== 'nokey' && <div ref={box} className="google-map-canvas" style={{ height }} hidden={fallback} />}
    {status === 'loading' && <div className="google-map-status" role="status">Loading map…</div>}
  </section>;
}
