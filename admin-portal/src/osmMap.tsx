import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { TRUCK_SVG, type LngLat, type MapShape } from './googleMap';

type L = typeof Leaflet;
const toLatLng = ([lng, lat]: LngLat): Leaflet.LatLngTuple => [lat, lng];

/**
 * The same map as `GoogleMap`, drawn with Leaflet on OpenStreetMap tiles. Used when Google Maps is not
 * available (no key, a rejected key, or the demo key's daily limit), so the portal keeps working.
 * Browsers send their own User-Agent and Referer, as the OSM tile usage policy asks.
 */
export function OsmMap({ fit, shapes, height, focus, onPick }: { fit: LngLat[]; shapes: MapShape[]; height: number | string; focus?: LngLat | null; onPick?: (at: LngLat) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Leaflet is loaded only when this fallback is shown (it also needs `window`, which unit tests lack).
  const [lib, setLib] = useState<{ L: L; map: Leaflet.Map } | null>(null);
  const fitted = useRef(false);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => {
    let m: Leaflet.Map | null = null;
    let cancelled = false;
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !box.current) return;
      m = L.map(box.current, { center: [27.697516, 85.3674499], zoom: 15, zoomControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      m.on('click', e => pick.current?.([e.latlng.lng, e.latlng.lat]));
      setLib({ L, map: m });
    });
    return () => { cancelled = true; m?.remove(); };
  }, []);

  // Draw the shapes; redraw from scratch when they change (the lists are small).
  useEffect(() => {
    if (!lib) return;
    const { L, map } = lib;
    const layer = L.layerGroup().addTo(map);
    for (const s of shapes) {
      if (s.kind === 'polygon') {
        const p = L.polygon(s.rings.map(r => r.map(toLatLng)), { color: s.color, weight: s.weight ?? 2, fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.25, interactive: !!s.onClick });
        if (s.onClick) p.on('click', s.onClick);
        if (s.title) p.bindTooltip(s.title, { sticky: true });
        p.addTo(layer);
      } else if (s.kind === 'line') {
        L.polyline(s.path.map(toLatLng), { color: s.color, weight: s.weight ?? 3, opacity: 0.9, dashArray: s.dashed ? '4 6' : undefined, interactive: false }).addTo(layer);
      } else if (s.kind === 'circle') {
        L.circle(toLatLng(s.center), { radius: s.radiusM, color: s.color, weight: 1, fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.2, interactive: false }).addTo(layer);
      } else {
        const size = s.size ?? (s.icon ? 34 : 12);
        const dot = document.createElement('div');
        dot.className = `gm-dot osm-dot${s.icon === 'truck' ? ' gm-truck' : ''}`;
        const circle = document.createElement('span');
        circle.style.background = s.color;
        circle.style.width = circle.style.height = `${size}px`;
        if (s.icon === 'truck') circle.innerHTML = TRUCK_SVG;
        if (s.selected) dot.classList.add('is-selected');
        if (s.onClick) dot.classList.add('is-clickable');
        dot.appendChild(circle);
        if (s.label) {
          const text = document.createElement('b');
          text.textContent = s.label;
          if (s.labelColor) text.style.color = s.labelColor;
          dot.appendChild(text);
        }
        const marker = L.marker(toLatLng(s.at), {
          icon: L.divIcon({ html: dot, className: 'osm-marker', iconSize: [0, 0] }),
          title: s.title ?? s.label ?? '', keyboard: false, interactive: !!s.onClick, zIndexOffset: s.selected ? 2000 : s.icon ? 1000 : 0,
        }).addTo(layer);
        if (s.onClick) marker.on('click', s.onClick);
      }
    }
    return () => { layer.remove(); };
  }, [lib, shapes]);

  // Fit the view: always the first time, later only when a point is outside the current view.
  useEffect(() => {
    if (!lib || !fit.length) return;
    const { L, map } = lib;
    if (fitted.current && fit.every(p => map.getBounds().contains(toLatLng(p)))) return;
    if (fit.length === 1) map.setView(toLatLng(fit[0]), 17);
    else map.fitBounds(L.latLngBounds(fit.map(toLatLng)), { padding: [40, 40], maxZoom: 18 });
    fitted.current = true;
  }, [lib, fit]);

  const focusKey = focus ? focus.join(',') : '';
  useEffect(() => {
    if (!lib || !focus) return;
    lib.map.setView(toLatLng(focus), Math.max(lib.map.getZoom(), 15));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, focusKey]);

  // The box can change size (e.g. a map that fills the window); tell Leaflet so tiles cover it.
  useEffect(() => {
    if (!lib || !box.current) return;
    const observer = new ResizeObserver(() => lib.map.invalidateSize());
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [lib]);

  return <div ref={box} className="google-map-canvas osm-map-canvas" style={{ height }} />;
}
