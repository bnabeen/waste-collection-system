import { describe, expect, it } from 'vitest';
import type { StatsDay } from './http';
import { axisTicks, closingTime, duration, kathmanduDate, percent, presetPeriod, toBuckets } from './stats';

const days = (n: number, from = '2026-01-01'): StatsDay[] => Array.from({ length: n }, (_, i) => ({
  date: new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  collected: 1, skipped: 0, notReached: 0, collectedKg: 2.5, reportsSent: 1, reportsClosed: 0,
}));

describe('statistics helpers', () => {
  it('uses Kathmandu dates for periods', () => {
    const now = new Date('2026-12-25T19:00:00Z'); // already 26 December in Kathmandu
    expect(kathmanduDate(now)).toBe('2026-12-26');
    expect(presetPeriod(7, now)).toEqual({ from: '2026-12-20', to: '2026-12-26' });
  });
  it('groups long periods without losing anything', () => {
    for (const [n, unit] of [[7, 'day'], [31, 'day'], [90, 'week'], [366, 'month']] as const) {
      const r = toBuckets(days(n));
      expect(r.unit).toBe(unit);
      expect(r.buckets.reduce((t, b) => t + b.collected, 0)).toBe(n);
      expect(r.buckets.length).toBeLessThanOrEqual(31);
    }
    expect(toBuckets(days(90)).buckets[1].title).toBe('4 Jan – 10 Jan 2026'); // weeks start on Sunday
  });
  it('keeps the same month of two years apart', () => {
    expect(toBuckets(days(366, '2025-12-15')).buckets).toHaveLength(13);
  });
  it('makes whole-number ticks that cover the largest value', () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    for (const max of [5, 9, 17, 48, 130, 999, 1000]) {
      const t = axisTicks(max);
      expect(t.at(-1)!).toBeGreaterThanOrEqual(max);
      expect(t.every(Number.isInteger)).toBe(true);
      expect(t.length).toBeLessThanOrEqual(6);
    }
  });
  it('shows a dash instead of an invented number', () => {
    expect(percent(null)).toBe('—');
    expect(percent(0.875)).toBe('88%');
    expect(closingTime(null)).toBe('—');
    expect(closingTime(30)).toBe('30 h');
    expect(closingTime(72)).toBe('3 days');
    expect(duration(135)).toBe('2 h 15 min');
  });
});
