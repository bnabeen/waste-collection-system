import { api } from './client';
import type { ReportCategory, ReportStatus, WasteAmount } from './reports';

/**
 * The driver's side of route planning. DTOs from get_route() in
 * backend/app/modules/routing/service.py (drivers get no reporter phone numbers). Keep them in sync.
 */
export type RouteStatus = 'PROPOSED' | 'PUBLISHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
/** REPLACED stops belong to an older revision and are never in `stops`. */
export type StopStatus = 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED';
/** COLLECT: a collection point. UNLOAD: drive to the depot to empty the vehicle (added when it fills up). */
export type StopKind = 'COLLECT' | 'UNLOAD';

type Point = { latitude: number; longitude: number };

export type StopItem =
  | {
      kind: 'REPORT';
      demandKg: number;
      priority: number;
      report: { id: string; reference: string; category: ReportCategory; description: string; wasteAmount: WasteAmount; status: ReportStatus } | null;
    }
  | { kind: 'HOUSEHOLD'; demandKg: number; priority: number; household: { id: string; label: string } };

export type RouteStop = {
  id: string;
  sequence: number;
  kind: StopKind;
  label: string;
  status: StopStatus;
  revision: number;
  location: Point;
  demandKg: number;
  priority: number;
  serviceS: number;
  legDistanceM: number;
  legDurationS: number;
  plannedArrival: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
  collectedKg: number | null;
  note: string | null;
  items: StopItem[];
};

export type RouteRevision = {
  revision: number;
  reason: string;
  reasonLabel: string;
  createdAt: string;
  distanceM: number;
  durationS: number;
  distanceSource: 'OSRM' | 'ESTIMATE';
  notes: string[];
};

export type DriverRoute = {
  id: string;
  reference: string; // "RT-0003"
  status: RouteStatus;
  revision: number;
  serviceArea: { id: string; code: string; name: string };
  vehicle: { id: string; registrationNumber: string; label: string | null; capacityKg: number };
  driver: { id: string; displayName: string };
  shiftStart: string | null;
  shiftEnd: string | null;
  progress: { total: number; completed: number; skipped: number; pending: number };
  plannedDistanceM: number;
  distanceSource: 'OSRM' | 'ESTIMATE' | null;
  publishedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  version: number;
  stops: RouteStop[];
  /** Road path as [latitude, longitude] pairs. */
  path: [number, number][];
  revisions: RouteRevision[];
};

/** A problem on the road (IncidentIn in backend/app/modules/routing/schemas.py). */
export type IncidentBody = {
  kind: 'ROAD_BLOCKAGE' | 'DELAY' | 'CAPACITY_THRESHOLD' | 'VEHICLE_BREAKDOWN' | 'OTHER';
  note?: string;
  /** Where the road is blocked; left out, the server uses the truck's last GPS reading. */
  location?: Point;
  delayMinutes?: number;
  loadPercent?: number;
};

const stopPath = (routeId: string, stopId: string, action: string) =>
  `/routes/${encodeURIComponent(routeId)}/stops/${encodeURIComponent(stopId)}/${action}`;
const routeOf = (r: { route: DriverRoute }) => r.route;

export const routesApi = {
  /** The driver's live route, else the one they finished today, else null. */
  mine: () => api<{ route: DriverRoute | null }>('/routes/mine').then((r) => r.route),
  start: (routeId: string) => api<{ route: DriverRoute }>(`/routes/${encodeURIComponent(routeId)}/start`, { method: 'POST' }).then(routeOf),
  arrive: (routeId: string, stopId: string) => api<{ route: DriverRoute }>(stopPath(routeId, stopId, 'arrive'), { method: 'POST' }).then(routeOf),
  complete: (routeId: string, stopId: string, body: { collectedKg?: number; note?: string }) =>
    api<{ route: DriverRoute }>(stopPath(routeId, stopId, 'complete'), { method: 'POST', body }).then(routeOf),
  skip: (routeId: string, stopId: string, reason: string) =>
    api<{ route: DriverRoute }>(stopPath(routeId, stopId, 'skip'), { method: 'POST', body: { reason } }).then(routeOf),
  /** Report a problem; the route is re-planned at once. `outcome` says what changed. */
  incident: (routeId: string, body: IncidentBody) =>
    api<{ incident: { id: string; outcome: string | null }; route: DriverRoute }>(`/routes/${encodeURIComponent(routeId)}/incidents`, { method: 'POST', body }),
};
