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

/**
 * Projects longitude/latitude onto an SVG of the given width. Longitude is scaled by
 * cos(latitude) so shapes keep their real proportions at Kathmandu's latitude.
 */
export function projector(points: number[][], width: number, padding = 16, maxHeight = Infinity) {
  if (!points.length) return { height: 0, project: (_: number[]) => [0, 0] as [number, number] };
  const lngs = points.map(p => p[0]), lats = points.map(p => p[1]);
  const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 1e-9), spanY = Math.max(maxLat - minLat, 1e-9);
  // Fit the width, but never grow taller than maxHeight (a straight north-south track has almost no width).
  const scale = Math.min((width - padding * 2) / spanX, (maxHeight - padding * 2) / spanY);
  const height = Math.round(spanY * scale + padding * 2);
  const left = (width - spanX * scale) / 2;
  return { height, project: ([lng, lat]: number[]): [number, number] => [left + (lng - minLng) * kx * scale, padding + (maxLat - lat) * scale] };
}
