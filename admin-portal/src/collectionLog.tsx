import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, exportCSV, type Column } from './components';
import { errorText, routesApi, type CollectionEntry } from './http';
import { CATEGORY_LABEL } from './reports';

const POLL_MS = 30_000;
const PERIODS = [{ days: 1, label: 'Today' }, { days: 7, label: 'Last 7 days' }, { days: 30, label: 'Last 30 days' }] as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
const kg = (n: number | null) => n == null ? '—' : `${Math.round(n * 10) / 10} kg`;

type Row = { id: string; at: string; route: string; truck: string; driver: string; stop: string; result: string; weight: string; entry: CollectionEntry };
const columns: Column<Row>[] = [
  { label: 'When', key: 'at', render: r => <span className="nowrap">{r.at}</span> },
  { label: 'Stop', key: 'stop', render: r => <div className="row-main">
    <span>{r.entry.label}</span>
    <span className="muted">{r.entry.reports.length
      ? <>{r.entry.status === 'COMPLETED' ? 'Closed ' : 'Back to waiting: '}{r.entry.reports.map((rep, i) => <span key={rep.id}>{i > 0 && ', '}<a href={`/reports?report=${rep.id}`} title={CATEGORY_LABEL[rep.category] ?? rep.category}>{rep.reference}</a></span>)}</>
      : 'Regular round, no citizen report'}{r.entry.households ? ` · ${r.entry.households} household${r.entry.households > 1 ? 's' : ''}` : ''}</span>
  </div> },
  { label: 'Route', key: 'route', render: r => <a className="nowrap" href={`/routes?route=${r.entry.route.id}`}>{r.entry.route.reference}</a> },
  { label: 'Truck · driver', key: 'truck', render: r => <div className="row-main"><span className="nowrap">{r.truck}</span><span className="muted">{r.driver}</span></div> },
  { label: 'Waste', key: 'weight', render: r => r.entry.status === 'COMPLETED'
    ? <div className="row-main"><span className="nowrap">{kg(r.entry.collectedKg)}</span><span className="muted nowrap">planned {kg(r.entry.plannedKg)}</span></div>
    : <span className="muted">—</span> },
  { label: 'Result', key: 'result', render: r => r.entry.status === 'COMPLETED'
    ? <div className="row-main"><span className="pill pill-go">Collected</span>{r.entry.note && <span className="muted">{r.entry.note}</span>}</div>
    : <div className="row-main"><span className="pill pill-danger">Skipped</span>{r.entry.note && <span className="muted">{r.entry.note}</span>}</div> },
];

/**
 * What the collection teams did: one row per stop a driver marked collected or skipped in the app
 * (`GET /collection-log`). Collected stops close their citizen reports; skipped ones go back to the waiting list.
 */
export function CollectionLog() {
  const [entries, setEntries] = useState<CollectionEntry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [days, setDays] = useState<number>(7);
  const [ward, setWard] = useState('');
  const [result, setResult] = useState<'' | 'COMPLETED' | 'SKIPPED'>('');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try { setEntries(await routesApi.collectionLog(30)); setLoadError(''); } catch (e) { setLoadError(errorText(e)); }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const since = useMemo(() => {
    const today = dayKey(new Date().toISOString());
    return days === 1 ? today : dayKey(new Date(Date.now() - (days - 1) * 86_400_000).toISOString());
  }, [days, entries]); // entries: recomputed on every reload, so "Today" rolls over at midnight
  const wards = useMemo(() => [...new Map((entries ?? []).map(e => [e.serviceArea.id, e.serviceArea])).values()], [entries]);
  const visible = useMemo(() => (entries ?? []).filter(e =>
    dayKey(e.at) >= since && (!ward || e.serviceArea.id === ward) && (!result || e.status === result)
    && (!query || `${e.label} ${e.route.reference} ${e.vehicle.registrationNumber} ${e.driver.displayName} ${e.reports.map(r => r.reference).join(' ')}`.toLowerCase().includes(query.toLowerCase()))),
  [entries, since, ward, result, query]);
  const rows = useMemo<Row[]>(() => visible.map(e => ({
    id: e.id, at: when(e.at), route: e.route.reference, truck: e.vehicle.registrationNumber, driver: e.driver.displayName, stop: e.label,
    result: e.status, weight: kg(e.collectedKg), entry: e,
  })), [visible]);

  const collected = visible.filter(e => e.status === 'COMPLETED');
  const totalKg = collected.reduce((t, e) => t + (e.collectedKg ?? 0), 0);
  const reportsClosed = collected.reduce((t, e) => t + e.reports.length, 0);
  const skipped = visible.length - collected.length;

  function download() {
    exportCSV('collection-log', ['Time', 'Result', 'Stop', 'Reports', 'Households', 'Route', 'Truck', 'Driver', 'Ward', 'Planned kg', 'Collected kg', 'Note'],
      visible.map(e => [e.at, e.status === 'COMPLETED' ? 'Collected' : 'Skipped', e.label, e.reports.map(r => r.reference).join(' '), e.households, e.route.reference,
        e.vehicle.registrationNumber, e.driver.displayName, e.serviceArea.name, e.plannedKg, e.collectedKg ?? '', e.note ?? '']));
  }

  if (loadError && !entries) return <Card><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></Card>;
  if (!entries) return <p role="status">Loading the collection log…</p>;
  return <Card className="routes-panel">
    <div className="panel-head">
      <div><h2>Collection log</h2><p>Every stop a driver marked as collected or skipped in the app. Collected stops close their reports.</p></div>
      <div className="actions"><Button onClick={load}>Refresh</Button><Button onClick={download} disabled={!rows.length}>Export CSV</Button></div>
    </div>
    <dl className="log-summary" aria-label="Totals for the rows shown">
      <div><dt>Stops collected</dt><dd>{collected.length}</dd></div>
      <div><dt>Waste collected</dt><dd>{kg(totalKg)}</dd></div>
      <div><dt>Reports closed</dt><dd>{reportsClosed}</dd></div>
      <div className={skipped ? 'is-warning' : undefined}><dt>Stops skipped</dt><dd>{skipped}</dd></div>
    </dl>
    <div className="toolbar">
      <input className="search" type="search" aria-label="Search the collection log" placeholder="Search stop, report, truck, driver" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Period" value={days} onChange={e => setDays(Number(e.target.value))}>{PERIODS.map(p => <option key={p.days} value={p.days}>{p.label}</option>)}</select>
      <select aria-label="Filter by ward" value={ward} onChange={e => setWard(e.target.value)}><option value="">All wards</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      <select aria-label="Filter by result" value={result} onChange={e => setResult(e.target.value as typeof result)}><option value="">Collected and skipped</option><option value="COMPLETED">Collected only</option><option value="SKIPPED">Skipped only</option></select>
    </div>
    {entries.length === 0
      ? <p className="empty-note">Nothing collected in the last 30 days. Stops appear here as soon as a driver marks them collected or skipped in the app.</p>
      : <DataTable label="Collection log" columns={columns} rows={rows} />}
  </Card>;
}
