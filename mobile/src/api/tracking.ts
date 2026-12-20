import { api } from './client';

/** Mirrors backend/app/modules/tracking. */
export type GpsPoint = { latitude: number; longitude: number; accuracyM: number; speedMps?: number | null; headingDeg?: number | null; recordedAt: string };
export type SendResult = { accepted: number; rejected: Partial<Record<'POOR_ACCURACY' | 'IMPOSSIBLE_JUMP' | 'OUT_OF_ORDER' | 'STALE' | 'FUTURE_TIME', number>> };
export type Vehicle = {
  id: string;
  label: string;
  position: { latitude: number; longitude: number; accuracyM: number; speedMps: number | null; headingDeg: number | null; recordedAt: string };
  distanceM: number | null;
  etaMinutes: number | null;
  near: boolean;
};
export type MyVehicles = { home: { latitude: number; longitude: number } | null; vehicles: Vehicle[] };

export const trackingApi = {
  send: (points: GpsPoint[], tripId: string) => api<SendResult>('/tracking/positions', { method: 'POST', body: { points, tripId }, timeoutMs: 15_000 }),
  myVehicles: () => api<MyVehicles>('/tracking/my-vehicles'),
};
