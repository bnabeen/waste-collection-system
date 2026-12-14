import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, FormDialog, type Column, type ModalSpec } from './components';
import { GoogleMap, type LngLat, type MapShape } from './googleMap';
import {
  ApiError, errorText, fleetApi, routesApi, usersApi,
  type ApiRoute, type ApiStop, type ApiVehicle, type AreaRef, type DemandPreview, type IncidentBody, type LatLng, type RouteStatus, type RouteSummary,
} from './http';
import { CATEGORY_LABEL } from './reports';

const POLL_MS = 10_000;
export const ROUTE_STATUS: Record<RouteStatus, string> = {
  PROPOSED: 'Proposed (not sent)', PUBLISHED: 'Sent to driver', IN_PROGRESS: 'On the road', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
};
const STOP_STATUS = { PENDING: 'To do', ARRIVED: 'Crew at stop', COMPLETED: 'Collected', SKIPPED: 'Skipped' } as const;
const STOP_COLOUR = { PENDING: '#176b47', ARRIVED: '#e6a23c', COMPLETED: '#8a9a91', SKIPPED: '#a3271b' } as const;
const INCIDENT_LABEL: Record<string, string> = {
  NEW_HIGH_PRIORITY_REQUEST: 'New high-priority request', ROAD_BLOCKAGE: 'Road blockage', VEHICLE_BREAKDOWN: 'Vehicle breakdown',
  DELAY: 'Delay', CAPACITY_THRESHOLD: 'Vehicle nearly full', OTHER: 'Other problem',
};
const live = (s: RouteStatus) => s === 'PUBLISHED' || s === 'IN_PROGRESS';
const time = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit' }) : '—';
const dayTime = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const km = (m: number) => m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
const mins = (s: number) => `${Math.round(s / 60)} min`;
const ll = (p: LatLng): LngLat => [p.longitude, p.latitude];
const priorityColour = (p: number) => p >= 50 ? '#a3271b' : p >= 20 ? '#e6a23c' : '#176b47';

/** "27.69, 85.36" → LatLng, or an Error with a readable message. */
export function parseLatLng(text: string): LatLng {
  const parts = text.split(/[\s,]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts.some(n => !Number.isFinite(n))) throw new Error('Write the point as "latitude, longitude".');
  const [latitude, longitude] = parts;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error('That point is outside valid latitude / longitude ranges.');
  return { latitude, longitude };
}

type Row = { id: string; reference: string; vehicle: string; driver: string; status: string; progress: string; distance: string; revision: string; created: string };
const columns: Column<Row>[] = [
  { label: 'Route', key: 'reference', width: 90 }, { label: 'Vehicle', key: 'vehicle', width: 130 }, { label: 'Driver', key: 'driver', width: 140 },
  { label: 'Status', key: 'status', width: 140 }, { label: 'Stops done', key: 'progress', width: 100 }, { label: 'Distance', key: 'distance', width: 90 },
  { label: 'Revision', key: 'revision', width: 80 }, { label: 'Created', key: 'created', width: 120 },
];

/**
 * Collection routes (proposal §5.3.1 steps 3–6, §5.3.3 steps 3–5): see what is waiting, generate an
 * optimized route for a vehicle, review and publish it, follow it live, and re-plan when something happens.
 */
export function RoutesPanel({ notify, vehiclesVersion }: { notify: (text: string) => void; vehiclesVersion: number }) {
  const [routes, setRoutes] = useState<RouteSummary[] | null>(null);
  const [vehicles, setVehicles] = useState<ApiVehicle[]>([]);
  const [areas, setAreas] = useState<AreaRef[]>([]);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get('route') ?? '');
  const [route, setRoute] = useState<ApiRoute | null>(null);
  const [filter, setFilter] = useState<'' | 'LIVE' | RouteStatus>('');

  const load = useCallback(async () => {
    try {
      const [r, v] = await Promise.all([routesApi.list(), fleetApi.list()]);
      setRoutes(r); setVehicles(v); setLoadError('');
    } catch (e) { setLoadError(errorText(e)); }
  }, []);
  useEffect(() => { load(); usersApi.serviceAreas().then(setAreas).catch(() => setAreas([])); }, [load, vehiclesVersion]);
  useEffect(() => { const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  const current = selected || routes?.find(r => live(r.status))?.id || routes?.[0]?.id || '';
  const summary = routes?.find(r => r.id === current);
  useEffect(() => {
    if (!current) { setRoute(null); return; }
    let cancelled = false;
    routesApi.get(current).then(r => { if (!cancelled) setRoute(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [current, summary?.version, summary?.progress.completed]);

  const shown = useMemo(() => (routes ?? []).filter(r => !filter || (filter === 'LIVE' ? live(r.status) : r.status === filter)), [routes, filter]);
  const rows = useMemo<Row[]>(() => shown.map(r => ({
    id: r.id, reference: r.reference, vehicle: r.vehicle.registrationNumber, driver: r.driver.displayName, status: ROUTE_STATUS[r.status],
    progress: `${r.progress.completed + r.progress.skipped} / ${r.progress.total}`, distance: km(r.plannedDistanceM), revision: String(r.revision), created: dayTime(r.createdAt),
  })), [shown]);

  const opened = (r: ApiRoute) => { setSelected(r.id); setRoute(r); load(); };

  if (loadError && !routes) return <Card><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></Card>;
  if (!routes) return <p role="status">Loading routes…</p>;
  return <>
    <PlanCard areas={areas} vehicles={vehicles} notify={notify} onPlanned={opened} routesKey={routes.map(r => `${r.id}:${r.version}`).join()} />
    <Card className="routes-panel">
      <div className="panel-head"><h2>Collection routes</h2>
        <select aria-label="Filter routes" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="">All routes</option><option value="LIVE">Live now</option>{(Object.keys(ROUTE_STATUS) as RouteStatus[]).map(s => <option key={s} value={s}>{ROUTE_STATUS[s]}</option>)}</select>
      </div>
      {routes.length ? <DataTable label="Collection routes" columns={columns} rows={rows} selected={current} onSelect={r => setSelected(r.id)} rowLabel={r => `route ${r.reference}`} />
        : <p>No routes yet. Generate one above.</p>}
    </Card>
    {route && route.id === current && <RouteDetail route={route} notify={notify} onChange={opened} />}
  </>;
}

// ───────── Plan a route (stages 3 and 4) ─────────

/** `routesKey` changes whenever a route changes, which can release or reserve waiting demand. */
function PlanCard({ areas, vehicles, notify, onPlanned, routesKey }: { areas: AreaRef[]; vehicles: ApiVehicle[]; notify: (t: string) => void; onPlanned: (r: ApiRoute) => void; routesKey: string }) {
  const [areaId, setAreaId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [households, setHouseholds] = useState(true);
  const [radius, setRadius] = useState(75);
  const [hours, setHours] = useState(8);
  const [demand, setDemand] = useState<DemandPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const ward = areaId || areas[0]?.id || '';
  const usable = vehicles.filter(v => v.serviceArea.id === ward);
  const vehicle = usable.find(v => v.id === vehicleId) ?? usable.find(v => v.status === 'AVAILABLE' && !v.onRoute && v.driver) ?? usable[0];

  useEffect(() => {
    if (!ward) return;
    let cancelled = false;
    const get = () => routesApi.demand(ward, households, radius).then(d => { if (!cancelled) setDemand(d); }).catch(() => undefined);
    get();
    const t = setInterval(get, POLL_MS * 3);
    return () => { cancelled = true; clearInterval(t); };
  }, [ward, households, radius, routesKey]);

  const shapes = useMemo<MapShape[]>(() => !demand ? [] : [
    ...demand.blockages.map((b, i): MapShape => ({ kind: 'circle', id: `block-${i}`, center: ll(b), radiusM: b.radiusM, color: '#a3271b', fillOpacity: 0.25 })),
    ...demand.clusters.filter(c => c.items.length > 1).map((c, i): MapShape => ({ kind: 'circle', id: `cluster-${i}`, center: ll(c), radiusM: Math.max(c.radiusM, 15), color: '#176b47', fillOpacity: 0.12 })),
    ...demand.demands.map((d): MapShape => ({ kind: 'dot', id: d.key, at: ll(d), color: d.key.startsWith('report') ? priorityColour(d.priority) : '#50675c', size: d.key.startsWith('report') ? 12 : 8, title: `${d.label} · ${d.demandKg} kg · priority ${d.priority}` })),
    ...usable.filter(v => v.depot).map((v): MapShape => ({ kind: 'dot', id: `depot-${v.id}`, at: ll(v.depot!), color: '#5b3fa3', size: 14, label: `Depot · ${v.registrationNumber}`, labelColor: '#5b3fa3' })),
  ], [demand, usable]);
  const fit = useMemo<LngLat[]>(() => [...(demand?.demands ?? []).map(ll), ...usable.filter(v => v.depot).map(v => ll(v.depot!))], [demand, usable]);

  async function plan() {
    if (!vehicle) return;
    setBusy(true);
    try {
      const r = await routesApi.plan({ serviceAreaId: ward, vehicleId: vehicle.id, includeHouseholds: households, clusterRadiusM: radius, shiftEnd: new Date(Date.now() + hours * 3600_000).toISOString() });
      notify(`${r.reference} proposed: ${r.stops.length} stops, ${km(r.plannedDistanceM)}${r.unassignedCount ? `, ${r.unassignedCount} left for later` : ''}. Review it, then publish.`);
      onPlanned(r);
    } catch (e) { notify(errorText(e)); } finally { setBusy(false); }
  }

  const requests = demand?.demands.filter(d => d.key.startsWith('report')) ?? [];
  const blocked = vehicle && (vehicle.status !== 'AVAILABLE' || vehicle.onRoute || !vehicle.driver);
  return <Card className="routes-panel">
    <h2>Plan a route</h2>
    <p>Verified requests are grouped into collection points (stage 3), then ordered for one vehicle from where it is now with Google OR-Tools, within its capacity and shift (stage 4). The plan is a proposal until you publish it.</p>
    <div className="toolbar">
      <select aria-label="Ward" value={ward} onChange={e => { setAreaId(e.target.value); setVehicleId(''); }}>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <select aria-label="Vehicle" value={vehicle?.id ?? ''} onChange={e => setVehicleId(e.target.value)}>{!usable.length && <option value="">No vehicles in this ward</option>}{usable.map(v => <option key={v.id} value={v.id}>{v.registrationNumber} · {v.capacityKg} kg{v.driver ? ` · ${v.driver.displayName}` : ' · no driver'}{v.onRoute ? ` · on ${v.onRoute.reference}` : ''}{v.status !== 'AVAILABLE' ? ' · unavailable' : ''}</option>)}</select>
      <select aria-label="Shift length" value={hours} onChange={e => setHours(Number(e.target.value))}>{[2, 4, 6, 8, 10].map(h => <option key={h} value={h}>{h} h shift</option>)}</select>
      <select aria-label="Grouping radius" value={radius} onChange={e => setRadius(Number(e.target.value))}>{[30, 50, 75, 100, 150].map(r => <option key={r} value={r}>Group within {r} m</option>)}</select>
      <label className="toggle"><input type="checkbox" checked={households} onChange={e => setHouseholds(e.target.checked)} /> Include households (regular round)</label>
      <Button primary disabled={busy || !vehicle || !!blocked} onClick={plan}>{busy ? 'Optimizing…' : 'Generate route'}</Button>
    </div>
    {blocked && <p role="note">{vehicle?.onRoute ? `${vehicle.registrationNumber} is already on ${vehicle.onRoute.reference}.` : !vehicle?.driver ? `${vehicle?.registrationNumber} has no driver. Edit the vehicle below.` : `${vehicle?.registrationNumber} is not available.`}</p>}
    {demand && <p>{requests.length} verified request{requests.length === 1 ? '' : 's'} waiting{households ? ` and ${demand.demands.length - requests.length} household${demand.demands.length - requests.length === 1 ? '' : 's'}` : ''}, grouped into {demand.clusters.length} collection point{demand.clusters.length === 1 ? '' : 's'}{demand.blockages.length ? ` · ${demand.blockages.length} road blockage${demand.blockages.length === 1 ? '' : 's'} open` : ''}.</p>}
    <GoogleMap className="route-map" height={360} fit={fit} shapes={shapes} label={`Waiting demand: ${demand?.demands.length ?? 0} points in ${demand?.clusters.length ?? 0} collection points.`} />
    <div className="track-legend"><span className="dot" style={{ background: '#a3271b' }} />Priority 50+ <span className="dot" style={{ background: '#e6a23c' }} />20–50 <span className="dot" style={{ background: '#176b47' }} />below 20 <span className="dot" style={{ background: '#50675c' }} />Household <span className="dot" style={{ background: '#5b3fa3' }} />Depot</div>
  </Card>;
}

// ───────── One route ─────────

function RouteDetail({ route, notify, onChange }: { route: ApiRoute; notify: (t: string) => void; onChange: (r: ApiRoute) => void }) {
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const latest = route.revisions.at(-1);
  const pending = route.stops.filter(s => s.status === 'PENDING');
  const editable = route.status === 'PROPOSED' || live(route.status);

  async function act(call: () => Promise<ApiRoute>, done: (r: ApiRoute) => string) {
    setBusy(true);
    try { const r = await call(); onChange(r); setModal(null); setOrder(null); notify(done(r)); }
    catch (e) {
      notify(errorText(e));
      if (e instanceof ApiError && ['VERSION_CONFLICT', 'ROUTE_UPDATED'].includes(e.code)) onChange(await routesApi.get(route.id));
    } finally { setBusy(false); }
  }
  const incident = (body: IncidentBody) => act(async () => { const res = await routesApi.incident(route.id, body); notify(res.incident.outcome ?? ''); return res.route; }, () => `${INCIDENT_LABEL[body.kind]} recorded on ${route.reference}.`);
  const nextStop = pending[0];
  const here = route.vehiclePosition ?? nextStop?.location;

  function problem(kind: IncidentBody['kind']) {
    const note = { name: 'note', label: 'What happened', value: '' };
    const specs: Record<IncidentBody['kind'], ModalSpec> = {
      ROAD_BLOCKAGE: {
        title: 'Report a road blockage', submitLabel: 'Re-plan around it', note: 'Every live route in this ward is re-planned to avoid the area. Stops inside it wait until you mark the blockage cleared.',
        fields: [{ name: 'where', label: 'Where (latitude, longitude)', value: here ? `${here.latitude.toFixed(6)}, ${here.longitude.toFixed(6)}` : '' }, { name: 'radius', label: 'Blocked radius (m)', value: '50', type: 'number' }, note],
        submit: async v => { let location: LatLng; try { location = parseLatLng(v.where); } catch (e) { notify((e as Error).message); return; } await incident({ kind, location, radiusM: Number(v.radius), note: v.note }); },
      },
      VEHICLE_BREAKDOWN: {
        title: 'Report a vehicle breakdown', submitLabel: 'Hand over the route', note: 'The route ends here, the vehicle is set to maintenance, and the remaining stops go to the nearest available vehicle of the ward with a driver.',
        fields: [note], submit: v => incident({ kind, note: v.note }),
      },
      DELAY: {
        title: 'Report a delay', submitLabel: 'Re-plan', note: 'The remaining stops are re-planned from the vehicle’s position, starting after the delay. Stops that no longer fit the shift wait for the next route.',
        fields: [{ name: 'minutes', label: 'Held up for (minutes)', value: '20', type: 'number' }, note], submit: v => incident({ kind, delayMinutes: Number(v.minutes), note: v.note }),
      },
      CAPACITY_THRESHOLD: {
        title: 'Vehicle nearly full', submitLabel: 'Re-plan', note: 'At 90 % or more the vehicle unloads at its depot first, then continues with the remaining stops.',
        fields: [{ name: 'percent', label: 'How full (%)', value: '90', type: 'number' }, note], submit: v => incident({ kind, loadPercent: Number(v.percent), note: v.note }),
      },
      OTHER: { title: 'Record another problem', submitLabel: 'Record', fields: [note], submit: v => incident({ kind, note: v.note }) },
    };
    setModal(specs[kind]);
  }

  // Map: the route line, numbered stops coloured by status, the vehicle, open blockages, what was left out.
  const shapes = useMemo<MapShape[]>(() => {
    const out: MapShape[] = [];
    if (route.path.length > 1) out.push({ kind: 'line', id: 'path', path: route.path.map(([lat, lng]) => [lng, lat]), color: '#1a73e8', weight: 5 });
    for (const i of route.incidents) if (i.kind === 'ROAD_BLOCKAGE' && i.status === 'OPEN' && i.location) out.push({ kind: 'circle', id: `block-${i.id}`, center: ll(i.location), radiusM: i.radiusM ?? 50, color: '#a3271b', fillOpacity: 0.3 });
    for (const [n, u] of (latest?.unassigned ?? []).entries()) out.push({ kind: 'dot', id: `left-${n}`, at: ll(u.location), color: '#ffffff', size: 12, label: 'Left out', labelColor: '#a3271b', title: `${u.label}: ${u.reason}` });
    if (latest) out.push({ kind: 'dot', id: 'start', at: ll(latest.start), color: '#5b3fa3', size: 12, label: `Start (${latest.start.source.toLowerCase().replace('_', ' ')})`, labelColor: '#5b3fa3' });
    for (const s of route.stops) out.push({ kind: 'dot', id: s.id, at: ll(s.location), color: s.kind === 'UNLOAD' ? '#5b3fa3' : STOP_COLOUR[s.status], size: 16, label: String(s.sequence), title: `${s.sequence}. ${s.label} · ${STOP_STATUS[s.status]} · ETA ${time(s.plannedArrival)}` });
    if (route.vehiclePosition) out.push({ kind: 'dot', id: 'vehicle', at: ll(route.vehiclePosition), color: '#e6a23c', size: 20, label: route.vehicle.registrationNumber, title: `Vehicle at ${time(route.vehiclePosition.recordedAt)}` });
    return out;
  }, [route, latest]);
  const fit = useMemo<LngLat[]>(() => [...route.stops.map(s => ll(s.location)), ...(latest ? [ll(latest.start)] : []), ...(route.vehiclePosition ? [ll(route.vehiclePosition)] : [])], [route, latest]);

  const editing = order !== null;
  const ordered = editing ? [...route.stops.filter(s => s.status !== 'PENDING'), ...order.map(id => pending.find(s => s.id === id)!)] : route.stops;
  const move = (id: string, by: number) => setOrder(o => { const list = [...(o ?? [])]; const i = list.indexOf(id); const j = i + by; if (j < 0 || j >= list.length) return list; [list[i], list[j]] = [list[j], list[i]]; return list; });

  return <Card className="detail route-detail">
    <h2>{route.reference} · {ROUTE_STATUS[route.status]}</h2>
    <p>{route.vehicle.registrationNumber} ({route.vehicle.capacityKg} kg) · driver {route.driver.displayName} · {route.serviceArea.name} · shift {dayTime(route.shiftStart)}–{time(route.shiftEnd)} · revision {route.revision}</p>
    <p>{route.progress.completed} collected, {route.progress.skipped} skipped, {route.progress.pending} to do · planned {km(route.plannedDistanceM)}{latest ? ` · ${latest.distanceSource === 'OSRM' ? 'road distances from OSRM' : 'estimated distances (no road-routing service configured)'}` : ''}{route.settings.endedBy === 'VEHICLE_BREAKDOWN' ? ' · ended by a vehicle breakdown' : ''}</p>
    {editable && !editing && <div className="actions">
      {route.status === 'PROPOSED' && <Button primary disabled={busy} onClick={() => act(() => routesApi.publish(route.id, route.version), r => `${r.reference} sent to ${r.driver.displayName}.`)}>Publish to driver</Button>}
      {live(route.status) && <>
        <Button disabled={busy} onClick={() => problem('ROAD_BLOCKAGE')}>Road blockage</Button>
        <Button disabled={busy} onClick={() => problem('VEHICLE_BREAKDOWN')}>Breakdown</Button>
        <Button disabled={busy} onClick={() => problem('DELAY')}>Delay</Button>
        <Button disabled={busy} onClick={() => problem('CAPACITY_THRESHOLD')}>Vehicle full</Button>
        <Button disabled={busy} onClick={() => problem('OTHER')}>Other problem</Button>
      </>}
      {pending.length > 0 && <Button disabled={busy} onClick={() => setOrder(pending.map(s => s.id))}>Edit stop order</Button>}
      <Button disabled={busy} onClick={() => act(() => routesApi.reoptimize(route.id, route.version), r => `${r.reference} re-optimized (revision ${r.revision}).`)}>Re-optimize now</Button>
      <Button disabled={busy} onClick={() => setModal({
        title: route.status === 'PROPOSED' ? `Discard ${route.reference}?` : `Cancel ${route.reference}?`, fields: [],
        submitLabel: route.status === 'PROPOSED' ? 'Discard plan' : 'Cancel route',
        note: route.status === 'PROPOSED' ? 'The plan is deleted from the list of proposals; nothing was sent to the driver.'
          : `The driver stops this route. Stops not yet collected go back to the waiting list for the next route, and their citizens see that they are waiting again.`,
        submit: () => act(() => routesApi.cancel(route.id, route.version), r => `${r.reference} ${route.status === 'PROPOSED' ? 'discarded' : 'cancelled'}.`),
      })}>{route.status === 'PROPOSED' ? 'Discard plan' : 'Cancel route'}</Button>
    </div>}
    {editing && <div className="actions" role="group" aria-label="Edit stop order">
      <Button primary disabled={busy} onClick={() => act(() => routesApi.reorder(route.id, order!, route.version), r => `${r.reference} saved with your order (revision ${r.revision}).`)}>Save order</Button>
      <Button disabled={busy} onClick={() => setOrder(null)}>Cancel editing</Button>
      <span className="muted">Move or remove the stops still to do. Removed stops go back to the waiting list.</span>
    </div>}
    <GoogleMap className="route-map" height={420} fit={fit} shapes={shapes} label={`Map of ${route.reference}: ${route.stops.length} stops, ${km(route.plannedDistanceM)}.`} />
    <div className="track-legend"><span className="line" />Planned path <span className="dot" style={{ background: STOP_COLOUR.PENDING }} />To do <span className="dot" style={{ background: STOP_COLOUR.ARRIVED }} />Crew at stop <span className="dot" style={{ background: STOP_COLOUR.COMPLETED }} />Collected <span className="dot" style={{ background: '#5b3fa3' }} />Start / unload <span className="dot" style={{ background: '#e6a23c', width: 14, height: 14 }} />Vehicle now</div>
    <ol className="stop-list" aria-label={`Stops of ${route.reference}`}>
      {ordered.map((s, n) => <StopRow key={s.id} stop={s} number={n + 1}
        edit={editing && s.status === 'PENDING' ? { up: () => move(s.id, -1), down: () => move(s.id, 1), remove: () => setOrder(o => (o ?? []).filter(x => x !== s.id)) } : undefined} />)}
    </ol>
    {!!latest?.unassigned.length && <><h3>Left for the next route ({latest.unassigned.length})</h3>
      <ul className="plain-list">{latest.unassigned.map((u, i) => <li key={i}><strong>{u.label}</strong> · {u.demandKg} kg · priority {u.priority} · {u.reason}</li>)}</ul></>}
    {route.incidents.length > 0 && <><h3>Problems on the road</h3>
      <ul className="plain-list">{route.incidents.map(i => <li key={i.id}><strong>{INCIDENT_LABEL[i.kind]}</strong> · {dayTime(i.createdAt)} · {i.reportedBy?.displayName ?? 'detected by the system'}{i.note ? ` · “${i.note}”` : ''}{i.outcome ? ` → ${i.outcome}` : ''}
        {i.status === 'OPEN' && i.kind === 'ROAD_BLOCKAGE' && <> <Button disabled={busy} onClick={async () => { setBusy(true); try { await routesApi.resolveIncident(i.id); onChange(await routesApi.get(route.id)); notify('Blockage cleared; live routes re-planned.'); } catch (e) { notify(errorText(e)); } finally { setBusy(false); } }}>Mark cleared</Button></>}</li>)}</ul></>}
    <h3>Plan history</h3>
    <ol className="plain-list revision-list">{[...route.revisions].reverse().map(r => <li key={r.revision}>
      <strong>Revision {r.revision} · {r.reasonLabel}</strong> · {dayTime(r.createdAt)} · from {r.start.source.toLowerCase().replace('_', ' ')} · {km(r.distanceM)}, {mins(r.durationS)}, {Math.round(r.loadKg)} kg{r.unassigned.length ? ` · ${r.unassigned.length} left out` : ''}
      {r.notes.map((n, i) => <div key={i} className="muted">{n}</div>)}
    </li>)}</ol>
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={busy} />}
  </Card>;
}

function StopRow({ stop: s, number, edit }: { stop: ApiStop; number: number; edit?: { up: () => void; down: () => void; remove: () => void } }) {
  return <li className={`stop stop-${s.status.toLowerCase()}`}>
    <span className="stop-number" style={{ background: s.kind === 'UNLOAD' ? '#5b3fa3' : STOP_COLOUR[s.status] }}>{number}</span>
    <div>
      <strong>{s.kind === 'UNLOAD' ? 'Unload at depot' : s.label}</strong> · {STOP_STATUS[s.status]}{s.kind === 'COLLECT' ? ` · ${s.demandKg} kg · priority ${s.priority}` : ''}
      <div className="muted">ETA {time(s.plannedArrival)} · {km(s.legDistanceM)}, {mins(s.legDurationS)} from the previous point{s.completedAt ? ` · done ${time(s.completedAt)}` : ''}{s.collectedKg != null ? ` · ${s.collectedKg} kg collected` : ''}{s.note ? ` · ${s.note}` : ''}</div>
      {s.items.length > 0 && <div className="muted">{s.items.map((i, k) => <span key={k}>{k ? ' · ' : ''}{i.kind === 'REPORT' ? (i.report ? `${i.report.reference} ${CATEGORY_LABEL[i.report.category] ?? i.report.category}` : 'Report') : i.household.label}</span>)}</div>}
    </div>
    {edit && <span className="stop-edit"><Button onClick={edit.up}>↑<span className="sr-only"> Move {s.label} earlier</span></Button><Button onClick={edit.down}>↓<span className="sr-only"> Move {s.label} later</span></Button><Button onClick={edit.remove}>Remove<span className="sr-only"> {s.label}</span></Button></span>}
  </li>;
}
