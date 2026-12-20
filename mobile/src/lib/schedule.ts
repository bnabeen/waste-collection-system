import type { MySchedule, PickupOccurrence } from '@/api/schedule';

const DAY_MS = 86_400_000;
const KATHMANDU_OFFSET_MS = (5 * 60 + 45) * 60_000;

/** Today's date in Kathmandu, YYYY-MM-DD. */
export function kathmanduToday(now = Date.now()): string {
  return new Date(now + KATHMANDU_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

const weekdayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short' });
const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** "Today", "Tomorrow" or "Tue, 22 Dec". */
export function pickupDay(iso: string, today = kathmanduToday()): string {
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  return `${weekdayShort(iso)}, ${dayMonth(iso)}`;
}

/** "7:00" → "7 AM" style start time, for "have it ready by …". */
export function readyBy(windowStart: string): string {
  const [h, m] = windowStart.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The next pickup that is not cancelled, if any. */
export function nextPickup(schedule: MySchedule | undefined): PickupOccurrence | undefined {
  return schedule?.upcoming.find((o) => !o.cancelled);
}

/** Home hero card text (Figma "NEXT PICKUP"). */
export function nextPickupHero(schedule: MySchedule | undefined, error?: string) {
  if (!schedule) {
    return { eyebrow: 'NEXT PICKUP', title: error ? 'Could not load' : 'Loading…', body: error ? 'Open Pickup days to try again.' : undefined };
  }
  if (!schedule.zone) {
    return { eyebrow: 'PICKUP DAYS', title: 'Not in a service zone', body: 'Your home is outside the zones we collect from.' };
  }
  const next = nextPickup(schedule);
  if (!next) {
    return { eyebrow: 'PICKUP DAYS', title: 'Not set yet', body: 'The municipality has not set pickup days for your area.' };
  }
  return {
    eyebrow: 'NEXT PICKUP',
    title: `${pickupDay(next.date)} · ${next.windowLabel}`,
    body: `${next.wasteLabel} · Have it ready by ${readyBy(next.windowStart)}`,
  };
}

/** The 7 days from today for the week calendar, with the days that have a pickup marked. */
export function weekStrip(schedule: MySchedule | undefined, today = kathmanduToday()) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const pickupDates = new Set((schedule?.upcoming ?? []).filter((o) => !o.cancelled).map((o) => o.date));
  const first = new Date(`${dates[0]}T00:00:00Z`);
  const last = new Date(`${dates[6]}T00:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long' });
  const monthLabel =
    month(first) === month(last) ? `${month(first)} ${first.getUTCFullYear()}` : `${month(first)} – ${month(last)} ${last.getUTCFullYear()}`;
  return {
    monthLabel,
    dates,
    weekdays: dates.map((d) => weekdayShort(d).slice(0, 1)),
    days: dates.map((d) => Number(d.slice(8, 10))),
    markedDays: dates.filter((d) => pickupDates.has(d)).map((d) => Number(d.slice(8, 10))),
  };
}
