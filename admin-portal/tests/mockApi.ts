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
  const rect = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [w, n], [e, n], [e, s], [w, s]]] });
  const zones = [
    { id: 'c0000000-0000-4000-8000-000000000001', code: 'A1', name: 'Zone A1', serviceArea: areas[0], active: true, version: 1, boundary: rect(85.33, 27.672, 85.338, 27.679) as unknown, areaSqM: 616000, locationCount: 1 },
    { id: 'c0000000-0000-4000-8000-000000000002', code: 'B1', name: 'Zone B1', serviceArea: areas[1], active: true, version: 1, boundary: rect(85.338, 27.672, 85.346, 27.679) as unknown, areaSqM: 616000, locationCount: 0 },
  ];
  const locations = [{ id: 'd0000000-0000-4000-8000-000000000001', label: 'Home of Resident 01', address: null, latitude: 27.675, longitude: 85.334, zone: { id: zones[0].id, code: 'A1', name: 'Zone A1' }, serviceArea: areas[0], resident: { id: users[2].id, displayName: 'Resident 01' }, active: true, version: 1 }];
  // Same formula as backend/app/modules/reports/priority.py, with no waiting time and no missed history.
  const RISK: Record<string, number> = { ILLEGAL_DUMPING: 0.9, MISSED_COLLECTION: 0.6 };
  const AMOUNT: Record<string, number> = { SMALL: 0.33, MEDIUM: 0.66, LARGE: 1 };
  const scoreOf = (r: { urgency: number | null; status: string; category: string; wasteAmount: string }) => {
    if (!r.urgency || !['VERIFIED', 'ASSIGNED'].includes(r.status)) return null;
    const factors = [
      { key: 'urgency', label: 'Urgency', value: `${r.urgency} of 5`, weight: 0.3, normalized: r.urgency / 5 },
      { key: 'waitingTime', label: 'Waiting time', value: '0.0 h since verification', weight: 0.25, normalized: 0 },
      { key: 'wasteAmount', label: 'Estimated waste amount', value: r.wasteAmount.toLowerCase(), weight: 0.2, normalized: AMOUNT[r.wasteAmount] },
      { key: 'sanitationRisk', label: 'Sanitation risk', value: r.category.replace('_', ' ').toLowerCase(), weight: 0.15, normalized: RISK[r.category] },
      { key: 'missedHistory', label: 'Missed-collection history', value: '0 nearby in 30 days', weight: 0.1, normalized: 0 },
    ].map(f => ({ ...f, points: Math.round(f.normalized * f.weight * 1000) / 10 }));
    return { score: Math.round(factors.reduce((t, f) => t + f.normalized * f.weight * 100, 0) * 10) / 10, factors };
  };
  const report = (n: number, category: string, area: number, zone: number, status: string, urgency: number | null, description: string) => ({
    id: `e0000000-0000-4000-8000-00000000000${n}`, reference: `R-000${n}`, category, description, wasteAmount: 'MEDIUM', status,
    location: { latitude: 27.675, longitude: 85.334 + area * 0.008, accuracyM: 9, source: 'GPS' }, serviceArea: areas[area],
    zone: { id: zones[zone].id, code: zones[zone].code, name: zones[zone].name }, urgency, capturedAt: '2026-12-14T03:00:00Z', createdAt: '2026-12-14T03:01:00Z',
    verifiedAt: urgency ? '2026-12-14T04:00:00Z' : null, closedAt: null, photos: [], version: 1,
    reporter: { id: users[2].id, displayName: 'Resident 01', phone: '9800000001' }, assignedTo: null as { id: string; displayName: string } | null,
    history: [{ type: 'CREATED', status: 'SUBMITTED', message: 'Report received. The municipality will check it.', internalNote: null as string | null, at: '2026-12-14T03:01:00Z' }],
  });
  const reports = [
    report(1, 'ILLEGAL_DUMPING', 0, 0, 'SUBMITTED', null, 'Construction waste dumped beside the canal.'),
    report(2, 'MISSED_COLLECTION', 1, 1, 'VERIFIED', 3, 'Bins near the temple were not emptied.'),
  ];
  const reportSteps: Record<string, { from: string[]; to: string; message: (b: Record<string, string>) => string }> = {
    verify: { from: ['SUBMITTED'], to: 'VERIFIED', message: () => 'Checked and accepted by the municipality.' },
    reject: { from: ['SUBMITTED', 'VERIFIED'], to: 'REJECTED', message: b => `Not accepted: ${b.reason}` },
    assign: { from: ['VERIFIED', 'ASSIGNED'], to: 'ASSIGNED', message: () => 'A collection team has been assigned.' },
    close: { from: ['VERIFIED', 'ASSIGNED'], to: 'CLOSED', message: b => `Resolved: ${b.resolution}` },
  };
  // A collector's walk as the server stores it: kept readings plus one GPS jump and one poor reading.
  const fixAgo = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  const walk = [0, 1, 2, 3, 4, 5].map(i => ({
    latitude: 27.6822 - i * 0.0001, longitude: 85.334, accuracyM: 8, speedMps: 5, headingDeg: 180, recordedAt: fixAgo(60 - i * 10), accepted: true, rejectReason: null as string | null,
  }));
  walk.splice(3, 0, { ...walk[2], latitude: 27.6922, recordedAt: fixAgo(32), accepted: false, rejectReason: 'IMPOSSIBLE_JUMP' });
  walk.splice(5, 0, { ...walk[4], accuracyM: 55, recordedAt: fixAgo(22), accepted: false, rejectReason: 'POOR_ACCURACY' });
  const sharer = { id: users.find(u => u.primaryRole === 'COLLECTOR')?.id ?? 'c0000000-0000-4000-8000-000000000001', displayName: 'Team 02 collector' };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  // Street-map tiles: a blank 1×1 PNG, so tests need no internet and never load from OpenStreetMap.
  const blankTile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
  await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: blankTile }));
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
    if (path === '/zones' && req.method() === 'GET') return json(route, { items: zones });
    if (path === '/collection-locations') return json(route, { items: locations });
    if (path === '/zones' && req.method() === 'POST') {
      if (zones.some(z => z.code === body.code.toUpperCase())) return json(route, { error: { code: 'DUPLICATE', message: `Zone code ${body.code.toUpperCase()} is already used.` } }, 409);
      const created = { id: `c0000000-0000-4000-8000-00000000000${zones.length + 1}`, code: body.code.toUpperCase(), name: body.name, serviceArea: areas.find(a => a.id === body.serviceAreaId)!, active: true, version: 1, boundary: body.boundary, areaSqM: 500000, locationCount: 0 };
      zones.push(created);
      return json(route, { zone: created }, 201);
    }
    const z = /^\/zones\/([^/]+)$/.exec(path);
    if (z && req.method() === 'PATCH') {
      const target = zones.find(x => x.id === z[1])!;
      if (body.expectedVersion !== target.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'Changed by someone else.' } }, 409);
      if (body.name !== undefined) target.name = body.name;
      if (body.active !== undefined) target.active = body.active;
      if (body.boundary !== undefined) target.boundary = body.boundary;
      target.version += 1;
      return json(route, { zone: target });
    }
    if (path === '/reports' && req.method() === 'GET') return json(route, { items: reports.map(({ history: _history, ...r }) => ({ ...r, priority: scoreOf(r) })) });
    const rd = /^\/reports\/([^/]+)$/.exec(path);
    if (rd) { const found = reports.find(r => r.id === rd[1])!; return json(route, { report: { ...found, priority: scoreOf(found) } }); }
    const ra = /^\/reports\/([^/]+)\/(verify|reject|assign|close)$/.exec(path);
    if (ra) {
      const target = reports.find(r => r.id === ra[1])!;
      const step = reportSteps[ra[2]];
      if (body.expectedVersion !== target.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'This report was changed by someone else. Reload and try again.' } }, 409);
      if (!step.from.includes(target.status)) return json(route, { error: { code: 'INVALID_STATUS', message: 'Not allowed in this status.' } }, 409);
      if (ra[2] === 'verify') { target.urgency = body.urgency; target.verifiedAt = '2026-12-14T05:00:00Z'; }
      if (ra[2] === 'assign') { const c = users.find(u => u.id === body.collectorId)!; target.assignedTo = { id: c.id, displayName: c.displayName }; }
      if (ra[2] === 'reject' || ra[2] === 'close') target.closedAt = '2026-12-14T06:00:00Z';
      target.status = step.to;
      target.version += 1;
      target.history.push({ type: ra[2].toUpperCase(), status: step.to, message: step.message(body), internalNote: null, at: '2026-12-14T05:00:00Z' });
      return json(route, { report: { ...target, priority: scoreOf(target) } });
    }
    if (path === '/tracking/live') { const { accepted: _a, rejectReason: _r, ...position } = walk.at(-1)!; return json(route, { items: [{ collector: sharer, tripId: null, position }] }); }
    if (path === `/tracking/collectors/${sharer.id}/positions`) return json(route, { collector: sharer, points: walk });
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
