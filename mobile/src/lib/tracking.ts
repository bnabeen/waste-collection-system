import type { Vehicle } from '@/api/tracking';

export function secondsAgo(iso: string, now = Date.now()) {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
}

export function agoLabel(seconds: number) {
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

export function distanceLabel(m: number) {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

/** One line for the resident, e.g. "1.2 km away · about 6 min". */
export function vehicleSummary(v: Vehicle) {
  if (v.near) return 'Nearby now. Bring your waste out.';
  if (v.distanceM == null) return 'On the road in your area';
  return `${distanceLabel(v.distanceM)} away · about ${v.etaMinutes} min`;
}
