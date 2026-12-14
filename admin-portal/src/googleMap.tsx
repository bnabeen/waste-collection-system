import { useEffect, useRef, useState } from 'react';

/** Points are [longitude, latitude], the same order as GeoJSON and the rest of the portal. */
export type LngLat = number[];
export type MapShape =
  | { kind: 'polygon'; id: string; rings: LngLat[][]; color: string; fillOpacity?: number; weight?: number; title?: string; onClick?: () => void }
  | { kind: 'line'; id: string; path: LngLat[]; color: string; weight?: number; dashed?: boolean }
  | { kind: 'circle'; id: string; center: LngLat; radiusM: number; color: string; fillOpacity?: number }
  | { kind: 'dot'; id: string; at: LngLat; color: string; size?: number; title?: string; label?: string; labelColor?: string };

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
 * A Google map (Maps JavaScript API) with shapes drawn from plain data. `fit` lists the points that must
 * be visible; the map refits only when one of them leaves the view, so polling doesn't undo the user's panning.
 */
export function GoogleMap({ label, fit, shapes, height = 400, className = '' }: {
  label: string; fit: LngLat[]; shapes: MapShape[]; height?: number; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [status, setStatus] = useState<Status>(KEY ? 'loading' : 'nokey');
  const fitted = useRef(false);

  useEffect(() => {
    if (!KEY || !box.current) return;
    let cancelled = false;
    const onAuthFail = () => setStatus('error');
    authListeners.add(onAuthFail);
    (async () => {
      try {
        await loadGoogleMaps(KEY);
        await google.maps.importLibrary('marker');
        const { Map } = await google.maps.importLibrary('maps') as google.maps.MapsLibrary;
        if (cancelled || !box.current) return;
        setMap(new Map(box.current, {
          mapId: MAP_ID, center: { lat: 27.697516, lng: 85.3674499 }, zoom: 15,
          streetViewControl: false, clickableIcons: false, fullscreenControl: true, mapTypeControl: true,
        }));
        setStatus(authFailed ? 'error' : 'ready');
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
        dot.style.width = dot.style.height = `${s.size ?? 12}px`;
        el.appendChild(dot);
        if (s.label) {
          const text = document.createElement('b');
          text.textContent = s.label;
          if (s.labelColor) text.style.color = s.labelColor;
          el.appendChild(text);
        }
        markers.push(new google.maps.marker.AdvancedMarkerElement({ map, position: toLatLng(s.at), content: el, title: s.title ?? s.label ?? '' }));
      }
    }
    return () => { drawn.forEach(o => o.setMap(null)); markers.forEach(m => { m.map = null; }); };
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

  return <section className={`google-map ${className}`} aria-label={label}>
    <div ref={box} className="google-map-canvas" style={{ height }} />
    {status !== 'ready' && <div className="google-map-status" role="status">
      {status === 'loading' ? 'Loading Google Maps…'
        : status === 'nokey' ? 'Map unavailable: set VITE_GOOGLE_MAPS_API_KEY in admin-portal/.env.local and restart the dev server.'
        : 'Google Maps could not load. Check the internet connection, and that the API key allows the Maps JavaScript API for this site.'}
    </div>}
  </section>;
}
