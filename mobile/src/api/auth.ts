import { api } from './client';
import { tokenStore } from './tokenStore';

export type RoleCode = 'RESIDENT' | 'COLLECTOR' | 'SUPERVISOR' | 'ADMIN';
export type AreaRef = { id: string; code: string; name: string };
export type LatLng = { latitude: number; longitude: number };
export type ZoneMatch = { zone: AreaRef; serviceArea: AreaRef };

/** Account returned by POST /auth/login, POST /auth/register and GET /me. */
export type AccountUser = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  primaryRole: RoleCode | null;
  serviceArea: AreaRef | null;
  version: number;
};

type SessionResponse = { user: AccountUser; session: { token: string; expiresAt: string } };

async function keep(res: SessionResponse) {
  await tokenStore.set(res.session.token);
  return res.user;
}

export const authApi = {
  login: (identifier: string, password: string) =>
    api<SessionResponse>('/auth/login', { method: 'POST', auth: false, body: { identifier, password, client: 'mobile' } }).then(keep),

  /** Send `location` (the zone and ward are found from it) or `serviceAreaId` (picked from the list). */
  register: (input: {
    displayName: string;
    phone: string;
    password: string;
    location?: LatLng;
    serviceAreaId?: string;
  }) => api<SessionResponse>('/auth/register', { method: 'POST', auth: false, body: { ...input, client: 'mobile' } }).then(keep),

  me: () => api<{ user: AccountUser }>('/me').then((r) => r.user),

  async logout() {
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } finally {
      await tokenStore.clear();
    }
  },

  serviceAreas: () => api<{ items: AreaRef[] }>('/service-areas', { auth: false }).then((r) => r.items),

  /** The zone and ward containing a point. 404 OUTSIDE_SERVICE_AREA if it is outside every zone. */
  locate: (point: LatLng) =>
    api<ZoneMatch>(`/zones/locate?latitude=${point.latitude}&longitude=${point.longitude}`, { auth: false }),
};
