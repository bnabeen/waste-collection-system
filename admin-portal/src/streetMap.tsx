import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { tileView } from './geo';

type Project = (p: number[]) => [number, number];

/**
 * A real street map: OpenStreetMap tiles with an SVG overlay drawn by the caller. `fit` lists the
 * [longitude, latitude] points that must be visible. Used by the zones panel and live tracking.
 */
export function StreetMap({ fit, height = 380, label, className = '', children }: {
  fit: number[][]; height?: number; label: string; className?: string;
  children: (project: Project, metresPerPixel: (lat: number) => number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(200, Math.round(el.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const view = tileView(fit, width, height);

  return <div ref={box} className={`street-map ${className}`} style={{ height }}>
    {view.tiles.map(t => <img key={t.key} src={t.url} alt="" draggable={false} style={{ left: t.x, top: t.y }} />)}
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
      {children(view.project, view.metresPerPixel)}
    </svg>
    <a className="street-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
  </div>;
}
