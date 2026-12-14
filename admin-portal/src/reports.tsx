import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, exportCSV, FormDialog, type Column, type ModalSpec } from './components';
import { ApiError, errorText, reportsApi, usersApi, type ApiReport, type ApiUser, type ReportStatus } from './http';

export const CATEGORY_LABEL: Record<string, string> = {
  ADDITIONAL_COLLECTION: 'Extra collection request', MISSED_COLLECTION: 'Missed collection', ILLEGAL_DUMPING: 'Illegal dumping',
  ROADSIDE_WASTE: 'Roadside waste', OVERFLOWING_BIN: 'Overflowing bin', OTHER: 'Other',
};
export const STATUS_LABEL: Record<ReportStatus, string> = { SUBMITTED: 'Awaiting check', VERIFIED: 'Verified', ASSIGNED: 'Assigned', CLOSED: 'Closed', REJECTED: 'Rejected' };
const AMOUNT_LABEL = { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large' } as const;
const URGENCY = ['1 · Can wait', '2 · Low', '3 · Normal', '4 · High', '5 · Urgent (health risk)'];
const POLL_MS = 15_000;

type Row = { id: string; reference: string; issue: string; ward: string; submitted: string; score: string; status: string; collector: string };
const columns: Column<Row>[] = [
  { label: 'Report', key: 'reference', width: 100 }, { label: 'Issue', key: 'issue', width: 190 }, { label: 'Ward · zone', key: 'ward', width: 150 },
  { label: 'Submitted', key: 'submitted', width: 150 }, { label: 'Priority', key: 'score', width: 90 }, { label: 'Status', key: 'status', width: 130 },
  { label: 'Collector', key: 'collector', width: 150 },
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
  const [selected, setSelected] = useState('');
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
    submitted: when(r.createdAt), score: r.priority ? r.priority.score.toFixed(1) : '—', status: STATUS_LABEL[r.status], collector: r.assignedTo?.displayName ?? '—',
  })), [visible]);
  const wards = useMemo(() => [...new Map((reports ?? []).map(r => [r.serviceArea.id, r.serviceArea])).values()], [reports]);

  const current = visible.find(r => r.id === selected) ?? visible[0];
  const currentId = current?.id;
  const currentVersion = current?.version;
  // The list has no history or staff notes; fetch the full report when the selection (or its version) changes.
  useEffect(() => {
    if (!currentId) return;
    let cancelled = false;
    reportsApi.get(currentId).then(r => { if (!cancelled) setDetail(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [currentId, currentVersion]);
  const shown = detail && detail.id === currentId ? detail : current;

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
    if (!collectors.length) { notify(`No active collector works in ${r.serviceArea.name}. Invite one on the Users page.`); return; }
    const label = (u: ApiUser) => `${u.displayName}${u.phone ? ` · ${u.phone}` : ''}`;
    setModal({
      title: `Assign collector · ${r.reference}`, submitLabel: 'Assign', note: 'Only active collectors of this ward are listed.',
      fields: [{ name: 'collector', label: 'Collector', value: label(collectors.find(c => c.id === r.assignedTo?.id) ?? collectors[0]), options: collectors.map(label) }],
      submit: v => {
        const chosen = collectors.find(c => label(c) === v.collector)!;
        return run(() => reportsApi.assign(r.id, { collectorId: chosen.id, expectedVersion: r.version }), `${r.reference} assigned to ${chosen.displayName}.`);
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

  if (loadError && !reports) return <Card><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></Card>;
  if (!reports) return <p role="status">Loading reports…</p>;

  const r = shown;
  const open = r && !['CLOSED', 'REJECTED'].includes(r.status);
  return <div className="page-content">
    <div className="toolbar">
      <input className="search" type="search" aria-label="Search reports" placeholder="Search reports" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Filter by ward" value={ward} onChange={e => setWard(e.target.value)}><option value="">All wards</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      <select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="OPEN">Open</option><option value="">All statuses</option>{(Object.keys(STATUS_LABEL) as ReportStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
      <select aria-label="Sort reports" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="priority">Highest priority first</option><option value="newest">Newest first</option></select>
      <Button onClick={load}>Refresh</Button>
      <Button onClick={download}>Export CSV</Button>
    </div>
    <DataTable label="Citizen reports" columns={columns} rows={rows} selected={r?.id} onSelect={row => setSelected(row.id)} rowLabel={row => row.reference} />
    {r && <Card className="detail report-detail">
      <h2>{r.reference} · {CATEGORY_LABEL[r.category] ?? r.category}</h2>
      <p><strong>{STATUS_LABEL[r.status]}</strong>{r.urgency ? ` · urgency ${r.urgency}` : ''}{r.assignedTo ? ` · ${r.assignedTo.displayName}` : ''}{r.route ? <> · on route <a href={`/routes?route=${r.route.id}`}>{r.route.reference}</a></> : ''}</p>
      <p>{r.description}</p>
      <p>{r.serviceArea.name}{r.zone ? ` · Zone ${r.zone.code}` : ''} · {r.location.source === 'GPS' ? `GPS ±${Math.round(r.location.accuracyM ?? 0)} m` : 'Home location'} · <a href={`https://www.openstreetmap.org/?mlat=${r.location.latitude}&mlon=${r.location.longitude}#map=18/${r.location.latitude}/${r.location.longitude}`} target="_blank" rel="noreferrer">{r.location.latitude.toFixed(5)}, {r.location.longitude.toFixed(5)}</a></p>
      <p>Waste: {AMOUNT_LABEL[r.wasteAmount]} · taken {when(r.capturedAt)} · received {when(r.createdAt)}{r.reporter ? ` · by ${r.reporter.displayName}${r.reporter.phone ? ` (${r.reporter.phone})` : ''}` : ''}</p>
      {r.priority && <PriorityBreakdown priority={r.priority} />}
      {r.photos.length > 0 && <div className="report-photos">{r.photos.map(p => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Photo for ${r.reference}`} /></a>)}</div>}
      {r.history && <ol className="report-history" aria-label="History">{r.history.map((h, i) => <li key={i}><strong>{STATUS_LABEL[h.status]}</strong> · {when(h.at)}{h.message && <> · {h.message}</>}{h.internalNote && <em> · Staff note: {h.internalNote}</em>}</li>)}</ol>}
      {open && <div className="actions">
        {r.status === 'SUBMITTED' && <Button primary disabled={saving} onClick={() => verify(r)}>Verify</Button>}
        {(r.status === 'VERIFIED' || r.status === 'ASSIGNED') && <Button primary disabled={saving} onClick={() => assign(r)}>{r.status === 'ASSIGNED' ? 'Reassign collector' : 'Assign collector'}</Button>}
        {(r.status === 'VERIFIED' || r.status === 'ASSIGNED') && <Button disabled={saving} onClick={() => close(r)}>Close</Button>}
        {(r.status === 'SUBMITTED' || r.status === 'VERIFIED') && <Button disabled={saving} onClick={() => reject(r)}>Reject</Button>}
      </div>}
    </Card>}
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
  </div>;
}

/** How the score was made (proposal §5.3.3): each factor's input, its 0–1 value, weight and points. */
function PriorityBreakdown({ priority }: { priority: NonNullable<ApiReport['priority']> }) {
  return <table className="priority-table" aria-label="Priority score breakdown">
    <thead><tr><th>Factor</th><th>Input</th><th>Value 0–1</th><th>Weight</th><th>Points</th></tr></thead>
    <tbody>{priority.factors.map(f => <tr key={f.key}>
      <td>{f.label}</td><td>{f.value}</td>
      <td><span className="priority-bar" aria-hidden="true"><span style={{ width: `${f.normalized * 100}%` }} /></span>{f.normalized.toFixed(2)}</td>
      <td>× {f.weight.toFixed(2)}</td><td>{f.points.toFixed(1)}</td>
    </tr>)}</tbody>
    <tfoot><tr><td colSpan={4}>Priority score (out of 100)</td><td><strong>{priority.score.toFixed(1)}</strong></td></tr></tfoot>
  </table>;
}
