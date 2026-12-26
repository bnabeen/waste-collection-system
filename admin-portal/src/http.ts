// HTTP client for the SafaiRoute API. Vite proxies /api to the backend (vite.config.ts),
// so the browser sees one origin and the HttpOnly session cookie just works.

import type { Boundary } from './geo';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { field: string; message: string }[],
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the SafaiRoute API. Check that the backend is running.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    // A protected call lost its session (expired, revoked or suspended): App shows sign-in.
    if (res.status === 401 && !path.startsWith('/auth/') && path !== '/me') window.dispatchEvent(new Event('auth:expired'));
    if (res.status >= 500 && !e) throw new ApiError(res.status, 'NETWORK', 'Cannot reach the SafaiRoute API. Check that the backend is running.');
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Something went wrong.', e?.details);
  }
  return data as T;
}

/** "Some fields are invalid." plus the field messages, for toasts. */
export function errorText(error: unknown) {
  if (!(error instanceof ApiError)) return 'Something went wrong.';
  return error.details?.length ? `${error.message} ${error.details.map(d => d.message).join(' ')}` : error.message;
}

// ───────── Types (DTOs from backend/app/modules/users/dto.py) ─────────

export type RoleCode = 'RESIDENT' | 'COLLECTOR' | 'SUPERVISOR' | 'ADMIN';
export type UserStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';
export type AreaRef = { id: string; code: string; name: string };
export type ApiUser = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  primaryRole: RoleCode | null;
  serviceArea: AreaRef | null;
  roles: { role: RoleCode; serviceArea: AreaRef | null }[];
  lastLoginAt: string | null;
  createdAt: string;
  version: number;
};

export const roleLabel: Record<RoleCode, string> = { RESIDENT: 'Resident', COLLECTOR: 'Collector', SUPERVISOR: 'Supervisor', ADMIN: 'Administrator' };
export const statusLabel: Record<UserStatus, string> = { INVITED: 'Invited', ACTIVE: 'Active', SUSPENDED: 'Suspended' };
export const isStaffAdmin = (u: ApiUser) => u.roles.some(r => r.role === 'ADMIN' || r.role === 'SUPERVISOR');
export const isAdmin = (u: ApiUser) => u.roles.some(r => r.role === 'ADMIN');

// ───────── Endpoints ─────────

export const authApi = {
  me: () => api<{ user: ApiUser }>('/me').then(r => r.user),
  login: (identifier: string, password: string) => api<{ user: ApiUser }>('/auth/login', { method: 'POST', body: { identifier, password, client: 'web' } }).then(r => r.user),
  logout: () => api<void>('/auth/logout', { method: 'POST' }),
};


export const usersApi = {
  serviceAreas: () => api<{ items: AreaRef[] }>('/service-areas').then(r => r.items),
  /** All users matching the filters (follows the cursor pages). */
  async list(filters: { q?: string; status?: UserStatus; serviceAreaId?: string }) {
    const items: ApiUser[] = [];
    let cursor: string | null = null;
    do {
      const params = new URLSearchParams({ limit: '100' });
      if (filters.q) params.set('q', filters.q);
      if (filters.status) params.set('status', filters.status);
      if (filters.serviceAreaId) params.set('serviceAreaId', filters.serviceAreaId);
      if (cursor) params.set('cursor', cursor);
      const page: { items: ApiUser[]; nextCursor: string | null } = await api(`/users?${params}`);
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && items.length < 1000);
    return items;
  },
  /** An account that can sign in at once with the starting password (POST /users). Phone or email is needed. */
  create: (body: { displayName: string; phone: string | null; email: string | null; role: RoleCode; serviceAreaId: string | null; password: string }) =>
    api<{ user: ApiUser }>('/users', { method: 'POST', body }).then(r => r.user),
  /** A new password chosen by the administrator; the person is signed out everywhere (POST /users/{id}/password). */
  setPassword: (id: string, password: string, expectedVersion: number) =>
    api<{ user: ApiUser }>(`/users/${id}/password`, { method: 'POST', body: { password, expectedVersion } }).then(r => r.user),
  updateAccess: (id: string, body: { role: RoleCode; serviceAreaId: string | null; expectedVersion: number }) => api<{ user: ApiUser; truckNote: string | null }>(`/users/${id}/access`, { method: 'PATCH', body }),
  suspend: (id: string, expectedVersion: number) => api<{ user: ApiUser }>(`/users/${id}/suspend`, { method: 'POST', body: { expectedVersion } }).then(r => r.user),
  reactivate: (id: string, expectedVersion: number) => api<{ user: ApiUser }>(`/users/${id}/reactivate`, { method: 'POST', body: { expectedVersion } }).then(r => r.user),
};

// ───────── Zones and collection locations (backend/app/modules/zones, locations) ─────────

export type ApiZone = {
  id: string;
  code: string;
  name: string;
  serviceArea: AreaRef;
  active: boolean;
  version: number;
  boundary: Boundary;
  areaSqM: number | null;
  locationCount: number;
};
export type ApiLocation = {
  id: string;
  label: string;
  address: string | null;
  latitude: number;
  longitude: number;
  zone: { id: string; code: string; name: string } | null;
  serviceArea: AreaRef;
  resident: { id: string; displayName: string } | null;
  active: boolean;
  version: number;
};

export const zonesApi = {
  list: () => api<{ items: ApiZone[] }>('/zones?includeInactive=true').then(r => r.items),
  locations: () => api<{ items: ApiLocation[] }>('/collection-locations?limit=1000').then(r => r.items),
  create: (body: { code: string; name: string; serviceAreaId: string; boundary: Boundary }) => api<{ zone: ApiZone }>('/zones', { method: 'POST', body }).then(r => r.zone),
  update: (id: string, body: { name?: string; boundary?: Boundary; active?: boolean; expectedVersion: number }) => api<{ zone: ApiZone }>(`/zones/${id}`, { method: 'PATCH', body }).then(r => r.zone),
};

// ───────── Citizen reports (mirrors backend/app/modules/reports/service.py `_dto`) ─────────

export type ReportStatus = 'SUBMITTED' | 'VERIFIED' | 'ASSIGNED' | 'CLOSED' | 'REJECTED';
export type PriorityFactor = { key: string; label: string; value: string; weight: number; normalized: number; points: number };
export type PriorityScore = { score: number; factors: PriorityFactor[] };
export type ApiReport = {
  id: string;
  reference: string;
  category: string;
  description: string;
  wasteAmount: 'SMALL' | 'MEDIUM' | 'LARGE';
  status: ReportStatus;
  location: { latitude: number; longitude: number; accuracyM: number | null; source: 'GPS' | 'HOME' };
  serviceArea: AreaRef;
  zone: AreaRef | null;
  urgency: number | null;
  capturedAt: string;
  createdAt: string;
  verifiedAt: string | null;
  closedAt: string | null;
  photos: { id: string; url: string; mimeType: string; sizeBytes: number }[];
  version: number;
  reporter?: { id: string; displayName: string; phone: string | null };
  assignedTo?: { id: string; displayName: string } | null;
  /** Algorithm stage 2 (staff only): set for VERIFIED and ASSIGNED reports, otherwise null. */
  priority?: PriorityScore | null;
  history?: { type: string; status: ReportStatus; message: string | null; internalNote?: string | null; at: string }[];
  /** Staff only: the live collection route the report is on. */
  route?: { id: string; reference: string; status: string } | null;
};

type Versioned = { expectedVersion: number; internalNote?: string };
/** Mirrors on_report_assigned in backend/app/modules/routing/service.py. */
export type AssignRouteUpdate = {
  added: boolean;
  reason: 'ADDED' | 'ALREADY_ON_ROUTE' | 'NO_LIVE_ROUTE' | 'ROUTE_FULL' | 'NOT_PLANNABLE' | 'NOT_ASSIGNED';
  message: string | null;
  route?: { id: string; reference: string };
  summary?: string;
};
const reportAction = (id: string, action: string, body: object) => api<{ report: ApiReport }>(`/reports/${id}/${action}`, { method: 'POST', body }).then(r => r.report);

export const reportsApi = {
  list: () => api<{ items: ApiReport[] }>('/reports?limit=500').then(r => r.items),
  get: (id: string) => api<{ report: ApiReport }>(`/reports/${id}`).then(r => r.report),
  /** Verifying may put a high-priority request straight onto a live route (`routeUpdate`). */
  verify: (id: string, body: Versioned & { urgency: number }) =>
    api<{ report: ApiReport; routeUpdate: { route: { id: string; reference: string }; summary: string } | null }>(`/reports/${id}/verify`, { method: 'POST', body }),
  reject: (id: string, body: Versioned & { reason: string }) => reportAction(id, 'reject', body),
  /** Assigning to a collector who is out on a route adds it to that route; `routeUpdate.message` says what happened. */
  assign: (id: string, body: Versioned & { collectorId: string }) =>
    api<{ report: ApiReport; routeUpdate: AssignRouteUpdate }>(`/reports/${id}/assign`, { method: 'POST', body }),
  close: (id: string, body: Versioned & { resolution: string }) => reportAction(id, 'close', body),
};

// ───────── Vehicle tracking (mirrors backend/app/modules/tracking/service.py) ─────────

export type RejectReason = 'POOR_ACCURACY' | 'IMPOSSIBLE_JUMP' | 'OUT_OF_ORDER' | 'STALE' | 'FUTURE_TIME';
export type TrackPosition = { latitude: number; longitude: number; accuracyM: number; speedMps: number | null; headingDeg: number | null; recordedAt: string };
export type LiveVehicle = { collector: { id: string; displayName: string }; tripId: string | null; position: TrackPosition };
export type TrackPoint = TrackPosition & { accepted: boolean; rejectReason: RejectReason | null };

export const trackingApi = {
  live: () => api<{ items: LiveVehicle[] }>('/tracking/live').then(r => r.items),
  track: (collectorId: string, hours = 12) => api<{ collector: { id: string; displayName: string }; points: TrackPoint[] }>(`/tracking/collectors/${collectorId}/positions?hours=${hours}`),
  /** The kept readings snapped to roads (OSRM map matching); `note` says why when there is no line. */
  roadPath: (collectorId: string, hours = 12) => api<{ lines: [number, number][][]; note: string | null }>(`/tracking/collectors/${collectorId}/road-path?hours=${hours}`),
};

// ───────── Vehicles (mirrors backend/app/modules/fleet/service.py `_dto`) ─────────

export type LatLng = { latitude: number; longitude: number };
export type VehicleStatus = 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
export type ApiVehicle = {
  id: string;
  registrationNumber: string;
  label: string;
  capacityKg: number;
  status: VehicleStatus;
  onRoute: { id: string; reference: string; status: RouteStatus } | null;
  serviceArea: AreaRef;
  driver: { id: string; displayName: string; phone: string | null } | null;
  depot: LatLng | null;
  version: number;
  createdAt: string;
};
export type DriverOption = {
  id: string; displayName: string; phone: string | null; vehicle: { id: string; registrationNumber: string } | null;
  onRoute: { id: string; reference: string; status: RouteStatus } | null;
};
export type VehicleBody = {
  registrationNumber: string; label: string; capacityKg: number; serviceAreaId: string; driverId: string | null; depot: LatLng | null; status: VehicleStatus;
};

export const fleetApi = {
  list: () => api<{ items: ApiVehicle[] }>('/vehicles').then(r => r.items),
  drivers: (serviceAreaId: string) => api<{ items: DriverOption[] }>(`/vehicles/drivers?serviceAreaId=${serviceAreaId}`).then(r => r.items),
  create: (body: VehicleBody) => api<{ vehicle: ApiVehicle }>('/vehicles', { method: 'POST', body }).then(r => r.vehicle),
  update: (id: string, body: Partial<VehicleBody> & { expectedVersion: number }) => api<{ vehicle: ApiVehicle }>(`/vehicles/${id}`, { method: 'PATCH', body }).then(r => r.vehicle),
};

// ───────── Collection routes (mirrors backend/app/modules/routing/service.py `get_route`) ─────────

export type RouteStatus = 'PROPOSED' | 'PUBLISHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type StopStatus = 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED';
export type RevisionReason = 'INITIAL' | 'NEW_HIGH_PRIORITY_REQUEST' | 'ROAD_BLOCKAGE' | 'VEHICLE_BREAKDOWN' | 'DELAY' | 'CAPACITY_THRESHOLD' | 'MANUAL_EDIT' | 'MANUAL_REOPTIMIZE';
export type IncidentKind = 'NEW_HIGH_PRIORITY_REQUEST' | 'ROAD_BLOCKAGE' | 'VEHICLE_BREAKDOWN' | 'DELAY' | 'CAPACITY_THRESHOLD' | 'OTHER';
export type StopItem =
  | { kind: 'REPORT'; demandKg: number; priority: number; report: { id: string; reference: string; category: string; description: string; wasteAmount: string; status: ReportStatus; reporterPhone?: string | null } | null }
  | { kind: 'HOUSEHOLD'; demandKg: number; priority: number; household: { id: string; label: string } };
export type ApiStop = {
  id: string; sequence: number; kind: 'COLLECT' | 'UNLOAD'; label: string; status: StopStatus; revision: number; location: LatLng;
  demandKg: number; priority: number; serviceS: number; legDistanceM: number; legDurationS: number; plannedArrival: string;
  arrivedAt: string | null; completedAt: string | null; collectedKg: number | null; note: string | null; items: StopItem[];
};
export type Unassigned = { label: string; demandKg: number; priority: number; reason: string; items: string[]; location: LatLng };
export type ApiRevision = {
  revision: number; reason: RevisionReason; reasonLabel: string; createdAt: string; start: LatLng & { source: string };
  distanceM: number; durationS: number; loadKg: number; distanceSource: 'OSRM' | 'ESTIMATE'; unassigned: Unassigned[]; notes: string[];
  incidentId: string | null;
};
export type ApiIncident = {
  id: string; kind: IncidentKind; status: 'OPEN' | 'RESOLVED'; note: string | null; outcome: string | null; location: LatLng | null;
  radiusM: number | null; delayMinutes: number | null; loadPercent: number | null; routeId: string | null;
  reportedBy: { id: string; displayName: string } | null; createdAt: string; resolvedAt: string | null;
};
/** One collected or skipped collection stop (`GET /collection-log`, mirrors `routing/service.py` `collection_log`). */
export type CollectionEntry = {
  id: string; status: 'COMPLETED' | 'SKIPPED'; at: string; arrivedAt: string | null; label: string; sequence: number;
  route: { id: string; reference: string }; serviceArea: { id: string; name: string };
  vehicle: { id: string; registrationNumber: string }; driver: { id: string; displayName: string };
  plannedKg: number; collectedKg: number | null; note: string | null;
  reports: { id: string; reference: string; category: string }[]; households: number;
};
export type RouteSummary = {
  id: string; reference: string; status: RouteStatus; revision: number; serviceArea: AreaRef;
  vehicle: { id: string; registrationNumber: string; label: string; capacityKg: number }; driver: { id: string; displayName: string };
  shiftStart: string; shiftEnd: string; progress: { total: number; completed: number; skipped: number; pending: number };
  plannedDistanceM: number; distanceSource: 'OSRM' | 'ESTIMATE' | null; unassignedCount: number;
  createdAt: string; publishedAt: string | null; startedAt: string | null; completedAt: string | null; version: number;
};
export type ApiRoute = RouteSummary & {
  settings: { clusterRadiusM?: number; includeHouseholds?: boolean; endedBy?: string; takenOverFrom?: string };
  stops: ApiStop[]; path: [number, number][]; revisions: ApiRevision[]; incidents: ApiIncident[];
  vehiclePosition: (LatLng & { recordedAt: string }) | null;
};
export type DemandPreview = {
  demands: { key: string; label: string; latitude: number; longitude: number; demandKg: number; priority: number }[];
  clusters: { label: string; latitude: number; longitude: number; demandKg: number; priority: number; radiusM: number; items: string[] }[];
  blockages: { latitude: number; longitude: number; radiusM: number }[];
};
export type PlanBody = { serviceAreaId: string; vehicleId: string; includeHouseholds: boolean; clusterRadiusM: number; shiftEnd?: string };
export type IncidentBody = { kind: Exclude<IncidentKind, 'NEW_HIGH_PRIORITY_REQUEST'>; note?: string; location?: LatLng; radiusM?: number; delayMinutes?: number; loadPercent?: number };

const routeCall = (path: string, method: string, body?: unknown) => api<{ route: ApiRoute }>(path, { method, body }).then(r => r.route);

export const routesApi = {
  /** What the collection teams collected or skipped in the last `days` days, newest first. */
  collectionLog: (days = 30) => api<{ items: CollectionEntry[] }>(`/collection-log?days=${days}&limit=500`).then(r => r.items),
  list: (status?: 'LIVE' | RouteStatus) => api<{ items: RouteSummary[] }>(`/routes?limit=100${status ? `&status=${status}` : ''}`).then(r => r.items),
  get: (id: string) => api<{ route: ApiRoute }>(`/routes/${id}`).then(r => r.route),
  demand: (serviceAreaId: string, includeHouseholds: boolean, radiusM: number) =>
    api<DemandPreview>(`/routes/demand?serviceAreaId=${serviceAreaId}&includeHouseholds=${includeHouseholds}&radiusM=${radiusM}`),
  plan: (body: PlanBody) => routeCall('/routes/plan', 'POST', body),
  /** `driverId` hands today's route to another collector of the ward; left out, the truck's own driver gets it. */
  publish: (id: string, expectedVersion: number, driverId?: string) => routeCall(`/routes/${id}/publish`, 'POST', { expectedVersion, ...(driverId ? { driverId } : {}) }),
  cancel: (id: string, expectedVersion: number) => routeCall(`/routes/${id}/cancel`, 'POST', { expectedVersion }),
  reoptimize: (id: string, expectedVersion: number, includeNewRequests = true) => routeCall(`/routes/${id}/reoptimize`, 'POST', { expectedVersion, includeNewRequests }),
  reorder: (id: string, stopIds: string[], expectedVersion: number) => routeCall(`/routes/${id}/order`, 'PUT', { stopIds, expectedVersion }),
  incident: (id: string, body: IncidentBody) => api<{ incident: ApiIncident; route: ApiRoute }>(`/routes/${id}/incidents`, { method: 'POST', body }),
  resolveIncident: (id: string) => api<{ incident: ApiIncident }>(`/route-incidents/${id}/resolve`, { method: 'POST' }).then(r => r.incident),
};

// ───────── Statistics (mirrors backend/app/modules/analytics/service.py `summary`) ─────────

export type StatsDay = { date: string; collected: number; skipped: number; notReached: number; collectedKg: number; reportsSent: number; reportsClosed: number };
export type Statistics = {
  period: { from: string; to: string; timeZone: string }; asOf: string;
  collection: { collected: number; skipped: number; notReached: number; pending: number; cancelled: number; completionRate: number | null; collectedKg: number; onTimeRate: number | null };
  routes: { total: number; completed: number; cancelled: number; live: number; plannedDistanceM: number; gpsDistanceM: number; replans: { reason: string; label: string; count: number }[] };
  reports: {
    sent: number; requests: number; complaints: number; closed: number; openNow: number; medianHoursToClose: number | null;
    byCategory: { category: string; label: string; sent: number; closed: number; rejected: number; open: number }[];
  };
  daily: StatsDay[];
  vehicles: {
    id: string; registrationNumber: string; label: string; routes: number; stopsCollected: number; stopsMissed: number; collectedKg: number;
    plannedDistanceM: number; gpsDistanceM: number; workMinutes: number; averageLoad: number | null;
  }[];
  areas: { id: string; name: string; reportsSent: number; reportsClosed: number; openNow: number; routes: number; stopsCollected: number; stopsMissed: number; collectedKg: number }[];
};

export const analyticsApi = {
  /** Dates are YYYY-MM-DD in Kathmandu, both included. */
  summary: (from: string, to: string, serviceAreaId?: string) => api<Statistics>(`/analytics/summary?from=${from}&to=${to}${serviceAreaId ? `&serviceAreaId=${serviceAreaId}` : ''}`),
};

// ───────── Notifications (backend app/modules/notifications) ─────────

export interface ApiNotification {
  id: string; kind: string; title: string; body: string;
  reportId: string | null; routeId: string | null; createdAt: string; readAt: string | null;
}
export interface Inbox { items: ApiNotification[]; unreadCount: number }

export const notificationsApi = {
  list: (limit = 20) => api<Inbox>(`/notifications?limit=${limit}`),
  read: (id: string) => api<{ notification: ApiNotification; unreadCount: number }>(`/notifications/${id}/read`, { method: 'POST' }),
  readAll: () => api<{ unreadCount: number }>('/notifications/read-all', { method: 'POST' }),
};

// ───────── Pickup schedules (mirrors backend/app/modules/schedules/service.py `_dto`, `_occurrences`) ─────────

export type WasteType = 'MIXED' | 'ORGANIC' | 'RECYCLABLE';
export type ZoneRef = { id: string; code: string; name: string };
export type ApiSchedule = {
  id: string; zone: ZoneRef; serviceArea: AreaRef; wasteType: WasteType; wasteLabel: string; kind: 'WEEKLY' | 'ONE_OFF';
  weekdays: number[]; startsOn: string; endsOn: string | null; windowStart: string; windowEnd: string; windowLabel: string;
  summary: string; note: string | null; active: boolean; nextPickup: string | null; cancellations: { date: string; reason: string }[];
  version: number; createdAt: string;
};
export type PickupOccurrence = {
  date: string; dateLabel: string; scheduleId: string; zone: ZoneRef; serviceArea: AreaRef; wasteType: WasteType; wasteLabel: string;
  windowStart: string; windowEnd: string; windowLabel: string; note: string | null; cancelled: boolean; cancelReason: string | null;
};
export type ScheduleBody = {
  zoneId: string; wasteType: WasteType; kind: 'WEEKLY' | 'ONE_OFF'; weekdays: number[]; startsOn: string; endsOn: string | null;
  windowStart: string; windowEnd: string; note: string | null;
};
export type SchedulePatch = Partial<Omit<ScheduleBody, 'zoneId' | 'kind'>> & { clearEndsOn?: boolean; active?: boolean; expectedVersion: number };

export const schedulesApi = {
  list: () => api<{ items: ApiSchedule[] }>('/schedules?includeInactive=true').then(r => r.items),
  calendar: (days = 7) => api<{ from: string; days: number; items: PickupOccurrence[] }>(`/schedules/calendar?days=${days}`).then(r => r.items),
  create: (body: ScheduleBody) => api<{ schedule: ApiSchedule }>('/schedules', { method: 'POST', body }).then(r => r.schedule),
  update: (id: string, body: SchedulePatch) => api<{ schedule: ApiSchedule }>(`/schedules/${id}`, { method: 'PATCH', body }).then(r => r.schedule),
  cancel: (id: string, date: string, reason: string) => api<{ schedule: ApiSchedule }>(`/schedules/${id}/cancellations`, { method: 'POST', body: { date, reason } }).then(r => r.schedule),
  restore: (id: string, date: string) => api<{ schedule: ApiSchedule }>(`/schedules/${id}/cancellations/${date}`, { method: 'DELETE' }).then(r => r.schedule),
};
