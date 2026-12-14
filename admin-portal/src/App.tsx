import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { adminRepository } from './api';
import { analytics, filterRows, seed, type Collection, type DemoData, type Report, type WasteRoute } from './data';
import { Button, Card, Chart, DataTable, FormDialog, RouteMap, Stats, exportCSV, type Column, type ModalSpec } from './components';
import { InvitePage, LoginPage } from './auth';
import { ApiError, authApi, isStaffAdmin, roleLabel, type ApiUser } from './http';
import { UsersPage } from './users';
import { ZonesPanel } from './zones';
import { ReportsPage } from './reports';
import { TrackingPanel } from './tracking';

const pages = ['Overview', 'Reports', 'Collections', 'Routes', 'Users', 'Analytics', 'Settings'] as const;
type Page = typeof pages[number];
const descriptions: Record<Page, string> = {
  Overview: 'Monitor the collection network and service requests.', Reports: 'Review, assign and resolve citizen reports.',
  Collections: 'Manage schedules and monitor pickup completion.', Routes: 'Plan and assign efficient collection routes.',
  Users: 'Manage residents, collectors and authorized administrators.', Analytics: 'Understand collection performance and service quality.',
  Settings: 'Configure service areas, categories and notifications.',
};
const reportColumns: Column<Report>[] = [{ label: 'Report', key: 'id', width: 125 }, { label: 'Issue', key: 'issue', width: 275 }, { label: 'Area', key: 'area', width: 180 }, { label: 'Date', key: 'date', width: 160 }, { label: 'Status', key: 'status', width: 230 }];
const collectionColumns: Column<Collection>[] = [{ label: 'Schedule', key: 'id', width: 125 }, { label: 'Area', key: 'area', width: 220 }, { label: 'Waste type', key: 'waste', width: 250 }, { label: 'Team', key: 'team', width: 175 }, { label: 'Status', key: 'status', width: 200 }];
const routeColumns: Column<WasteRoute>[] = [{ label: 'Route', key: 'id', width: 125 }, { label: 'Area', key: 'area', width: 220 }, { label: 'Stops', key: 'stops', width: 250 }, { label: 'Vehicle', key: 'vehicle', width: 175 }, { label: 'Status', key: 'status', width: 200 }];
const analyticsColumns: Column<typeof analytics[number]>[] = [{ label: 'Area', key: 'area', width: 180 }, { label: 'Planned', key: 'planned', width: 180 }, { label: 'Completed', key: 'completed', width: 220 }, { label: 'Exceptions', key: 'exceptions', width: 220 }, { label: 'Rate', key: 'rate', width: 180 }];
const pathFor = (page: Page) => page === 'Overview' ? '/' : `/${page.toLowerCase()}`;
type PageProps = { page: Page; data: DemoData; save: (next: DemoData) => Promise<void>; setModal: Dispatch<SetStateAction<ModalSpec | null>>; notify: (text: string) => void; saving: boolean };

/** Session gate: invitation links are public; everything else needs an admin or supervisor session. */
export default function App() {
  const location = useLocation();
  const [me, setMe] = useState<ApiUser | null | undefined>(undefined);
  const [authError, setAuthError] = useState('');
  const isInvite = location.pathname.startsWith('/invite/');
  const check = () => {
    setAuthError('');
    authApi.me().then(setMe).catch(e => { if (e instanceof ApiError && e.status === 401) setMe(null); else setAuthError(e instanceof ApiError ? e.message : 'Cannot reach the SafaiRoute API.'); });
  };
  useEffect(() => { if (!isInvite) check(); }, [isInvite]);
  useEffect(() => { const expired = () => setMe(null); window.addEventListener('auth:expired', expired); return () => window.removeEventListener('auth:expired', expired); }, []);

  if (isInvite) return <Routes><Route path="/invite/:token" element={<InvitePage />} /></Routes>;
  if (authError) return <main id="main" className="auth-page"><Card className="auth-card"><h1>Admin workspace</h1><p role="alert">{authError}</p><Button primary onClick={check}>Retry</Button></Card></main>;
  if (me === undefined) return <main id="main" className="auth-page"><p role="status">Checking your session…</p></main>;
  if (!me || !isStaffAdmin(me)) return <LoginPage onSignedIn={setMe} notice={me ? 'This portal is for administrators and supervisors.' : undefined} />;
  return <Workspace me={me} signOut={async () => { await authApi.logout().catch(() => undefined); setMe(null); }} />;
}

function Workspace({ me, signOut }: { me: ApiUser; signOut: () => Promise<void> }) {
  const [data, setData] = useState<DemoData | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  const roleName = me.primaryRole ? roleLabel[me.primaryRole] : 'Staff';
  const page = pages.find(p => pathFor(p) === location.pathname);
  const load = () => { setError(''); adminRepository.load().then(setData).catch(() => setError('Browser storage is unavailable. Enable site storage and retry.')); };
  useEffect(load, []);
  useEffect(() => { setMenu(false); document.title = `SmartWaste · ${page ?? 'Page not found'}`; }, [location.pathname, page]);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(''), 5000); return () => clearTimeout(timer); }, [message]);
  async function save(next: DemoData) {
    setSaving(true);
    try { await adminRepository.save(next); setData(next); setModal(null); setMessage('Changes saved in this browser.'); }
    catch { setMessage('Could not save changes. Check available browser storage and try again.'); }
    finally { setSaving(false); }
  }
  return <><a className="skip-link" href="#main">Skip to content</a><button className="menu-toggle" aria-expanded={menu} aria-controls="sidebar" onClick={() => setMenu(!menu)}>{menu ? 'Close menu' : 'Open menu'}</button><aside id="sidebar" className={`sidebar ${menu ? 'is-open' : ''}`}><Link to="/" className="brand"><span className="brand-symbol"><img src="/assets/imgIconBrandActive.svg" alt="" width="24" height="24" /></span><span><strong>SmartWaste</strong><small>COLLECTIVE CARE</small></span></Link><p className="workspace-label">ADMIN WORKSPACE</p><nav aria-label="Admin navigation">{pages.map(p => <NavLink key={p} to={pathFor(p)} end onClick={() => setMenu(false)}>{({ isActive }) => <><img src={`/assets/imgIcon${p}${isActive ? 'Active' : 'Default'}.svg`} width="24" height="24" alt="" /><span>{p}</span></>}</NavLink>)}</nav><p className="signed-in">Signed in · {me.displayName}<br /><button className="sign-out" onClick={signOut}>Sign out</button></p></aside><main id="main" tabIndex={-1}><header className="topbar"><span>Operations / {page ?? 'Not found'}</span>{page === 'Users' || page === 'Reports' ? <span className="demo-badge" title="Records come from the SafaiRoute API">Live data</span> : page === 'Routes' ? <span className="demo-badge" title="Vehicle positions come from the SafaiRoute API; routes are sample data">Live tracking · demo routes</span> : page === 'Settings' ? <span className="demo-badge" title="Zones come from the SafaiRoute API; the other settings are sample data">Live zones · demo settings</span> : <span className="demo-badge" title="All records and metrics are sample data">Demo data</span>}<span className="admin-label">{roleName}</span></header>{page && <><h1>{page}</h1><p className="description">{descriptions[page]}</p></>}{error ? <Card><p role="alert">{error}</p><Button onClick={load}>Retry</Button></Card> : !data ? <p role="status">Loading demo workspace…</p> : <Routes>{pages.map(p => <Route key={p} path={pathFor(p)} element={p === 'Users' ? <UsersPage me={me} notify={setMessage} /> : p === 'Reports' ? <ReportsPage notify={setMessage} /> : p === 'Routes' ? <div className="page-content"><TrackingPanel /><AdminPage key={p} page={p} data={data} save={save} setModal={setModal} notify={setMessage} saving={saving} /></div> : p === 'Settings' ? <div className="page-content"><ZonesPanel me={me} notify={setMessage} /><AdminPage key={p} page={p} data={data} save={save} setModal={setModal} notify={setMessage} saving={saving} /></div> : <AdminPage key={p} page={p} data={data} save={save} setModal={setModal} notify={setMessage} saving={saving} />} />)}<Route path="*" element={<Card><h1>Page not found</h1><Link to="/">Return to Overview</Link></Card>} /></Routes>}</main>{message && <div className="toast" role="status">{message}<button aria-label="Dismiss notification" onClick={() => setMessage('')}>×</button></div>}{modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}</>;
}

function AdminPage({ page, data, save, setModal, notify, saving }: PageProps) {
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('2026-12-01');
  const [selected, setSelected] = useState('');
  const [routeId, setRouteId] = useState('A-01');
  const [period, setPeriod] = useState('Last 7 days');
  const [settings, setSettings] = useState(data.settings);
  const areas = [...new Set([...data.settings.areas, 'Ward C'])];
  const teams = ['Team 01', 'Team 02', 'Team 03'];
  const reports = filterRows(data.reports, query, area, status);
  const collections = filterRows(data.collections.filter(c => c.date === date), '', area, status);
  const routes = filterRows(data.routes, '', area, status);
  const analysis = filterRows(analytics, '', area, status);
  const report = reports.find(r => r.id === selected) ?? reports[0];
  const route = routes.find(r => r.id === routeId) ?? routes[0];
  const collection = collections.find(c => c.id === selected) ?? collections[0];
  const commitReport = (next: Report) => save({ ...data, reports: data.reports.map(r => r.id === next.id ? next : r) });
  const commitRoute = (next: WasteRoute) => save({ ...data, routes: data.routes.map(r => r.id === next.id ? next : r) });
  function download() {
    if (page === 'Reports') exportCSV('reports', reportColumns.map(c => c.label), reports.map(r => reportColumns.map(c => r[c.key])));
    if (page === 'Collections') exportCSV('collections', [...collectionColumns.map(c => c.label), 'Date'], collections.map(r => [...collectionColumns.map(c => r[c.key]), r.date]));
    if (page === 'Routes') exportCSV('routes', routeColumns.map(c => c.label), routes.map(r => routeColumns.map(c => String(r[c.key]))));
    if (page === 'Analytics') exportCSV('analytics', analyticsColumns.map(c => c.label), analysis.map(r => analyticsColumns.map(c => r[c.key])));
    notify('Filtered demo records exported as CSV.');
  }
  function editSchedule(existing?: Collection) {
    setModal({ title: existing ? `Edit ${existing.id}` : 'Add schedule', fields: [
      { name: 'area', label: 'Service area', value: existing?.area ?? areas[0], options: areas },
      { name: 'waste', label: 'Waste type', value: existing?.waste ?? 'Mixed waste', options: ['Mixed waste', 'Recyclables', 'Organic'] },
      { name: 'team', label: 'Collection team', value: existing?.team ?? teams[0], options: teams },
      { name: 'date', label: 'Collection date', value: existing?.date ?? date, type: 'date' },
      { name: 'status', label: 'Status', value: existing?.status ?? 'Scheduled', options: ['Scheduled', 'In progress', 'Completed', 'Delayed'] },
    ], submit: async values => {
      const next: Collection = { ...values, id: existing?.id ?? `S-${String(Math.max(0, ...data.collections.map(c => Number(c.id.slice(2)))) + 1).padStart(3, '0')}` } as Collection;
      await save({ ...data, collections: existing ? data.collections.map(c => c.id === existing.id ? next : c) : [...data.collections, next] });
      setDate(next.date); setArea(''); setStatus(''); setSelected(next.id);
    } });
  }
  const toolbar = <div className="toolbar">{(page === 'Reports' || page === 'Users') && <input className="search" type="search" aria-label={`Search ${page.toLowerCase()}`} placeholder={`Search ${page.toLowerCase()}`} value={query} onChange={e => setQuery(e.target.value)} />}{page === 'Collections' && <input className="date-filter" aria-label="Collection date" type="date" value={date} required onChange={e => setDate(e.target.value)} />}{page === 'Routes' && <select className="primary" aria-label="Selected route" value={route?.id ?? ''} onChange={e => setRouteId(e.target.value)}>{!routes.length && <option value="">No routes</option>}{routes.map(r => <option key={r.id} value={r.id}>Route {r.id}</option>)}</select>}{page === 'Analytics' && <select className="primary" aria-label="Analytics period" value={period} onChange={e => setPeriod(e.target.value)}><option>Last 7 days</option></select>}<select aria-label="Filter by ward" value={area} onChange={e => setArea(e.target.value)}><option value="">All wards</option>{areas.map(a => <option key={a}>{a}</option>)}</select><select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{(page === 'Reports' ? ['Open', 'In progress', 'Resolved'] : page === 'Collections' ? ['Scheduled', 'In progress', 'Completed', 'Delayed'] : page === 'Routes' ? ['Active', 'Scheduled'] : page === 'Users' ? ['Active', 'Suspended'] : ['Completed', 'In progress']).map(s => <option key={s}>{s}</option>)}</select><Button onClick={download}>Export CSV</Button></div>;
  if (page === 'Overview') return <div className="page-content"><Stats items={[
    ['Scheduled stops', '124', 'Today'], ['Completed', '98', '79% of scheduled'], ['Open reports', '12', '3 need assignment'], ['Active vehicles', '8', '2 available'],
  ]} /><div className="overview-panels"><Chart /><Card className="attention"><h2>Attention needed</h2><Link to="/reports">3 unassigned reports</Link><Link to="/routes">2 route exceptions</Link><Link to="/collections">1 delayed collection</Link></Card></div><h2 className="section-title">Latest service reports</h2><DataTable label="Latest service reports" columns={reportColumns} rows={data.reports} /></div>;
  if (page === 'Reports') return <div className="page-content">{toolbar}<DataTable label="Service reports" columns={reportColumns} rows={reports} selected={report?.id} onSelect={r => setSelected(r.id)} />{report && <Card className="detail"><h2>Selected · {report.id}</h2><p>{report.issue} · {report.area} · {report.team ? `Assigned ${report.team.toLowerCase()}` : 'Unassigned'}</p><div className="actions"><Button primary disabled={saving || report.status === 'Resolved'} onClick={() => setModal({ title: `Assign collector · ${report.id}`, fields: [{ name: 'team', label: 'Collector team', value: report.team || teams[0], options: teams }], submit: values => commitReport({ ...report, team: values.team, status: 'In progress' }) })}>Assign collector</Button><Button disabled={saving || report.status === 'Resolved'} onClick={() => commitReport({ ...report, status: 'Resolved' })}>{report.status === 'Resolved' ? 'Resolved' : 'Mark resolved'}</Button></div></Card>}</div>;
  if (page === 'Collections') return <div className="page-content">{toolbar}<Stats items={[
    ['Planned', '124', 'Today'], ['Complete', '98', '79%'], ['Exceptions', '4', 'Review needed'],
  ]} /><DataTable label="Collection schedules" columns={collectionColumns} rows={collections} selected={collection?.id} onSelect={c => setSelected(c.id)} /><div className="actions"><Button primary onClick={() => editSchedule()}>+ Add schedule</Button><Button disabled={!collection} onClick={() => editSchedule(collection)}>Edit selected</Button></div></div>;
  if (page === 'Routes') return <div className="page-content">{toolbar}{route && <div className="route-panels"><Card className="map-card"><h2>Route preview · schematic</h2><RouteMap /><p>{route.stops} stops · {route.completed} completed</p></Card><Card className="assignment"><h2>Assignment</h2><p className="route-name">Route {route.id} · {route.area}</p><p>Vehicle {route.vehicle} · {route.team}</p><Button primary disabled={saving || route.optimized} onClick={() => commitRoute({ ...route, optimized: true })}>{route.optimized ? 'Optimized (demo)' : 'Optimize route'}</Button><Button disabled={saving} onClick={() => setModal({ title: `Assign vehicle · ${route.id}`, fields: [{ name: 'vehicle', label: 'Vehicle', value: route.vehicle, options: ['V-01', 'V-02', 'V-03', 'V-04'] }, { name: 'team', label: 'Team', value: route.team, options: teams }], submit: values => commitRoute({ ...route, vehicle: values.vehicle, team: values.team }) })}>Assign vehicle</Button></Card></div>}<DataTable label="Collection routes" columns={routeColumns} rows={routes} selected={route?.id} onSelect={r => setRouteId(r.id)} /></div>;
  if (page === 'Analytics') return <div className="page-content">{toolbar}<Stats items={[
    ['Completion', '87%', 'Sample period'], ['Reports resolved', '32', 'Sample period'], ['Exceptions', '8', 'Sample period'],
  ]} /><Chart /><DataTable label="Area performance" columns={analyticsColumns} rows={analysis} /></div>;
  return <div className="page-content"><Card className="settings-card"><h2>Service configuration (demo)</h2><p>Service areas · {settings.areas.join(', ')} (sample)</p><p>Waste categories · {settings.categories}</p><Button primary onClick={() => setModal({ title: 'Manage service areas', fields: [{ name: 'areas', label: 'Service areas (comma separated)', value: settings.areas.join(', ') }, { name: 'categories', label: 'Waste categories', value: settings.categories }], submit: async values => {
    const next = { ...settings, areas: [...new Set(values.areas.split(',').map(a => a.trim()).filter(Boolean))], categories: values.categories };
    if (!next.areas.length) { notify('Enter at least one service area.'); return; }
    await save({ ...data, settings: next }); setSettings(next);
  } })}>Manage service areas</Button></Card><Card className="settings-card"><h2>Notifications &amp; access</h2><label className="setting-toggle">Pickup reminders · <select aria-label="Pickup reminders" value={String(settings.reminders)} onChange={e => setSettings({ ...settings, reminders: e.target.value === 'true' })}><option value="true">Enabled</option><option value="false">Disabled</option></select></label><label className="setting-toggle">Role-based access · <select aria-label="Role-based access" value={String(settings.access)} onChange={e => setSettings({ ...settings, access: e.target.value === 'true' })}><option value="true">Enabled</option><option value="false">Disabled</option></select></label><Button primary disabled={saving} onClick={() => save({ ...data, settings })}>Save configuration</Button></Card><details className="demo-details"><summary>About this demo</summary><p>All data is fictional. Dashboard totals and analytics reproduce Figma sample snapshots, independently of the editable rows. The route map is illustrative, and Optimize route records a simulated optimization. Permissions and reminders are local preferences; no authentication, messages, live tracking or backend is connected.</p><Button onClick={() => setModal({ title: 'Reset demo data', fields: [{ name: 'confirmation', label: 'Choose to restore the original sample records', value: 'Restore sample data', options: ['Restore sample data'] }], submit: async () => { await save(structuredClone(seed)); setSettings(structuredClone(seed.settings)); } })}>Reset demo data</Button></details></div>;
}
