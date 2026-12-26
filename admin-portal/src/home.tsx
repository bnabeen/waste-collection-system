import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, zoneLabel } from './components';
import { errorText, fleetApi, reportsApi, routesApi, schedulesApi, trackingApi, zonesApi, type ApiReport, type ApiUser, type ApiVehicle, type ApiZone, type LiveVehicle, type PickupOccurrence, type RouteSummary } from './http';
import { GoogleMap, type LngLat, type MapShape } from './googleMap';
import { outerRings } from './geo';
import { dayLabel } from './schedules';
import { CATEGORY_LABEL, STATUS_LABEL } from './reports';
import { ROUTE_STATUS } from './routes';
import { VEHICLE_STATUS } from './fleet';
import { SHOW_PICKUP_SCHEDULE } from './features';

const POLL_MS = 15_000;
type Data = { reports: ApiReport[] | null; routes: RouteSummary[] | null; vehicles: ApiVehicle[] | null; live: LiveVehicle[] | null; pickups: PickupOccurrence[] | null; zones: ApiZone[] | null };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const today = () => new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kathmandu', weekday: 'long', day: 'numeric', month: 'long' });
const isLive = (r: RouteSummary) => r.status === 'PUBLISHED' || r.status === 'IN_PROGRESS';
const isOpen = (r: ApiReport) => !['CLOSED', 'REJECTED'].includes(r.status);
const ago = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
const COLOR = { check: '#e6a23c', high: '#a3271b', other: '#2f6fb0', live: '#176b47', parked: '#738a7f' };

/** One truck as Home shows it: where it is (live GPS, else its depot) and what it is doing. */
type Truck = { vehicle: ApiVehicle; route: RouteSummary | undefined; live: LiveVehicle | undefined; at: LngLat | null };

/**
 * Home dashboard: the first three steps of the day (check reports → plan → send) across the top, a map of
 * the zones, open reports and every truck in the middle, and the trucks, pickups and open reports down the
 * right. Clicking a truck (in the list or on the map) moves the map to it and shows its details.
 * Built only from real API data.
 */
export function HomePage({ me }: { me: ApiUser }) {
  const navigate = useNavigate();
  const [data, setData] = useState<Data>({ reports: null, routes: null, vehicles: null, live: null, pickups: null, zones: null });
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [reports, routes, vehicles, live, pickups, zones] = await Promise.allSettled([reportsApi.list(), routesApi.list(), fleetApi.list(), trackingApi.live(), SHOW_PICKUP_SCHEDULE ? schedulesApi.calendar(2) : Promise.resolve([]), zonesApi.list()]);
    const value = <T,>(r: PromiseSettledResult<T>) => r.status === 'fulfilled' ? r.value : null;
    setData({ reports: value(reports), routes: value(routes), vehicles: value(vehicles), live: value(live), pickups: value(pickups), zones: value(zones) });
    const failed = [reports, routes, vehicles, live, pickups, zones].find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
    setError(failed ? errorText(failed.reason) : '');
  }, []);
  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  const { reports, routes, vehicles, live, pickups, zones } = data;
  const loading = !reports && !routes && !vehicles && !error;
  const onRoad = useMemo(() => routes?.filter(isLive) ?? [], [routes]);
  const firstName = me.displayName.split(' ')[0];

  const steps = [
    { title: 'New reports', count: reports?.filter(r => r.status === 'SUBMITTED').length, to: '/reports',
      text: (c: number) => c ? `${c === 1 ? 'Needs' : 'Need'} checking` : 'All checked' },
    { title: 'Waiting for a route', count: reports?.filter(r => r.status === 'VERIFIED' && !r.route).length, to: '/routes',
      text: (c: number) => c ? 'Checked, not planned yet' : 'Nothing to plan' },
    { title: 'Routes to send', count: routes?.filter(r => r.status === 'PROPOSED').length, to: '/routes?step=send',
      text: (c: number) => c ? 'Planned, not sent to a driver' : 'Nothing to send' },
  ];

  const open = useMemo(() => (reports ?? []).filter(isOpen), [reports]);
  // Unchecked reports first (they need a person), then checked ones by priority score, newest first on ties.
  const urgent = [...open]
    .sort((a, b) => (b.status === 'SUBMITTED' ? 1 : 0) - (a.status === 'SUBMITTED' ? 1 : 0) || (b.priority?.score ?? -1) - (a.priority?.score ?? -1) || b.createdAt.localeCompare(a.createdAt)).slice(0, 5);

  const trucks = useMemo<Truck[]>(() => (vehicles ?? []).map(v => {
    const l = v.driver ? live?.find(x => x.collector.id === v.driver!.id) : undefined;
    const at: LngLat | null = l ? [l.position.longitude, l.position.latitude] : v.depot ? [v.depot.longitude, v.depot.latitude] : null;
    return { vehicle: v, route: onRoad.find(r => r.vehicle.id === v.id), live: l, at };
  }), [vehicles, live, onRoad]);
  const selected = trucks.find(t => t.vehicle.id === picked);

  const activeZones = useMemo(() => (zones ?? []).filter(z => z.active), [zones]);
  const shapes = useMemo<MapShape[]>(() => [
    ...activeZones.map((z): MapShape => ({ kind: 'polygon', id: `zone-${z.id}`, rings: outerRings(z.boundary), color: '#176b47', fillOpacity: 0.08, weight: 1.5, title: `${z.code} · ${z.name}` })),
    ...open.map((r): MapShape => ({
      kind: 'dot', id: `report-${r.id}`, at: [r.location.longitude, r.location.latitude], size: 14,
      color: r.status === 'SUBMITTED' ? COLOR.check : (r.priority?.score ?? 0) >= 50 ? COLOR.high : COLOR.other,
      title: `${CATEGORY_LABEL[r.category] ?? r.category} · ${r.reference} · ${r.status === 'SUBMITTED' ? 'needs checking' : r.priority ? `priority ${Math.round(r.priority.score)}` : STATUS_LABEL[r.status]}`,
      onClick: () => navigate(`/reports?report=${r.id}`),
    })),
    ...trucks.filter(t => t.at).map((t): MapShape => ({
      kind: 'dot', id: `truck-${t.vehicle.id}`, at: t.at!, icon: 'truck', color: t.live ? COLOR.live : COLOR.parked,
      label: t.vehicle.registrationNumber, selected: t.vehicle.id === picked,
      title: `${t.vehicle.registrationNumber} · ${t.live ? `live, ${ago(t.live.position.recordedAt)}` : 'at its depot (not sharing location)'}`,
      onClick: () => setPicked(t.vehicle.id),
    })),
  ], [activeZones, open, trucks, picked, navigate]);
  const fit = useMemo<LngLat[]>(() => [
    ...activeZones.flatMap(z => outerRings(z.boundary).flat()),
    ...open.map(r => [r.location.longitude, r.location.latitude]),
    ...trucks.flatMap(t => t.at ? [t.at] : []),
  ], [activeZones, open, trucks]);
  const liveCount = trucks.filter(t => t.live).length;
  const mapLabel = `Map of ${plural(activeZones.length, 'active zone')}, ${plural(open.length, 'open report')} and ${plural(trucks.length, 'truck')}, ${liveCount} sharing location.`;

  return <div className="page-content home">
    <p className="home-greeting">Namaste, {firstName}. It’s {today()}.</p>
    {error && <div className="home-error" role="alert"><span>Some figures could not load: {error}</span><Button onClick={load}>Try again</Button></div>}
    <div className="dash">
      <div className="dash-main">
        <section className="day-flow" aria-label="Today’s work, step by step">
          <ol>
            {steps.map(s => <li key={s.title}>
              <Link className={`step${s.count ? ' has-work' : ''}`} to={s.to}>
                <h2>{s.title}</h2>
                <p className="step-count">{s.count === undefined ? (loading ? '…' : '—') : s.count}</p>
                <p className="step-text">{s.count === undefined ? (loading ? 'Loading…' : 'Not available') : s.text(s.count)}</p>
              </Link>
            </li>)}
          </ol>
        </section>
        <section className="card dash-map" aria-labelledby="map-title">
          <div className="panel-head"><h2 id="map-title">Today on the map</h2>
            <p className="map-key" aria-label="Map key">
              <span><i style={{ background: COLOR.check }} />Needs checking</span>
              <span><i style={{ background: COLOR.high }} />High priority</span>
              <span><i style={{ background: COLOR.other }} />Other report</span>
              <span><i className="truck" style={{ background: COLOR.live }} />Truck, live</span>
              <span><i className="truck" style={{ background: COLOR.parked }} />Truck, at depot</span>
            </p>
          </div>
          <div className="map-wrap">
            {!zones && !reports && !vehicles ? <p className="muted">{loading ? 'Loading the map…' : 'The map could not load.'}</p>
              : <GoogleMap className="home-map" simple fit={fit} focus={selected?.at} shapes={shapes} height="100%" label={mapLabel} />}
            {selected && <TruckCard truck={selected} close={() => setPicked(null)} />}
          </div>
        </section>
      </div>
      <aside className="dash-side" aria-label={SHOW_PICKUP_SCHEDULE ? 'Trucks, pickups and reports' : 'Trucks and reports'}>
        <section className="card home-list" aria-labelledby="trucks-title">
          <div className="panel-head"><h2 id="trucks-title">Trucks</h2><Link to="/live?tab=trucks">All trucks</Link></div>
          <p className="muted small">{!vehicles ? (loading ? 'Loading…' : 'Vehicles could not load.') : `${plural(onRoad.length, 'truck')} on a route · ${liveCount} sharing location`}</p>
          {vehicles && !vehicles.length && <p className="muted">No vehicles yet. <Link to="/live?tab=trucks">Add your first truck</Link>.</p>}
          {trucks.length > 0 && <ul>{trucks.map(t => <li key={t.vehicle.id}>
            <button type="button" className={t.vehicle.id === picked ? 'is-picked' : ''} aria-pressed={t.vehicle.id === picked} onClick={() => setPicked(t.vehicle.id === picked ? null : t.vehicle.id)}>
              <span className="row-main"><strong>{t.vehicle.registrationNumber}{t.live && <span className="live-dot" role="img" aria-label="Sharing live location" title="Sharing live location" />}</strong><span className="muted">{t.vehicle.driver ? t.vehicle.driver.displayName : 'No driver yet'}</span></span>
              <span className={`pill ${t.route ? 'pill-go' : t.vehicle.status !== 'AVAILABLE' ? 'pill-attention' : ''}`}>{t.route ? `${t.route.progress.completed}/${t.route.progress.total} stops` : t.vehicle.onRoute ? ROUTE_STATUS[t.vehicle.onRoute.status] : VEHICLE_STATUS[t.vehicle.status]}</span>
            </button>
          </li>)}</ul>}
        </section>
        {SHOW_PICKUP_SCHEDULE && <section className="card home-list home-pickups" aria-labelledby="pickups-title">
          <div className="panel-head"><h2 id="pickups-title">Pickups today and tomorrow</h2><Link to="/schedule">Pickup schedule</Link></div>
          {!pickups ? <p className="muted">{loading ? 'Loading…' : 'The pickup schedule could not load.'}</p>
            : !pickups.length ? <p className="muted">No pickups today or tomorrow. <Link to="/schedule">Set pickup days</Link> so residents know when the truck comes.</p>
            : <ul>{pickups.map(o => <li key={o.scheduleId + o.date}><Link to="/schedule">
              <span className="row-main"><strong>{dayLabel(o.date)} · {o.windowLabel}</strong><span className="muted">{zoneLabel(o.zone.code, o.zone.name)} · {o.wasteLabel}</span></span>
              <span className={`pill ${o.cancelled ? 'pill-attention' : 'pill-go'}`}>{o.cancelled ? 'Cancelled' : 'Scheduled'}</span>
            </Link></li>)}</ul>}
        </section>}
        <section className="card home-list" aria-labelledby="urgent-title">
          <div className="panel-head"><h2 id="urgent-title">Open reports</h2><Link to="/reports">See all</Link></div>
          {!reports ? <p className="muted">{loading ? 'Loading…' : 'Reports could not load.'}</p>
            : !urgent.length ? <p className="muted">No open reports. When a resident sends one, it appears here.</p>
            : <ul>{urgent.map(r => <li key={r.id}><Link to={`/reports?report=${r.id}`}>
              <span className="row-main"><strong>{CATEGORY_LABEL[r.category] ?? r.category}</strong><span className="muted">{r.reference} · {r.zone?.name ?? r.serviceArea.name}</span></span>
              <span className={`pill ${r.status === 'SUBMITTED' ? 'pill-attention' : r.priority && r.priority.score >= 50 ? 'pill-danger' : ''}`}>{r.status === 'SUBMITTED' ? 'Needs checking' : r.priority ? `Priority ${Math.round(r.priority.score)}` : STATUS_LABEL[r.status]}</span>
            </Link></li>)}</ul>}
        </section>
      </aside>
    </div>
  </div>;
}

/** Quick details of the truck picked in the list or on the map, shown over the map. */
function TruckCard({ truck: { vehicle: v, route, live }, close }: { truck: Truck; close: () => void }) {
  const p = live?.position;
  const rows: [string, string][] = [
    ['Driver', v.driver ? `${v.driver.displayName}${v.driver.phone ? ` · ${v.driver.phone}` : ''}` : 'No driver yet'],
    ['Now', route ? `${route.reference} · ${ROUTE_STATUS[route.status]} · ${route.progress.completed} of ${route.progress.total} stops done` : v.onRoute ? `${v.onRoute.reference} · ${ROUTE_STATUS[v.onRoute.status]}` : VEHICLE_STATUS[v.status]],
    ['Location', p ? `Live, ${ago(p.recordedAt)} · accurate to ${Math.round(p.accuracyM)} m${p.speedMps != null ? ` · ${Math.round(p.speedMps * 3.6)} km/h` : ''}` : v.depot ? 'Not sharing location. Shown at its depot.' : 'Not sharing location, and no depot set.'],
    ['Carries', `${v.capacityKg.toLocaleString('en-IN')} kg`],
  ];
  return <section className="truck-card" aria-label={`${v.registrationNumber} details`}>
    <div className="truck-card-head">
      <h3>{v.registrationNumber}{v.label && v.label !== v.registrationNumber && <span className="muted"> · {v.label}</span>}</h3>
      <button type="button" className="dialog-close" aria-label="Close truck details" onClick={close}>×</button>
    </div>
    <dl>{rows.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>
    <div className="actions">
      {route && <Link className="button primary" to={`/routes?route=${route.id}`}>Open route</Link>}
      {live && <Link className="button" to="/live">Track it live</Link>}
      <Link className="button" to="/live?tab=trucks">Truck details</Link>
    </div>
  </section>;
}
