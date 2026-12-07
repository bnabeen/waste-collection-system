import { api } from './client';
import { tokenStore } from './tokenStore';

export type RoleCode = 'RESIDENT' | 'COLLECTOR' | 'SUPERVISOR' | 'ADMIN';
export type AreaRef = { id: string; code: string; name: string };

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

  register: (input: { displayName: string; phone: string; serviceAreaId: string; password: string }) =>
    api<SessionResponse>('/auth/register', { method: 'POST', auth: false, body: { ...input, client: 'mobile' } }).then(keep),

  me: () => api<{ user: AccountUser }>('/me').then((r) => r.user),

  async logout() {
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } finally {
      await tokenStore.clear();
    }
  },

  serviceAreas: () => api<{ items: AreaRef[] }>('/service-areas', { auth: false }).then((r) => r.items),
};
