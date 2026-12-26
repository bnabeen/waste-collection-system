import type { StatsDay } from './http';

/** Pure helpers of the Statistics page (periods, grouping days into bars, axis ticks, number text). */

export type PeriodKey = '7' | '30' | '90' | 'custom';

/** A calendar date in Kathmandu as YYYY-MM-DD, `daysAgo` days before `now`. */
export const kathmanduDate = (now: Date, daysAgo = 0) =>
  new Date(now.getTime() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });

/** First and last day (both included) of a preset period ending today. */
export const presetPeriod = (days: number, now = new Date()) => ({ from: kathmanduDate(now, days - 1), to: kathmanduDate(now) });

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const dayText = (d: Date, year = false) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

export type Bucket = Omit<StatsDay, 'date'> & { key: string; label: string; title: string };

/** One bar per day up to a month, per week (from Sunday, the Nepali week) up to half a year, then per month. */
export function toBuckets(days: StatsDay[]): { unit: 'day' | 'week' | 'month'; buckets: Bucket[] } {
  const unit = days.length <= 31 ? 'day' : days.length <= 184 ? 'week' : 'month';
  const groups = new Map<string, StatsDay[]>();
  for (const d of days) {
    const at = utc(d.date);
    if (unit === 'week') at.setUTCDate(at.getUTCDate() - at.getUTCDay());
    const key = unit === 'month' ? d.date.slice(0, 7) : at.toISOString().slice(0, 10);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const buckets = [...groups].map(([key, group]) => {
    const sum = (k: keyof Omit<StatsDay, 'date'>) => group.reduce((t, d) => t + d[k], 0);
    const first = utc(group[0].date), last = utc(group.at(-1)!.date);
    return {
      key,
      label: unit === 'month' ? first.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short' }) : dayText(first),
      title: group.length === 1 ? dayText(first, true) : `${dayText(first)} – ${dayText(last, true)}`,
      collected: sum('collected'), skipped: sum('skipped'), notReached: sum('notReached'), collectedKg: sum('collectedKg'),
      reportsSent: sum('reportsSent'), reportsClosed: sum('reportsClosed'),
    };
  });
  return { unit, buckets };
}

/** Whole-number axis ticks from 0 up to a round number that is at least `max`. */
export function axisTicks(max: number): number[] {
  if (max <= 4) return Array.from({ length: Math.max(1, Math.ceil(max)) + 1 }, (_, i) => i);
  const rough = max / 4, power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= rough && Number.isInteger(s)) ?? 10 * power);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

export const percent = (rate: number | null) => rate == null ? '—' : `${Math.round(rate * 100)}%`;
export const count = (n: number) => n.toLocaleString('en-US');
export const kg = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`;
export const km = (metres: number) => `${(metres / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
export const duration = (minutes: number) => minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
/** Time to close a report: hours up to two days, then days. */
export const closingTime = (hours: number | null) => hours == null ? '—' : hours < 1 ? 'Under 1 h' : hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`;
