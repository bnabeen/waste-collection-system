// Geometry helpers for the Zones panel. The API speaks GeoJSON, where a position is
// [longitude, latitude]; people (and Google Maps) write "latitude, longitude", so the
// boundary text box uses that order and this module converts between the two.

export type Polygon = { type: 'Polygon'; coordinates: number[][][] };
export type Boundary = Polygon | { type: 'MultiPolygon'; coordinates: number[][][][] };

/** The outer rings of a boundary, each as [longitude, latitude] positions. */
export function outerRings(boundary: Boundary): number[][][] {
  return boundary.type === 'Polygon' ? [boundary.coordinates[0]] : boundary.coordinates.map(p => p[0]);
}

/**
 * Reads a boundary typed by an admin: either pasted GeoJSON (Polygon / MultiPolygon, or a
 * Feature holding one), or one "latitude, longitude" corner per line or separated by ";".
 * The ring is closed automatically. Throws an Error with a readable message.
 */
export function parseBoundary(text: string): Boundary {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    let value: { type?: string; geometry?: unknown; coordinates?: unknown };
    try { value = JSON.parse(trimmed); } catch { throw new Error('The GeoJSON is not valid JSON.'); }
    if (value.type === 'Feature') value = value.geometry as typeof value;
    if ((value?.type === 'Polygon' || value?.type === 'MultiPolygon') && Array.isArray(value.coordinates)) return value as Boundary;
    throw new Error('Paste a GeoJSON Polygon or MultiPolygon.');
  }
  const corners = trimmed.split(/[\n;]+/).map(s => s.trim()).filter(Boolean).map((line, i) => {
    const parts = line.split(/[\s,]+/).filter(Boolean).map(Number);
    if (parts.length !== 2 || parts.some(n => !Number.isFinite(n))) throw new Error(`Corner ${i + 1} must be "latitude, longitude".`);
    const [lat, lng] = parts;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error(`Corner ${i + 1} is outside valid latitude / longitude ranges.`);
    return [lng, lat];
  });
  const ring = [...corners];
  const [first, last] = [ring[0], ring.at(-1)];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push(first);
  if (ring.length < 4) throw new Error('A boundary needs at least 3 corners.');
  return { type: 'Polygon', coordinates: [ring] };
}

/** A boundary as editable "latitude, longitude" lines (outer ring of a single polygon only). */
export function formatBoundary(boundary: Boundary): string {
  const rings = outerRings(boundary);
  if (rings.length !== 1) return JSON.stringify(boundary);
  return rings[0].slice(0, -1).map(([lng, lat]) => `${lat}, ${lng}`).join('\n');
}

// ───────── OpenStreetMap tiles (Web Mercator "slippy map" maths, no map library) ─────────
// https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames

export const TILE = 256;

/** World pixel position of [longitude, latitude] at zoom z. */
export function worldPixel([lng, lat]: number[], z: number): [number, number] {
  const scale = TILE * 2 ** z;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * scale, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * scale];
}

/**
 * The tiles and projection for a width × height street map that shows every point, at the highest
 * zoom (≤ maxZoom) where they fit in 80% of the box. `project` gives SVG coordinates on top of the tiles.
 */
export function tileView(points: number[][], width: number, height: number, maxZoom = 19, minZoom = 3) {
  const pts = points.length ? points : [[85.3674, 27.6975]];
  let z = maxZoom;
  for (; z > minZoom; z--) {
    const px = pts.map(p => worldPixel(p, z));
    const w = Math.max(...px.map(p => p[0])) - Math.min(...px.map(p => p[0]));
    const h = Math.max(...px.map(p => p[1])) - Math.min(...px.map(p => p[1]));
    if (w <= width * 0.8 && h <= height * 0.8) break;
  }
  const px = pts.map(p => worldPixel(p, z));
  const cx = (Math.min(...px.map(p => p[0])) + Math.max(...px.map(p => p[0]))) / 2;
  const cy = (Math.min(...px.map(p => p[1])) + Math.max(...px.map(p => p[1]))) / 2;
  const left = cx - width / 2, top = cy - height / 2, max = 2 ** z;
  const tiles: { key: string; url: string; x: number; y: number }[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
      if (ty < 0 || ty >= max) continue;
      tiles.push({ key: `${z}/${tx}/${ty}`, url: `https://tile.openstreetmap.org/${z}/${((tx % max) + max) % max}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
    }
  }
  const project = (p: number[]): [number, number] => { const [x, y] = worldPixel(p, z); return [x - left, y - top]; };
  /** Metres per pixel at a latitude, for drawing GPS accuracy circles. */
  const metresPerPixel = (lat: number) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
  return { z, tiles, project, metresPerPixel };
}
