import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Card, DataTable, DetailDialog, DetailFacts, exportCSV, FormDialog, type Column, type ModalSpec } from './components';
import { CollectionLog } from './collectionLog';
import { ApiError, errorText, reportsApi, usersApi, type ApiReport, type ApiUser, type ReportStatus } from './http';

export const CATEGORY_LABEL: Record<string, string> = {
  ADDITIONAL_COLLECTION: 'Extra collection request', MISSED_COLLECTION: 'Missed collection', ILLEGAL_DUMPING: 'Illegal dumping',
  ROADSIDE_WASTE: 'Roadside waste', OVERFLOWING_BIN: 'Overflowing bin', OTHER: 'Other',
};
export const STATUS_LABEL: Record<ReportStatus, string> = { SUBMITTED: 'Awaiting check', VERIFIED: 'Verified', ASSIGNED: 'Assigned', CLOSED: 'Closed', REJECTED: 'Rejected' };
const AMOUNT_LABEL = { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large' } as const;
const URGENCY = ['1 · Can wait', '2 · Low', '3 · Normal', '4 · High', '5 · Urgent (health risk)'];
const POLL_MS = 15_000;

type Row = { id: string; reference: string; issue: string; ward: string; submitted: string; score: string; status: string; rawStatus: ReportStatus; collector: string };
const statusPill = (s: ReportStatus) => s === 'SUBMITTED' ? 'pill-attention' : s === 'VERIFIED' || s === 'ASSIGNED' ? 'pill-go' : s === 'REJECTED' ? 'pill-danger' : '';
const columns: Column<Row>[] = [
  { label: 'Report', key: 'reference' }, { label: 'Issue', key: 'issue' }, { label: 'Ward · zone', key: 'ward' },
  { label: 'Submitted', key: 'submitted' },
  { label: 'Priority', key: 'score', render: r => r.score === '—' ? <span className="muted">—</span> : <span className={`pill ${Number(r.score) >= 50 ? 'pill-danger' : Number(r.score) >= 20 ? 'pill-attention' : 'pill-go'}`}>{r.score}</span> },
  { label: 'Status', key: 'status', render: r => <span className={`pill ${statusPill(r.rawStatus)}`}>{r.status}</span> },
  { label: 'Collector', key: 'collector' },
];

const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const collectorsFor = (users: ApiUser[], wardId: string) => users.filter(u => u.status === 'ACTIVE' && u.roles.some(r => r.role === 'COLLECTOR' && (!r.serviceArea || r.serviceArea.id === wardId)));

/**
 * Citizen requests and reports from the API (proposal §5.1.3 admin: "verify, assign, monitor, and close").
 * Verification sets the urgency (1–5) that the priority score uses; every step is shown to the citizen.
 */
export function ReportsPage({ notify }: { notify: (text: string) => void }) {
  const [reports, setReports] = useState<ApiReport[] | null>(null);
  const [detail, setDetail] = useState<ApiReport | null>(null);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  // Home and notification links open a specific report with ?report=<id>.
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('report') ?? '');
  const linked = new URLSearchParams(location.search).get('report');
  useEffect(() => { if (linked) setSelected(linked); }, [linked]);
  const closeDetail = useCallback(() => {
    setSelected('');
    if (linked) navigate('/reports', { replace: true });
  }, [linked, navigate]);
  const [query, setQuery] = useState('');
  const [ward, setWard] = useState('');
  const [status, setStatus] = useState<'' | 'OPEN' | ReportStatus>('OPEN');
  const [sort, setSort] = useState<'priority' | 'newest'>('priority');
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setReports(await reportsApi.list()); setLoadError(''); } catch (e) { setLoadError(errorText(e)); }
  }, []);
  useEffect(() => {
    load();
    usersApi.list({ status: 'ACTIVE' }).then(setUsers).catch(() => setUsers([]));
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const visible = useMemo(() => (reports ?? []).filter(r =>
    (!ward || r.serviceArea.id === ward)
    && (!status || (status === 'OPEN' ? !['CLOSED', 'REJECTED'].includes(r.status) : r.status === status))
    && (!query || `${r.reference} ${CATEGORY_LABEL[r.category]} ${r.description} ${r.reporter?.displayName ?? ''}`.toLowerCase().includes(query.toLowerCase())))
    // Priority order: scored (verified, open) reports highest first, then the rest newest first.
    .sort((a, b) => sort === 'priority' ? (b.priority?.score ?? -1) - (a.priority?.score ?? -1) : 0), [reports, ward, status, query, sort]);
  const rows = useMemo<Row[]>(() => visible.map(r => ({
    id: r.id, reference: r.reference, issue: CATEGORY_LABEL[r.category] ?? r.category, ward: `${r.serviceArea.name}${r.zone ? ` · ${r.zone.code}` : ''}`,
    submitted: when(r.createdAt), score: r.priority ? r.priority.score.toFixed(1) : '—', status: STATUS_LABEL[r.status], rawStatus: r.status, collector: r.assignedTo?.displayName ?? '—',
  })), [visible]);
  const wards = useMemo(() => [...new Map((reports ?? []).map(r => [r.serviceArea.id, r.serviceArea])).values()], [reports]);

  const current = selected ? (reports ?? []).find(r => r.id === selected) : undefined;
  const currentId = current?.id;
  const currentVersion = current?.version;
  // The list has no history or staff notes; fetch the full report when the selection (or its version) changes.
  useEffect(() => {
    if (!currentId) return;
    let cancelled = false;
    reportsApi.get(currentId).then(r => { if (!cancelled) setDetail(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [currentId, currentVersion]);
  const shown = current && detail && detail.id === currentId ? detail : current;

  async function run(action: () => Promise<ApiReport>, success: string) {
    setSaving(true);
    try { const saved = await action(); setModal(null); notify(success); setSelected(saved.id); setDetail(saved); await load(); }
    catch (e) {
      notify(errorText(e));
      if (e instanceof ApiError && ['VERSION_CONFLICT', 'INVALID_STATUS'].includes(e.code)) { setModal(null); await load(); }
    } finally { setSaving(false); }
  }

  function verify(r: ApiReport) {
    setModal({
      title: `Verify ${r.reference}`, submitLabel: 'Verify report',
      note: 'Verified reports go into the priority list for route planning. Urgency is 30% of the priority score.',
      fields: [{ name: 'urgency', label: 'Urgency', value: URGENCY[2], options: URGENCY }],
      submit: async v => {
        let routeNote = '';
        await run(async () => {
          const { report, routeUpdate } = await reportsApi.verify(r.id, { urgency: URGENCY.indexOf(v.urgency) + 1, expectedVersion: r.version });
          if (routeUpdate) routeNote = ` High priority: added to live route ${routeUpdate.route.reference}. ${routeUpdate.summary}`;
          return report;
        }, `${r.reference} verified.`);
        if (routeNote) notify(`${r.reference} verified.${routeNote}`);
      },
    });
  }
  function reject(r: ApiReport) {
    setModal({
      title: `Reject ${r.reference}`, submitLabel: 'Reject report', note: 'The citizen sees this reason in the app.',
      fields: [{ name: 'reason', label: 'Reason', value: '' }],
      submit: v => run(() => reportsApi.reject(r.id, { reason: v.reason, expectedVersion: r.version }), `${r.reference} rejected.`),
    });
  }
  function assign(r: ApiReport) {
    const collectors = collectorsFor(users, r.serviceArea.id);
    if (!collectors.length) { notify(`No active collector works in ${r.serviceArea.name}. Add one on the People page.`); return; }
    const label = (u: ApiUser) => `${u.displayName}${u.phone ? ` · ${u.phone}` : ''}`;
    setModal({
      title: `Assign collector · ${r.reference}`, submitLabel: 'Assign', note: 'Only active collectors of this ward are listed.',
      fields: [{ name: 'collector', label: 'Collector', value: label(collectors.find(c => c.id === r.assignedTo?.id) ?? collectors[0]), options: collectors.map(label) }],
      submit: v => {
        const chosen = collectors.find(c => label(c) === v.collector)!;
        let routeNote = '';
        return run(async () => {
          const { report, routeUpdate } = await reportsApi.assign(r.id, { collectorId: chosen.id, expectedVersion: r.version });
          routeNote = routeUpdate.message ? ` ${routeUpdate.message}` : '';
          return report;
        }, `${r.reference} assigned to ${chosen.displayName}.`).then(() => { if (routeNote) notify(`${r.reference} assigned to ${chosen.displayName}.${routeNote}`); });
      },
    });
  }
  function close(r: ApiReport) {
    setModal({
      title: `Close ${r.reference}`, submitLabel: 'Close report', note: 'The citizen sees this in the app.',
      fields: [{ name: 'resolution', label: 'What was done', value: '' }],
      submit: v => run(() => reportsApi.close(r.id, { resolution: v.resolution, expectedVersion: r.version }), `${r.reference} closed.`),
    });
  }

  function download() {
    exportCSV('reports', ['Report', 'Issue', 'Ward', 'Zone', 'Submitted', 'Urgency', 'Priority', 'Status', 'Collector', 'Latitude', 'Longitude', 'Description'],
      visible.map(r => [r.reference, CATEGORY_LABEL[r.category] ?? r.category, r.serviceArea.name, r.zone?.code ?? '', r.createdAt, r.urgency ?? '', r.priority?.score ?? '', STATUS_LABEL[r.status], r.assignedTo?.displayName ?? '', r.location.latitude, r.location.longitude, r.description]));
  }

  const tab = new URLSearchParams(location.search).get('tab') === 'log' ? 'log' : 'reports';
  const setTab = (t: 'reports' | 'log') => navigate(t === 'log' ? '/reports?tab=log' : '/reports', { replace: true });
  const tabBar = <div className="tabs" role="tablist" aria-label="Report sections">
    {([['reports', 'Citizen reports'], ['log', 'Collection log']] as const).map(([key, label]) => <button key={key} type="button" role="tab" id={`tab-${key}`} aria-controls={`panel-${key}`}
      aria-selected={tab === key} className={tab === key ? 'tab is-active' : 'tab'} onClick={() => setTab(key)}>{label}</button>)}
  </div>;
  if (tab === 'log') return <div className="page-content">{tabBar}<div role="tabpanel" id="panel-log" aria-labelledby="tab-log" className="tab-panel"><CollectionLog /></div></div>;

  if (loadError && !reports) return <Card><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></Card>;
  if (!reports) return <p role="status">Loading reports…</p>;

  const r = shown;
  const open = r && !['CLOSED', 'REJECTED'].includes(r.status);
  return <div className="page-content">
    {tabBar}
    <Card className="routes-panel">
      <div className="panel-head"><h2>Citizen reports</h2><div className="actions"><Button onClick={load}>Refresh</Button><Button onClick={download} disabled={!rows.length}>Export CSV</Button></div></div>
      <div className="toolbar">
        <input className="search" type="search" aria-label="Search reports" placeholder="Search reports" value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Filter by ward" value={ward} onChange={e => setWard(e.target.value)}><option value="">All wards</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="OPEN">Open</option><option value="">All statuses</option>{(Object.keys(STATUS_LABEL) as ReportStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        <select aria-label="Sort reports" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="priority">Highest priority first</option><option value="newest">Newest first</option></select>
      </div>
      <DataTable label="Citizen reports" columns={columns} rows={rows} selected={r?.id} onSelect={row => setSelected(row.id)} rowLabel={row => row.reference} />
    </Card>
    {r && <DetailDialog
      size="wide"
      title={`${r.reference} · ${CATEGORY_LABEL[r.category] ?? r.category}`}
      meta={<>
        <span className={`pill ${statusPill(r.status)}`}>{STATUS_LABEL[r.status]}</span>
        {(r.assignedTo || r.route) && <span>{r.assignedTo ? `Collector: ${r.assignedTo.displayName}` : ''}{r.route ? <>{r.assignedTo ? ' · ' : ''}on route <a href={`/routes?route=${r.route.id}`}>{r.route.reference}</a></> : r.status === 'ASSIGNED' ? ' · not on a route yet, so not on their phone' : ''}</span>}
      </>}
      actions={open ? <>
        {r.status === 'SUBMITTED' && <Button primary disabled={saving} onClick={() => verify(r)}>Verify</Button>}
        {(r.status === 'VERIFIED' || r.status === 'ASSIGNED') && <Button primary disabled={saving} onClick={() => assign(r)}>{r.status === 'ASSIGNED' ? 'Reassign collector' : 'Assign collector'}</Button>}
        {(r.status === 'VERIFIED' || r.status === 'ASSIGNED') && <Button disabled={saving} onClick={() => close(r)}>Close</Button>}
        {(r.status === 'SUBMITTED' || r.status === 'VERIFIED') && <Button danger disabled={saving} onClick={() => reject(r)}>Reject</Button>}
      </> : undefined}
      close={closeDetail}
    >
      <div className="report-grid">
        <div className="report-grid-col">
          {r.photos.length > 0
            ? <div className="report-photos">{r.photos.map(p => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title="Open the full photo"><img src={p.url} alt={`Photo sent with ${r.reference}`} /></a>)}</div>
            : <div className="report-no-photo">No photo was sent with this report.</div>}
          {r.description && <p className="report-quote">“{r.description}”</p>}
          <DetailFacts items={[
            { label: 'Where', value: <>{r.zone ? `Zone ${r.zone.code}, ` : ''}{r.serviceArea.name} · <a href={`https://www.openstreetmap.org/?mlat=${r.location.latitude}&mlon=${r.location.longitude}#map=18/${r.location.latitude}/${r.location.longitude}`} target="_blank" rel="noreferrer">Open in map</a></> },
            { label: 'Amount of waste', value: AMOUNT_LABEL[r.wasteAmount] },
            { label: 'Sent by', value: r.reporter ? `${r.reporter.displayName}${r.reporter.phone ? ` · ${r.reporter.phone}` : ''}` : '—' },
            { label: 'Received', value: when(r.createdAt) },
          ]} />
        </div>
        <div className="report-grid-col">
          {r.priority ? <PrioritySummary priority={r.priority} category={r.category} amount={r.wasteAmount} />
            : <div className="priority-summary"><h3>Priority</h3><p className="muted">{r.status === 'SUBMITTED' ? 'Not set yet. It is worked out when you verify this report.' : 'Not scored: this report is no longer waiting for collection.'}</p></div>}
          {r.history && r.history.length > 0 && (() => {
            const last = r.history[r.history.length - 1];
            return <details className="report-history-box">
              <summary><span>Latest: {last.message || STATUS_LABEL[last.status]}</span> <span className="muted">· {when(last.at)} · see all {r.history.length} steps</span></summary>
              <ol className="report-history" aria-label="History">{r.history.map((h, i) => <li key={i}><strong>{STATUS_LABEL[h.status]}</strong> · {when(h.at)}{h.message && <> · {h.message}</>}{h.internalNote && <em> · Staff note: {h.internalNote}</em>}</li>)}</ol>
            </details>;
          })()}
        </div>
      </div>
    </DetailDialog>}
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
  </div>;
}

type Priority = NonNullable<ApiReport['priority']>;
/** Plain names and values for the five factors of the priority score (proposal §5.3.3). */
const FACTOR_TEXT: Record<string, { name: string; value: (f: Priority['factors'][number], category: string, amount: ApiReport['wasteAmount']) => string }> = {
  urgency: { name: 'How urgent', value: f => `${f.value.split(' ')[0]} of 5, set when checked` },
  waitingTime: { name: 'Time waiting', value: f => { const h = parseFloat(f.value); return Number.isNaN(h) ? f.value : h < 1 ? 'Less than an hour' : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`; } },
  wasteAmount: { name: 'Amount of waste', value: (_f, _c, amount) => AMOUNT_LABEL[amount] },
  sanitationRisk: { name: 'Health risk', value: (_f, category) => CATEGORY_LABEL[category] ?? category },
  missedHistory: { name: 'Missed pickups nearby', value: f => { const n = parseInt(f.value, 10); return n ? `${n} in the last 30 days` : 'None in the last 30 days'; } },
};
export const priorityLevel = (score: number) => score >= 50 ? { word: 'High', pill: 'pill-danger' } : score >= 20 ? { word: 'Medium', pill: 'pill-attention' } : { word: 'Low', pill: 'pill-go' };
const effect = (points: number) => points >= 15 ? 'Raises it a lot' : points >= 5 ? 'Raises it' : points > 0 ? 'Raises it a little' : 'No effect';

/**
 * The priority in plain words: a level, the score out of 100, and what raises it. The exact
 * calculation (inputs, 0–1 values, weights, points) stays available behind "How the score is worked out".
 */
function PrioritySummary({ priority, category, amount }: { priority: Priority; category: string; amount: ApiReport['wasteAmount'] }) {
  const level = priorityLevel(priority.score);
  const factors = [...priority.factors].sort((a, b) => b.points - a.points);
  return <section className="priority-summary" aria-label="Priority">
    <div className="priority-head">
      <h3>Priority</h3>
      <span className={`pill ${level.pill}`}>{level.word}</span>
      <span className="priority-score">{Math.round(priority.score)} of 100</span>
    </div>
    <span className="priority-meter" aria-hidden="true"><span className={level.pill} style={{ width: `${Math.min(100, priority.score)}%` }} /></span>
    <p className="muted">Reports with higher priority go on a route first.</p>
    <ul className="priority-reasons">{factors.map(f => {
      const t = FACTOR_TEXT[f.key];
      return <li key={f.key} className={f.points > 0 ? '' : 'is-zero'}>
        <span className="reason-main"><strong>{t?.name ?? f.label}</strong><span>{t ? t.value(f, category, amount) : f.value}</span></span>
        <span className="reason-effect">{effect(f.points)}</span>
      </li>;
    })}</ul>
    <details className="priority-how">
      <summary>How the score is worked out</summary>
      <PriorityBreakdown priority={priority} />
    </details>
  </section>;
}

/** How the score was made (proposal §5.3.3): each factor's input, its 0–1 value, weight and points. */
function PriorityBreakdown({ priority }: { priority: Priority }) {
  return <div className="table-scroll priority-scroll"><table className="priority-table" aria-label="Priority score breakdown">
    <thead><tr><th>Factor</th><th>Input</th><th>Value 0–1</th><th>Weight</th><th>Points</th></tr></thead>
    <tbody>{priority.factors.map(f => <tr key={f.key}>
      <td>{f.label}</td><td>{f.value}</td>
      <td className="priority-val">{f.normalized.toFixed(2)}</td>
      <td>× {f.weight.toFixed(2)}</td><td>{f.points.toFixed(1)}</td>
    </tr>)}</tbody>
    <tfoot><tr><td colSpan={4}>Priority score (out of 100)</td><td><strong>{priority.score.toFixed(1)}</strong></td></tr></tfoot>
  </table></div>;
}
