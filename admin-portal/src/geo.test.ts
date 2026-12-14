import { describe, expect, it } from 'vitest';
import { formatBoundary, parseBoundary, projector } from './geo';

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

describe('map projection', () => {
  it('puts north at the top and keeps the shape inside the padding', () => {
    const { project, height } = projector([[85.33, 27.665], [85.354, 27.679]], 400, 10);
    expect(project([85.33, 27.679])).toEqual([10, 10]);
    const [x, y] = project([85.354, 27.665]);
    expect(x).toBeCloseTo(390);
    expect(y).toBeCloseTo(height - 10, 0);
  });
});
