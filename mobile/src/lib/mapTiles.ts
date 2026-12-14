/**
 * Web Mercator ("slippy map") maths for drawing OpenStreetMap tiles without a map library, so the
 * same code works in Expo Go and on the web. https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames
 */
export const TILE = 256;
export type LatLng = { latitude: number; longitude: number };

/** World pixel position of a point at zoom `z`. */
export function toPixel({ latitude, longitude }: LatLng, z: number) {
  const scale = TILE * 2 ** z;
  const lat = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
  return {
    x: ((longitude + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale,
  };
}

/** The highest zoom (≤ maxZoom) at which every point fits in 80% of the box (a margin for markers). */
export function fitZoom(points: LatLng[], width: number, height: number, maxZoom = 17, minZoom = 12) {
  for (let z = maxZoom; z > minZoom; z--) {
    const px = points.map((p) => toPixel(p, z));
    const w = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x));
    const h = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y));
    if (w <= width * 0.8 && h <= height * 0.8) return z;
  }
  return minZoom;
}

/** Tiles covering a width × height view centred on the points, and a function to place points in it. */
export function layout(points: LatLng[], width: number, height: number) {
  const z = fitZoom(points, width, height);
  const px = points.map((p) => toPixel(p, z));
  const cx = (Math.min(...px.map((p) => p.x)) + Math.max(...px.map((p) => p.x))) / 2;
  const cy = (Math.min(...px.map((p) => p.y)) + Math.max(...px.map((p) => p.y))) / 2;
  const left = cx - width / 2;
  const top = cy - height / 2;
  const tiles: { key: string; url: string; x: number; y: number }[] = [];
  const max = 2 ** z;
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
      if (ty < 0 || ty >= max) continue;
      const wrapped = ((tx % max) + max) % max;
      tiles.push({ key: `${z}/${tx}/${ty}`, url: `https://tile.openstreetmap.org/${z}/${wrapped}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
    }
  }
  const place = (p: LatLng) => {
    const q = toPixel(p, z);
    return { x: q.x - left, y: q.y - top };
  };
  /** Metres per screen pixel at this zoom and latitude (for the accuracy circle). */
  const metresPerPixel = (latitude: number) => (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** z;
  return { z, tiles, place, metresPerPixel };
}

/** Great-circle distance in metres (same formula as the backend's gps_filter.distance_m). */
export function distanceM(a: LatLng, b: LatLng) {
  const r = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}
