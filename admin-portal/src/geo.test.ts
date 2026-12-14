import { describe, expect, it } from 'vitest';
import { formatBoundary, parseBoundary, tileView, worldPixel } from './geo';

describe('boundary text', () => {
  it('reads "latitude, longitude" corners, swaps to GeoJSON order and closes the ring', () => {
    expect(parseBoundary('27.672, 85.330\n27.679, 85.330; 27.679 85.338\n27.672,85.338')).toEqual({
      type: 'Polygon',
      coordinates: [[[85.33, 27.672], [85.33, 27.679], [85.338, 27.679], [85.338, 27.672], [85.33, 27.672]]],
    });
  });
  it('round-trips through formatBoundary', () => {
    const b = parseBoundary('27.1, 85.1\n27.2, 85.1\n27.2, 85.2');
    expect(parseBoundary(formatBoundary(b))).toEqual(b);
  });
  it('accepts pasted GeoJSON, including a Feature', () => {
    const polygon = { type: 'Polygon', coordinates: [[[85, 27], [85.1, 27], [85.1, 27.1], [85, 27]]] };
    expect(parseBoundary(JSON.stringify(polygon))).toEqual(polygon);
    expect(parseBoundary(JSON.stringify({ type: 'Feature', properties: {}, geometry: polygon }))).toEqual(polygon);
  });
  it('explains what is wrong', () => {
    expect(() => parseBoundary('27.1, 85.1\n27.2, 85.1')).toThrow('at least 3 corners');
    expect(() => parseBoundary('27.1, 85.1\nnorth')).toThrow('Corner 2');
    expect(() => parseBoundary('95, 85\n27, 85\n27, 86')).toThrow('outside valid');
    expect(() => parseBoundary('{"type":"Point","coordinates":[85,27]}')).toThrow('Polygon');
  });
});

describe('street map tiles', () => {
  // Aksharaa School, Pepsicola (OpenStreetMap), the centre of the test area.
  const school = [85.3674499, 27.697516];

  it('matches the OpenStreetMap tile numbering', () => {
    const [x, y] = worldPixel(school, 19);
    expect(Math.floor(x / 256)).toBe(386469);
    expect(Math.floor(y / 256)).toBe(220136);
  });

  it('zooms in until a 100 m area fills most of the map, north at the top', () => {
    const area = [[85.3669, 27.6971], [85.3680, 27.6980]];
    const view = tileView(area, 640, 380);
    // 100 m north-south is 379 px at zoom 19 (0.264 m/px), more than 80% of 380 px, so zoom 18.
    expect(view.z).toBe(18);
    const [nwX, nwY] = view.project([85.3669, 27.6980]);
    const [seX, seY] = view.project([85.3680, 27.6971]);
    expect(nwX).toBeLessThan(seX);
    expect(nwY).toBeLessThan(seY);
    expect(seY - nwY).toBeLessThanOrEqual(380 * 0.8);
    expect(view.metresPerPixel(27.6975)).toBeCloseTo(0.529, 2);
    // The tiles cover the whole box.
    expect(Math.min(...view.tiles.map(t => t.x))).toBeLessThanOrEqual(0);
    expect(Math.max(...view.tiles.map(t => t.x + 256))).toBeGreaterThanOrEqual(640);
  });
});
