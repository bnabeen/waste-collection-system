import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Card, DataTable, exportCSV, type Column } from './components';
import { analyticsApi, errorText, usersApi, type AreaRef, type Statistics } from './http';
import { axisTicks, closingTime, count, duration, kathmanduDate, kg, km, percent, presetPeriod, toBuckets, type Bucket, type PeriodKey } from './stats';

type SeriesKey = 'collected' | 'skipped' | 'notReached' | 'reportsSent' | 'reportsClosed';
type Series = { key: SeriesKey; label: string; color: string };
// Checked for colour blindness and contrast as two separate sets (each chart has its own legend and tooltip).
const STOPS: Series[] = [
  { key: 'collected', label: 'Collected', color: '#0c7d4b' }, { key: 'skipped', label: 'Skipped by driver', color: '#e08a1e' }, { key: 'notReached', label: 'Not reached', color: '#7a5bb5' },
];
const REPORTS: Series[] = [{ key: 'reportsSent', label: 'Sent', color: '#2a6fc4' }, { key: 'reportsClosed', label: 'Closed', color: '#b0468f' }];
const PERIODS: { key: PeriodKey; label: string }[] = [{ key: '7', label: 'Last 7 days' }, { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 90 days' }, { key: 'custom', label: 'Choose dates' }];
const PLOT_H = 200;

/** Bars over time, stacked or side by side. Point at a bar, or focus the chart and use ← →, to read its values. */
function BarChart({ label, buckets, series, stacked }: { label: string; buckets: Bucket[]; series: Series[]; stacked: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!plot.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(plot.current);
    return () => watch.disconnect();
  }, []);
  const total = (b: Bucket) => stacked ? series.reduce((t, s) => t + b[s.key], 0) : Math.max(...series.map(s => b[s.key]));
  const ticks = axisTicks(Math.max(0, ...buckets.map(total)));
  const top = ticks.at(-1)!;
  const px = (n: number) => (n / top) * PLOT_H;
  const every = Math.max(1, Math.ceil((buckets.length * 52) / width)); // a date label needs about 52 px
  const shown = active != null ? buckets[active] : undefined;
  const move = (to: number) => setActive(Math.min(buckets.length - 1, Math.max(0, to)));
  return <figure className="chart">
    <ul className="chart-legend" aria-hidden="true">{series.map(s => <li key={s.key}><i style={{ background: s.color }} />{s.label}</li>)}</ul>
    <div className="chart-body">
      <div className="chart-axis" style={{ height: PLOT_H }} aria-hidden="true">{ticks.map(t => <span key={t} style={{ bottom: px(t) }}>{count(t)}</span>)}</div>
      <div className="chart-plot" ref={plot} style={{ height: PLOT_H }} tabIndex={0} role="group" aria-label={`${label}. Use the left and right arrow keys to read each bar, or open the table below.`}
        onKeyDown={e => {
          if (e.key === 'ArrowRight') { e.preventDefault(); move(active == null ? 0 : active + 1); }
          if (e.key === 'ArrowLeft') { e.preventDefault(); move(active == null ? buckets.length - 1 : active - 1); }
          if (e.key === 'Escape') setActive(null);
        }} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
        {ticks.map(t => <span key={t} className="chart-grid" style={{ bottom: px(t) }} />)}
        <div className="chart-bars">{buckets.map((b, i) => <div key={b.key} className={`chart-slot ${stacked ? 'is-stacked' : 'is-grouped'}${i === active ? ' is-active' : ''}`} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}>
          {series.filter(s => !stacked || b[s.key] > 0).map(s => <span key={s.key} style={{ height: px(b[s.key]), background: s.color }} />)}
          {i % every === 0 && <em>{b.label}</em>}
        </div>)}</div>
        {shown && <div className="chart-tip" style={active! < buckets.length / 2 ? { left: `${((active! + 1) / buckets.length) * 100}%` } : { right: `${(1 - active! / buckets.length) * 100}%` }}>
          <p>{shown.title}</p>
          {series.map(s => <p key={s.key}><i style={{ background: s.color }} /><strong>{count(shown[s.key])}</strong> {s.label}</p>)}
        </div>}
      </div>
    </div>
    <p className="sr-only" aria-live="polite">{shown ? `${shown.title}: ${series.map(s => `${s.label} ${shown[s.key]}`).join(', ')}` : ''}</p>
  </figure>;
}

function Tile({ label, value, note }: { label: string; value: string; note: ReactNode }) {
  return <div className="stat-tile"><dt>{label}</dt><dd>{value}<small>{note}</small></dd></div>;
}

type VehicleRow = Statistics['vehicles'][number];
type AreaRow = Statistics['areas'][number];
type CategoryRow = Statistics['reports']['byCategory'][number] & { id: string };
type PeriodRow = Bucket & { id: string };
const vehicleColumns: Column<VehicleRow>[] = [
  { label: 'Truck', key: 'registrationNumber', render: v => <div className="row-main"><span className="nowrap">{v.registrationNumber}</span><span className="muted">{v.label}</span></div> },
  { label: 'Routes', key: 'routes' }, { label: 'Stops collected', key: 'stopsCollected' }, { label: 'Stops missed', key: 'stopsMissed' },
  { label: 'Waste', key: 'collectedKg', render: v => <span className="nowrap">{kg(v.collectedKg)}</span> },
  { label: 'Average load', key: 'averageLoad', render: v => percent(v.averageLoad) },
  { label: 'Driven (GPS)', key: 'gpsDistanceM', render: v => <span className="nowrap">{v.gpsDistanceM ? km(v.gpsDistanceM) : '—'}</span> },
  { label: 'Planned', key: 'plannedDistanceM', render: v => <span className="nowrap">{km(v.plannedDistanceM)}</span> },
  { label: 'Time on routes', key: 'workMinutes', render: v => <span className="nowrap">{v.workMinutes ? duration(v.workMinutes) : '—'}</span> },
];
const areaColumns: Column<AreaRow>[] = [
  { label: 'Ward', key: 'name' }, { label: 'Reports sent', key: 'reportsSent' }, { label: 'Closed', key: 'reportsClosed' }, { label: 'Open now', key: 'openNow' },
  { label: 'Routes', key: 'routes' }, { label: 'Stops collected', key: 'stopsCollected' }, { label: 'Stops missed', key: 'stopsMissed' },
  { label: 'Waste', key: 'collectedKg', render: a => <span className="nowrap">{kg(a.collectedKg)}</span> },
];
const categoryColumns: Column<CategoryRow>[] = [
  { label: 'Type', key: 'label' }, { label: 'Sent', key: 'sent' }, { label: 'Closed', key: 'closed' }, { label: 'Still open', key: 'open' }, { label: 'Not accepted', key: 'rejected' },
];
const periodColumns: Column<PeriodRow>[] = [
  { label: 'Period', key: 'title', render: b => <span className="nowrap">{b.title}</span> }, { label: 'Collected', key: 'collected' }, { label: 'Skipped', key: 'skipped' }, { label: 'Not reached', key: 'notReached' },
  { label: 'Waste', key: 'collectedKg', render: b => <span className="nowrap">{kg(b.collectedKg)}</span> }, { label: 'Reports sent', key: 'reportsSent' }, { label: 'Reports closed', key: 'reportsClosed' },
];

/**
 * Statistics (task T20, proposal §5.1.3): collection, citizen reports, routes and truck performance for a
 * period and ward, from `GET /analytics/summary`. Every number is counted from stored records.
 */
export function StatisticsPage() {
  const [period, setPeriod] = useState<PeriodKey>('30');
  const [custom, setCustom] = useState(() => presetPeriod(30));
  const [ward, setWard] = useState('');
  const [wards, setWards] = useState<AreaRef[]>([]);
  const [data, setData] = useState<Statistics | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current; // only the newest request may change the page
    setLoading(true);
    try {
      const { from, to } = period === 'custom' ? custom : presetPeriod(Number(period));
      if (!from || !to) throw new Error('Choose both dates.');
      const next = await analyticsApi.summary(from, to, ward || undefined);
      if (id === request.current) { setData(next); setError(''); }
    } catch (e) {
      if (id === request.current) setError(e instanceof Error && e.message === 'Choose both dates.' ? e.message : errorText(e));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [period, custom, ward]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { usersApi.serviceAreas().then(setWards).catch(() => setWards([])); }, []);

  const { unit, buckets } = useMemo(() => toBuckets(data?.daily ?? []), [data]);
  const rows = useMemo<PeriodRow[]>(() => buckets.map(b => ({ ...b, id: b.key })).reverse(), [buckets]);
  const suffix = data ? `${data.period.from}-to-${data.period.to}` : '';
  const c = data?.collection, r = data?.routes, p = data?.reports;
  const due = c ? c.collected + c.skipped + c.notReached : 0;

  return <div className="page-content">
    <div className="toolbar" role="group" aria-label="Statistics filters">
      <select aria-label="Period" value={period} onChange={e => setPeriod(e.target.value as PeriodKey)}>{PERIODS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
      {period === 'custom' && <>
        <input type="date" aria-label="First day" value={custom.from} max={custom.to || undefined} onChange={e => setCustom({ ...custom, from: e.target.value })} />
        <input type="date" aria-label="Last day" value={custom.to} min={custom.from || undefined} max={kathmanduDate(new Date())} onChange={e => setCustom({ ...custom, to: e.target.value })} />
      </>}
      <select aria-label="Ward" value={ward} onChange={e => setWard(e.target.value)}><option value="">All wards</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      <Button onClick={load} disabled={loading}>Refresh</Button>
      {data && <span className="muted">Counted at {new Date(data.asOf).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit' })}</span>}
    </div>
    {error && <Card><p role="alert">{error}</p><div className="actions"><Button onClick={load}>Try again</Button></div></Card>}
    {!data && !error && <p role="status">Counting…</p>}
    {data && c && r && p && !error && <div className={`stats${loading ? ' is-loading' : ''}`} aria-busy={loading}>
      <dl className="stat-tiles" aria-label="Main numbers">
        <Tile label="Stops collected" value={percent(c.completionRate)} note={due ? `${count(c.collected)} of ${count(due)} stops` : 'No finished stops yet'} />
        <Tile label="Waste collected" value={kg(c.collectedKg)} note={`${count(r.total)} route${r.total === 1 ? '' : 's'} sent to drivers`} />
        <Tile label="On time" value={percent(c.onTimeRate)} note="Within 15 minutes of the plan" />
        <Tile label="Reports sent" value={count(p.sent)} note={`${count(p.requests)} pickup request${p.requests === 1 ? '' : 's'}, ${count(p.complaints)} problem${p.complaints === 1 ? '' : 's'}`} />
        <Tile label="Reports closed" value={count(p.closed)} note={`Typical time: ${closingTime(p.medianHoursToClose)}`} />
        <Tile label="Open now" value={count(p.openNow)} note="Waiting today, from any date" />
      </dl>

      <div className="stats-pair">
        <Card>
          <div><h2>Collection stops</h2><p>Stops on routes sent to drivers, per {unit}</p></div>
          {due ? <BarChart label={`Collection stops per ${unit}`} buckets={buckets} series={STOPS} stacked /> : <p className="empty-note">No finished stops in this period. They appear when drivers mark stops collected or skipped in the app.</p>}
        </Card>
        <Card>
          <div><h2>Citizen reports</h2><p>Reports residents sent and reports closed, per {unit}</p></div>
          {p.sent || p.closed ? <BarChart label={`Reports sent and closed per ${unit}`} buckets={buckets} series={REPORTS} stacked={false} /> : <p className="empty-note">No reports were sent or closed in this period.</p>}
        </Card>
      </div>
      <Card>
        <div className="panel-head"><h2>Numbers per {unit}</h2><Button onClick={() => exportCSV(`statistics-days-${suffix}`, ['Date', 'Stops collected', 'Stops skipped', 'Stops not reached', 'Waste kg', 'Reports sent', 'Reports closed'],
          data.daily.map(d => [d.date, d.collected, d.skipped, d.notReached, d.collectedKg, d.reportsSent, d.reportsClosed]))}>Export days (CSV)</Button></div>
        <details><summary>Show the numbers behind the charts</summary><DataTable label={`Numbers per ${unit}`} columns={periodColumns} rows={rows} /></details>
      </Card>

      <Card>
        <div className="panel-head"><div><h2>Trucks</h2><p>What each truck did on the routes of this period</p></div>
          <Button disabled={!data.vehicles.length} onClick={() => exportCSV(`statistics-trucks-${suffix}`, ['Truck', 'Name', 'Routes', 'Stops collected', 'Stops missed', 'Waste kg', 'Average load', 'GPS distance km', 'Planned distance km', 'Minutes on routes'],
            data.vehicles.map(v => [v.registrationNumber, v.label, v.routes, v.stopsCollected, v.stopsMissed, v.collectedKg, percent(v.averageLoad), (v.gpsDistanceM / 1000).toFixed(1), (v.plannedDistanceM / 1000).toFixed(1), v.workMinutes]))}>Export trucks (CSV)</Button></div>
        {data.vehicles.length ? <DataTable label="Truck performance" columns={vehicleColumns} rows={data.vehicles} /> : <p className="empty-note">No routes were sent to drivers in this period.</p>}
      </Card>

      <div className="stats-pair">
        <Card>
          <div><h2>Types of report</h2><p>Reports sent in this period and where they are now</p></div>
          <DataTable label="Types of report" columns={categoryColumns} rows={p.byCategory.map(x => ({ ...x, id: x.category }))} />
        </Card>
        <Card>
          <div><h2>Routes</h2><p>Routes sent to drivers in this period</p></div>
          <dl className="stat-list">
            <div><dt>Finished</dt><dd>{count(r.completed)}</dd></div>
            <div><dt>Running or sent</dt><dd>{count(r.live)}</dd></div>
            <div><dt>Cancelled</dt><dd>{count(r.cancelled)}</dd></div>
            <div><dt>Planned distance</dt><dd>{km(r.plannedDistanceM)}</dd></div>
            <div><dt>Driven distance (GPS)</dt><dd>{r.gpsDistanceM ? km(r.gpsDistanceM) : '—'}</dd></div>
          </dl>
          <h3>Changes after sending</h3>
          {r.replans.length ? <dl className="stat-list">{r.replans.map(x => <div key={x.reason}><dt>{x.label}</dt><dd>{count(x.count)}</dd></div>)}</dl> : <p className="muted">No route was changed.</p>}
        </Card>
      </div>

      <Card>
        <div className="panel-head"><h2>Wards</h2>
          <Button disabled={!data.areas.length} onClick={() => exportCSV(`statistics-wards-${suffix}`, ['Ward', 'Reports sent', 'Reports closed', 'Open now', 'Routes', 'Stops collected', 'Stops missed', 'Waste kg'],
            data.areas.map(a => [a.name, a.reportsSent, a.reportsClosed, a.openNow, a.routes, a.stopsCollected, a.stopsMissed, a.collectedKg]))}>Export wards (CSV)</Button></div>
        {data.areas.length ? <DataTable label="Wards" columns={areaColumns} rows={data.areas} /> : <p className="empty-note">Nothing happened in these wards in this period.</p>}
      </Card>

      <Card><details><summary>How these numbers are counted</summary><ul className="stats-notes">
        <li>Days follow Kathmandu time. A route counts on the day its shift starts; a report on the day it was sent, and again on the day it was closed.</li>
        <li><strong>Stops collected</strong> = collected ÷ (collected + skipped + not reached). “Not reached” means the shift ended with the stop still open. Stops of a cancelled route or a truck that broke down are left out{c.cancelled ? ` (${count(c.cancelled)} in this period)` : ''}, and so are stops still waiting on a running route{c.pending ? ` (${count(c.pending)} now)` : ''}.</li>
        <li><strong>On time</strong> = the driver marked arrival at most 15 minutes after the planned time.</li>
        <li><strong>Typical time</strong> is the median: half of the reports were closed faster, half slower.</li>
        <li><strong>Average load</strong> = waste collected on a route ÷ what the truck can carry.</li>
        <li><strong>Driven (GPS)</strong> is measured from the driver’s phone while the Route screen was open, so it can be less than the real distance.</li>
      </ul></details></Card>
    </div>}
  </div>;
}
