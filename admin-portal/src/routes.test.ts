import { describe, expect, it } from 'vitest';
import { parseLatLng } from './routes';

describe('parseLatLng', () => {
  it('reads "latitude, longitude" with commas or spaces', () => {
    expect(parseLatLng('27.6975, 85.3674')).toEqual({ latitude: 27.6975, longitude: 85.3674 });
    expect(parseLatLng(' 27.6975 85.3674 ')).toEqual({ latitude: 27.6975, longitude: 85.3674 });
  });
  it('rejects missing or out-of-range values', () => {
    expect(() => parseLatLng('27.6975')).toThrow('latitude, longitude');
    expect(() => parseLatLng('127, 85')).toThrow('outside valid');
  });
});
