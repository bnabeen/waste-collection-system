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
  invitation: (token: string) => api<{ invitation: { email: string; displayName: string; role: RoleCode; serviceArea: string | null; expiresAt: string } }>(`/invitations/${encodeURIComponent(token)}`).then(r => r.invitation),
  acceptInvitation: (token: string, password: string) => api<{ user: ApiUser }>(`/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', body: { password } }).then(r => r.user),
};

export type InviteResult = { user: ApiUser; inviteUrl: string; expiresAt: string };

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
  invite: (body: { displayName: string; email: string; role: Exclude<RoleCode, 'RESIDENT'>; serviceAreaId: string | null }) => api<InviteResult>('/staff-invitations', { method: 'POST', body }),
  reissueInvite: (id: string) => api<InviteResult>(`/users/${id}/invitations`, { method: 'POST' }),
  updateAccess: (id: string, body: { role: RoleCode; serviceAreaId: string | null; expectedVersion: number }) => api<{ user: ApiUser }>(`/users/${id}/access`, { method: 'PATCH', body }).then(r => r.user),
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
};

type Versioned = { expectedVersion: number; internalNote?: string };
const reportAction = (id: string, action: string, body: object) => api<{ report: ApiReport }>(`/reports/${id}/${action}`, { method: 'POST', body }).then(r => r.report);

export const reportsApi = {
  list: () => api<{ items: ApiReport[] }>('/reports?limit=500').then(r => r.items),
  get: (id: string) => api<{ report: ApiReport }>(`/reports/${id}`).then(r => r.report),
  verify: (id: string, body: Versioned & { urgency: number }) => reportAction(id, 'verify', body),
  reject: (id: string, body: Versioned & { reason: string }) => reportAction(id, 'reject', body),
  assign: (id: string, body: Versioned & { collectorId: string }) => reportAction(id, 'assign', body),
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
};
