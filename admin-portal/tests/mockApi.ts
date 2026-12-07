import type { Page, Route } from '@playwright/test';

// In-memory stand-in for the SafaiRoute API so the browser tests run without the backend.
// The real API is covered by backend/tests (Vitest + Supertest).
const areas = [
  { id: '11111111-1111-4111-8111-111111111111', code: 'WARD-A', name: 'Ward A' },
  { id: '22222222-2222-4222-8222-222222222222', code: 'WARD-B', name: 'Ward B' },
];
type U = { id: string; displayName: string; email: string | null; phone: string | null; status: string; primaryRole: string; serviceArea: (typeof areas)[number] | null; version: number; lastLoginAt: string | null; createdAt: string };
const user = (id: string, displayName: string, email: string | null, phone: string | null, primaryRole: string, area: number | null, status = 'ACTIVE'): U =>
  ({ id, displayName, email, phone, status, primaryRole, serviceArea: area === null ? null : areas[area], version: 1, lastLoginAt: null, createdAt: '2026-12-01T03:00:00Z' });
const withRoles = (u: U) => ({ ...u, roles: [{ role: u.primaryRole, serviceArea: u.serviceArea }] });

export async function mockApi(page: Page) {
  const users: U[] = [
    user('a0000000-0000-4000-8000-000000000001', 'Operations admin', 'admin@safairoute.local', null, 'ADMIN', null),
    user('a0000000-0000-4000-8000-000000000002', 'Team 02 collector', 'collector@safairoute.local', '9800000002', 'COLLECTOR', 0),
    user('a0000000-0000-4000-8000-000000000003', 'Resident 01', null, '9800000001', 'RESIDENT', 0),
  ];
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const body = req.postDataJSON?.() ?? null;
    if (path === '/me') return json(route, { user: withRoles(users.find(u => u.primaryRole === 'ADMIN')!) });
    if (path === '/service-areas') return json(route, { items: areas });
    if (path === '/auth/logout') return route.fulfill({ status: 204 });
    if (path === '/users' && req.method() === 'GET') {
      const status = url.searchParams.get('status');
      const q = url.searchParams.get('q')?.toLowerCase();
      const items = users.filter(u => (!status || u.status === status) && (!q || u.displayName.toLowerCase().includes(q))).map(withRoles);
      return json(route, { items, nextCursor: null });
    }
    if (path === '/staff-invitations') {
      const created = user(`b0000000-0000-4000-8000-00000000000${users.length}`, body.displayName, body.email, null, body.role, areas.findIndex(a => a.id === body.serviceAreaId), 'INVITED');
      if (body.serviceAreaId === null) created.serviceArea = null;
      users.unshift(created);
      return json(route, { user: withRoles(created), inviteUrl: 'http://127.0.0.1:5173/invite/test-token-0123456789abcdef', expiresAt: '2026-12-10T06:00:00Z' }, 201);
    }
    const m = /^\/users\/([^/]+)\/(access|suspend|reactivate)$/.exec(path);
    if (m) {
      const target = users.find(u => u.id === m[1])!;
      if (body.expectedVersion !== target.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'Changed by someone else.' } }, 409);
      if (m[2] === 'access') { target.primaryRole = body.role; target.serviceArea = areas.find(a => a.id === body.serviceAreaId) ?? null; }
      if (m[2] === 'suspend') target.status = 'SUSPENDED';
      if (m[2] === 'reactivate') target.status = 'ACTIVE';
      target.version += 1;
      return json(route, { user: withRoles(target) });
    }
    return json(route, { error: { code: 'NOT_FOUND', message: 'Unknown endpoint in mock.' } }, 404);
  });
}
