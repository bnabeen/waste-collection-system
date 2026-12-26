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

/** Made-up statistics that add up: 3 stops collected and 1 skipped on the last day, nothing for Ward B. */
function statistics(q: URLSearchParams) {
  const from = q.get('from')!, to = q.get('to')!, none = q.get('serviceAreaId') === areas[1].id;
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const daily = Array.from({ length: n }, (_, i) => {
    const last = i === n - 1 && !none, before = i === n - 3 && !none;
    return { date: new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), collected: last ? 3 : before ? 4 : 0, skipped: last ? 1 : 0, notReached: before ? 2 : 0, collectedKg: last ? 60.5 : before ? 80 : 0, reportsSent: last ? 2 : before ? 5 : 0, reportsClosed: last ? 3 : 0 };
  });
  return {
    period: { from, to, timeZone: 'Asia/Kathmandu' }, asOf: new Date().toISOString(),
    collection: none ? { collected: 0, skipped: 0, notReached: 0, pending: 0, cancelled: 0, completionRate: null, collectedKg: 0, onTimeRate: null } : { collected: 7, skipped: 1, notReached: 2, pending: 0, cancelled: 1, completionRate: 0.7, collectedKg: 140.5, onTimeRate: 0.857 },
    routes: none ? { total: 0, completed: 0, cancelled: 0, live: 0, plannedDistanceM: 0, gpsDistanceM: 0, replans: [] } : { total: 2, completed: 2, cancelled: 0, live: 0, plannedDistanceM: 9400, gpsDistanceM: 8700, replans: [{ reason: 'DELAY', label: 'Significant delay', count: 1 }] },
    reports: { sent: none ? 0 : 7, requests: none ? 0 : 3, complaints: none ? 0 : 4, closed: none ? 0 : 3, openNow: none ? 0 : 2, medianHoursToClose: none ? null : 26,
      byCategory: [{ category: 'ADDITIONAL_COLLECTION', label: 'Additional collection', sent: none ? 0 : 7, closed: none ? 0 : 3, rejected: 0, open: none ? 0 : 4 }] },
    daily,
    vehicles: none ? [] : [{ id: 'v1', registrationNumber: 'BA 1 KHA 1234', label: 'Tipper 1', routes: 2, stopsCollected: 7, stopsMissed: 3, collectedKg: 140.5, plannedDistanceM: 9400, gpsDistanceM: 8700, workMinutes: 135, averageLoad: 0.05 }],
    areas: none ? [] : [{ id: areas[0].id, name: areas[0].name, reportsSent: 7, reportsClosed: 3, openNow: 2, routes: 2, stopsCollected: 7, stopsMissed: 3, collectedKg: 140.5 }],
  };
}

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
  // Fleet and collection routes (backend/app/modules/fleet, routing): one vehicle in Ward A, demand of two points.
  const collector = users[1];
  type V = { id: string; registrationNumber: string; label: string; capacityKg: number; status: string; onRoute: { id: string; reference: string; status: string } | null; serviceArea: (typeof areas)[number]; driver: { id: string; displayName: string; phone: string | null } | null; depot: { latitude: number; longitude: number } | null; version: number; createdAt: string };
  const vehicles: V[] = [{ id: 'f0000000-0000-4000-8000-000000000001', registrationNumber: 'BA 1 KHA 1234', label: 'Tipper 1', capacityKg: 1500, status: 'AVAILABLE', onRoute: null, serviceArea: areas[0], driver: { id: collector.id, displayName: collector.displayName, phone: collector.phone }, depot: { latitude: 27.673, longitude: 85.333 }, version: 1, createdAt: '2026-12-14T03:00:00Z' }];
  const demands = [
    { key: 'report:r9', label: 'R-0009 Overflowing bin', latitude: 27.6745, longitude: 85.3345, demandKg: 25, priority: 62.5 },
    { key: 'location:l1', label: 'Home of Resident 01', latitude: 27.675, longitude: 85.334, demandKg: 5, priority: 0 },
  ];
  const routes: Record<string, unknown>[] = [];
  const LIVE_STATUSES = ['PUBLISHED', 'IN_PROGRESS'];
  const routeStop = (d: (typeof demands)[number], n: number, revision: number) => ({
    id: `s${revision}-${n}`, sequence: n + 1, kind: 'COLLECT', label: d.label, status: 'PENDING', revision, location: { latitude: d.latitude, longitude: d.longitude },
    demandKg: d.demandKg, priority: d.priority, serviceS: 105, legDistanceM: 300, legDurationS: 72, plannedArrival: new Date(Date.now() + (n + 1) * 300_000).toISOString(),
    arrivedAt: null, completedAt: null, collectedKg: null, note: null,
    items: [d.key.startsWith('report') ? { kind: 'REPORT', demandKg: d.demandKg, priority: d.priority, report: { id: 'e9', reference: 'R-0009', category: 'OVERFLOWING_BIN', description: 'Bin overflowing.', wasteAmount: 'MEDIUM', status: 'VERIFIED', reporterPhone: null } }
      : { kind: 'HOUSEHOLD', demandKg: d.demandKg, priority: d.priority, household: { id: 'l1', label: d.label } }],
  });
  const revisionOf = (n: number, reason: string, reasonLabel: string, notes: string[] = []) => ({
    revision: n, reason, reasonLabel, createdAt: new Date().toISOString(), start: { latitude: 27.673, longitude: 85.333, source: 'DEPOT' }, distanceM: 600, durationS: 400,
    loadKg: 30, distanceSource: 'ESTIMATE', unassigned: [], notes, incidentId: null,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const summary = (r: any) => { const { stops, path: _p, revisions: _r, incidents: _i, settings: _s, vehiclePosition: _v, ...rest } = r; return { ...rest, progress: { total: stops.length, completed: stops.filter((s: { status: string }) => s.status === 'COMPLETED').length, skipped: 0, pending: stops.filter((s: { status: string }) => s.status === 'PENDING').length } }; };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const syncVehicle = (r: any) => { const v = vehicles.find(x => x.id === r.vehicle.id)!; v.onRoute = LIVE_STATUSES.includes(r.status) ? { id: r.id, reference: r.reference, status: r.status } : null; };
  const busy = new Set<string>();
  // Collectors of Ward A who may drive: the truck's own driver and a spare one with no truck.
  const drivers = () => [
    { id: collector.id, displayName: collector.displayName, phone: collector.phone, vehicle: { id: vehicles[0].id, registrationNumber: vehicles[0].registrationNumber } },
    { id: 'a0000000-0000-4000-8000-0000000000c5', displayName: 'Team 05 collector', phone: '9800000005', vehicle: null },
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const full = (r: any) => ({ ...r, progress: summary(r).progress });

  const notifications = [
    { id: 'n0000000-0000-4000-8000-000000000001', kind: 'STAFF_NEW_REPORT', title: 'New report to check', body: 'R-0001: Illegal dumping in zone A1 (large amount).', reportId: reports[0].id, routeId: null, createdAt: '2026-12-20T04:00:00Z', readAt: null as string | null },
    { id: 'n0000000-0000-4000-8000-000000000002', kind: 'STAFF_NEW_REPORT', title: 'New report to check', body: 'R-0002: Missed collection in zone A1.', reportId: reports[1].id, routeId: null, createdAt: '2026-12-19T04:00:00Z', readAt: '2026-12-19T05:00:00Z' as string | null },
  ];
  const unreadCount = () => notifications.filter(n => !n.readAt).length;
  // Pickup schedules: one weekly schedule in zone A1 every day, so "today" always has a pickup.
  const ktmToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
  const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const schedules = [{
    id: 'f0000000-0000-4000-8000-000000000001', zone: { id: zones[0].id, code: 'A1', name: 'Zone A1' }, serviceArea: areas[0], wasteType: 'MIXED', wasteLabel: 'Mixed waste',
    kind: 'WEEKLY', weekdays: [1, 2, 3, 4, 5, 6, 7], startsOn: '2026-12-01', endsOn: null as string | null, windowStart: '07:00', windowEnd: '09:00', windowLabel: '7–9 AM',
    summary: 'Every day, 7–9 AM', note: null as string | null, active: true, nextPickup: ktmToday() as string | null, cancellations: [] as { date: string; reason: string }[], version: 1, createdAt: '2026-12-01T03:00:00Z',
  }];
  const occurrences = (days: number) => Array.from({ length: days }, (_, i) => addDays(ktmToday(), i)).flatMap(date => schedules.filter(s => s.active && s.weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay() || 7)).map(s => {
    const c = s.cancellations.find(x => x.date === date);
    return { date, dateLabel: date, scheduleId: s.id, zone: s.zone, serviceArea: s.serviceArea, wasteType: s.wasteType, wasteLabel: s.wasteLabel, windowStart: s.windowStart, windowEnd: s.windowEnd, windowLabel: s.windowLabel, note: s.note, cancelled: !!c, cancelReason: c?.reason ?? null };
  }));
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  // Google Maps is never loaded in tests (no internet, no key use), so maps fall back to OpenStreetMap;
  // its tiles are blocked too, and the shapes are still drawn.
  await page.route('https://maps.googleapis.com/**', route => route.abort());
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const body = req.postDataJSON?.() ?? null;
    if (path === '/me') return json(route, { user: withRoles(users.find(u => u.primaryRole === 'ADMIN')!) });
    if (path === '/service-areas') return json(route, { items: areas });
    if (path === '/notifications') return json(route, { items: notifications, unreadCount: unreadCount() });
    if (path === '/notifications/read-all') { notifications.forEach(n => { n.readAt ??= '2026-12-20T05:00:00Z'; }); return json(route, { unreadCount: 0 }); }
    const readOne = path.match(/^\/notifications\/([^/]+)\/read$/);
    if (readOne) {
      const n = notifications.find(x => x.id === readOne[1]);
      if (!n) return json(route, { error: { code: 'NOT_FOUND', message: 'Notification not found.', requestId: 'test', details: [] } }, 404);
      n.readAt ??= '2026-12-20T05:00:00Z';
      return json(route, { notification: n, unreadCount: unreadCount() });
    }
    if (path === '/schedules' && req.method() === 'GET') return json(route, { items: schedules });
    if (path === '/schedules/calendar') return json(route, { from: ktmToday(), days: Number(url.searchParams.get('days') ?? 14), items: occurrences(Number(url.searchParams.get('days') ?? 14)) });
    if (path === '/schedules' && req.method() === 'POST') {
      const zone = zones.find(z => z.id === body.zoneId)!;
      const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const created = { ...schedules[0], id: `f0000000-0000-4000-8000-00000000000${schedules.length + 1}`, zone: { id: zone.id, code: zone.code, name: zone.name }, serviceArea: zone.serviceArea,
        wasteType: body.wasteType, wasteLabel: body.wasteType === 'MIXED' ? 'Mixed waste' : body.wasteType === 'ORGANIC' ? 'Organic (kitchen) waste' : 'Dry waste and recyclables',
        kind: body.kind, weekdays: body.weekdays, startsOn: body.startsOn, windowStart: body.windowStart, windowEnd: body.windowEnd, windowLabel: `${body.windowStart}–${body.windowEnd}`,
        summary: `Every ${body.weekdays.map((d: number) => names[d - 1]).join(' and ')}, ${body.windowStart}–${body.windowEnd}`, note: body.note, nextPickup: body.startsOn, cancellations: [] };
      schedules.push(created);
      return json(route, { schedule: created }, 201);
    }
    const cancelMatch = path.match(/^\/schedules\/([^/]+)\/cancellations(?:\/(.+))?$/);
    if (cancelMatch) {
      const s = schedules.find(x => x.id === cancelMatch[1])!;
      if (req.method() === 'POST') s.cancellations.push({ date: body.date, reason: body.reason });
      else s.cancellations = s.cancellations.filter(c => c.date !== cancelMatch[2]);
      return json(route, { schedule: s }, req.method() === 'POST' ? 201 : 200);
    }
    if (path === '/auth/logout') return route.fulfill({ status: 204 });
    if (path === '/users' && req.method() === 'GET') {
      const status = url.searchParams.get('status');
      const q = url.searchParams.get('q')?.toLowerCase();
      const items = users.filter(u => (!status || u.status === status) && (!q || u.displayName.toLowerCase().includes(q))).map(withRoles);
      return json(route, { items, nextCursor: null });
    }
    if (path === '/users' && req.method() === 'POST') {
      if (users.some(u => (body.phone && u.phone === body.phone) || (body.email && u.email === body.email))) return json(route, { error: { code: 'ACCOUNT_EXISTS', message: 'An account with this phone number already exists.' } }, 409);
      const created = user(`b0000000-0000-4000-8000-00000000000${users.length}`, body.displayName, body.email, body.phone, body.role, areas.findIndex(a => a.id === body.serviceAreaId));
      if (body.serviceAreaId === null) created.serviceArea = null;
      users.unshift(created);
      return json(route, { user: withRoles(created) }, 201);
    }
    const pw = /^\/users\/([^/]+)\/password$/.exec(path);
    if (pw) {
      const target = users.find(u => u.id === pw[1])!;
      Object.assign(target, { status: target.status === 'INVITED' ? 'ACTIVE' : target.status, version: target.version + 1 });
      return json(route, { user: withRoles(target) });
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
      const routeUpdate = ra[2] === 'assign' ? { added: false, reason: 'NO_LIVE_ROUTE', message: `${target.assignedTo!.displayName} has no route out now, so it is not on their phone yet. Plan a route to send it.` } : undefined;
      return json(route, { report: { ...target, priority: scoreOf(target) }, ...(routeUpdate ? { routeUpdate } : {}) });
    }
    if (path === '/vehicles' && req.method() === 'GET') return json(route, { items: vehicles });
    if (path === '/vehicles/drivers') return json(route, { items: drivers().map(d => ({ ...d, onRoute: (() => { const r = routes.find(x => LIVE_STATUSES.includes(x.status as string) && x.driver.id === d.id); return r ? { id: r.id, reference: r.reference, status: r.status } : null; })() })) });
    if (path === '/vehicles' && req.method() === 'POST') {
      if (vehicles.some(v => v.registrationNumber === body.registrationNumber.toUpperCase())) return json(route, { error: { code: 'VALIDATION_FAILED', message: 'Some fields are invalid.', details: [{ field: 'registrationNumber', message: 'Another vehicle already has this registration number.' }] } }, 422);
      const created: V = { id: `f0000000-0000-4000-8000-00000000000${vehicles.length + 1}`, registrationNumber: body.registrationNumber.toUpperCase(), label: body.label, capacityKg: body.capacityKg, status: body.status, onRoute: null, serviceArea: areas.find(a => a.id === body.serviceAreaId)!, driver: null, depot: body.depot, version: 1, createdAt: '2026-12-14T05:00:00Z' };
      vehicles.push(created);
      return json(route, { vehicle: created }, 201);
    }
    const vp = /^\/vehicles\/([^/]+)$/.exec(path);
    if (vp && req.method() === 'PATCH') {
      const v = vehicles.find(x => x.id === vp[1])!;
      if (body.expectedVersion !== v.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'Changed by someone else.' } }, 409);
      Object.assign(v, { label: body.label ?? v.label, capacityKg: body.capacityKg ?? v.capacityKg, status: body.status ?? v.status, depot: body.depot === undefined ? v.depot : body.depot, version: v.version + 1 });
      if (body.driverId === null) v.driver = null;
      return json(route, { vehicle: v });
    }
    if (path === '/collection-log') {
      return json(route, { items: [{
        id: 'c0000000-0000-4000-8000-000000000001', status: 'COMPLETED', at: new Date().toISOString(), arrivedAt: new Date().toISOString(), label: 'Tole 4 roadside pile', sequence: 1,
        route: { id: '90000000-0000-4000-8000-000000000009', reference: 'RT-0009' }, serviceArea: { id: areas[0].id, name: areas[0].name },
        vehicle: { id: vehicles[0].id, registrationNumber: vehicles[0].registrationNumber }, driver: { id: 'd0000000-0000-4000-8000-000000000001', displayName: 'Ram Collector' },
        plannedKg: 25, collectedKg: 22, note: null, reports: [{ id: 'r0000000-0000-4000-8000-000000000001', reference: 'R-0001', category: 'ROADSIDE_WASTE' }], households: 1,
      }] });
    }
    if (path === '/routes' && req.method() === 'GET') {
      const status = url.searchParams.get('status');
      return json(route, { items: routes.filter(r => !status || (status === 'LIVE' ? LIVE_STATUSES.includes(r.status as string) : r.status === status)).map(summary) });
    }
    if (path === '/routes/demand') {
      const free = demands.filter(d => !busy.has(d.key) && (url.searchParams.get('includeHouseholds') === 'true' || d.key.startsWith('report')));
      return json(route, { demands: url.searchParams.get('serviceAreaId') === areas[0].id ? free : [], clusters: url.searchParams.get('serviceAreaId') === areas[0].id && free.length ? [{ label: free.length > 1 ? `${free[0].label} + ${free.length - 1} nearby` : free[0].label, latitude: free[0].latitude, longitude: free[0].longitude, demandKg: free.reduce((t, d) => t + d.demandKg, 0), priority: free[0].priority, radiusM: 60, items: free.map(d => d.key) }] : [], blockages: [] });
    }
    if (path === '/routes/plan') {
      const v = vehicles.find(x => x.id === body.vehicleId)!;
      const free = demands.filter(d => !busy.has(d.key) && (body.includeHouseholds || d.key.startsWith('report')));
      if (!free.length) return json(route, { error: { code: 'NO_DEMAND', message: 'Nothing is waiting to be collected in this ward.' } }, 409);
      const n = routes.length + 1;
      const created = {
        id: `90000000-0000-4000-8000-00000000000${n}`, reference: `RT-000${n}`, status: 'PROPOSED', revision: 1, serviceArea: v.serviceArea,
        vehicle: { id: v.id, registrationNumber: v.registrationNumber, label: v.label, capacityKg: v.capacityKg }, driver: { id: v.driver!.id, displayName: v.driver!.displayName },
        shiftStart: new Date().toISOString(), shiftEnd: body.shiftEnd, plannedDistanceM: 600, distanceSource: 'ESTIMATE', unassignedCount: 0,
        createdAt: new Date().toISOString(), publishedAt: null, startedAt: null, completedAt: null, version: 1,
        settings: { clusterRadiusM: body.clusterRadiusM, includeHouseholds: body.includeHouseholds }, stops: free.map((d, i) => routeStop(d, i, 1)),
        path: [[27.673, 85.333], [27.6745, 85.3345], [27.675, 85.334]], revisions: [revisionOf(1, 'INITIAL', 'First plan')], incidents: [] as unknown[], vehiclePosition: null,
      };
      routes.unshift(created);
      return json(route, { route: full(created) }, 201);
    }
    const rg = /^\/routes\/([^/]+)(?:\/(publish|cancel|reoptimize|order|incidents))?$/.exec(path);
    if (rg) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = routes.find(x => x.id === rg[1]) as any;
      if (!rg[2]) return json(route, { route: full(r) });
      if (rg[2] !== 'incidents' && body.expectedVersion !== r.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'This route was changed by someone else. Reload and try again.' } }, 409);
      const revise = (reason: string, label: string, notes: string[] = []) => { r.revision += 1; r.revisions.push(revisionOf(r.revision, reason, label, notes)); };
      if (rg[2] === 'publish') { const d = drivers().find(x => x.id === body.driverId); if (d) r.driver = { id: d.id, displayName: d.displayName }; r.status = 'PUBLISHED'; r.publishedAt = new Date().toISOString(); r.stops.forEach((s: { items: { kind: string }[]; label: string }) => busy.add(demands.find(d => d.label === s.label)!.key)); }
      if (rg[2] === 'cancel') { r.status = 'CANCELLED'; busy.clear(); }
      if (rg[2] === 'reoptimize') revise('MANUAL_REOPTIMIZE', 'Re-optimized by staff');
      if (rg[2] === 'order') { r.stops = body.stopIds.map((id: string, i: number) => ({ ...r.stops.find((s: { id: string }) => s.id === id), sequence: i + 1 })); revise('MANUAL_EDIT', 'Edited by staff'); }
      r.version += 1;
      syncVehicle(r);
      if (rg[2] === 'incidents') {
        const incident = { id: `i${r.incidents.length + 1}`, kind: body.kind, status: body.kind === 'ROAD_BLOCKAGE' ? 'OPEN' : 'RESOLVED', note: body.note ?? null, outcome: `Revision ${r.revision + 1}: 1 stop(s) re-planned.`, location: body.location ?? null, radiusM: body.radiusM ?? null, delayMinutes: body.delayMinutes ?? null, loadPercent: body.loadPercent ?? null, routeId: r.id, reportedBy: { id: users[0].id, displayName: users[0].displayName }, createdAt: new Date().toISOString(), resolvedAt: null };
        r.incidents.unshift(incident);
        revise(body.kind === 'DELAY' ? 'DELAY' : body.kind, body.kind === 'DELAY' ? 'Significant delay' : 'Road blockage', body.kind === 'DELAY' ? [`Planned from ${body.delayMinutes} minutes from now because of the reported delay.`] : []);
        return json(route, { incident, route: full(r) }, 201);
      }
      return json(route, { route: full(r) });
    }
    const ri = /^\/route-incidents\/([^/]+)\/resolve$/.exec(path);
    if (ri) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const incident = routes.flatMap((r: any) => r.incidents).find((i: { id: string }) => i.id === ri[1]) as any;
      incident.status = 'RESOLVED';
      return json(route, { incident });
    }
    if (path === '/tracking/live') { const { accepted: _a, rejectReason: _r, ...position } = walk.at(-1)!; return json(route, { items: [{ collector: sharer, tripId: null, position }] }); }
    if (path === `/tracking/collectors/${sharer.id}/positions`) return json(route, { collector: sharer, points: walk });
    if (path === `/tracking/collectors/${sharer.id}/road-path`) return json(route, { lines: [walk.filter(p => p.accepted).map(p => [p.latitude, p.longitude])], note: null });
    if (path === '/analytics/summary') return json(route, statistics(url.searchParams));
    const m = /^\/users\/([^/]+)\/(access|suspend|reactivate)$/.exec(path);
    if (m) {
      const target = users.find(u => u.id === m[1])!;
      if (body.expectedVersion !== target.version) return json(route, { error: { code: 'VERSION_CONFLICT', message: 'Changed by someone else.' } }, 409);
      if (m[2] === 'access') { target.primaryRole = body.role; target.serviceArea = areas.find(a => a.id === body.serviceAreaId) ?? null; }
      if (m[2] === 'suspend') target.status = 'SUSPENDED';
      if (m[2] === 'reactivate') target.status = 'ACTIVE';
      target.version += 1;
      return json(route, m[2] === 'access' ? { user: withRoles(target), truckNote: null } : { user: withRoles(target) });
    }
    return json(route, { error: { code: 'NOT_FOUND', message: 'Unknown endpoint in mock.' } }, 404);
  });
}
