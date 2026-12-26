import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Brand, Button, Card } from './components';
import { LoginPage } from './auth';
import { ApiError, authApi, isStaffAdmin, type ApiUser } from './http';
import { UsersPage } from './users';
import { ZonesPanel } from './zones';
import { ReportsPage } from './reports';
import { TrackingPanel } from './tracking';
import { RoutesPanel } from './routes';
import { SchedulesPanel } from './schedules';
import { VehiclesPanel } from './fleet';
import { HomePage } from './home';
import { StatisticsPage } from './analytics';
import { NotificationBell } from './notifications';
import { SHOW_PICKUP_SCHEDULE } from './features';

/**
 * Pages in the order of a working day: check reports, plan routes, follow the trucks.
 * Setup pages come after. Only pages that work on real data are listed: nothing unbuilt is shown.
 */
type PageKey = 'home' | 'reports' | 'routes' | 'live' | 'analytics' | 'schedule' | 'users' | 'areas';
type PageDef = { key: PageKey; label: string; path: string; group: 'day' | 'setup'; description: string; icon: ReactNode };
const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const PAGES: PageDef[] = ([
  { key: 'home', label: 'Home', path: '/', group: 'day', description: '', icon: svg(<><path d="M4 11 12 4l8 7" /><path d="M6 10v9h12v-9" /><path d="M10 19v-5h4v5" /></>) },
  { key: 'reports', label: 'Reports', path: '/reports', group: 'day', description: 'Problems residents sent from the app. Check each one, then send a collector or add it to a route.', icon: svg(<><path d="M6 3h9l3 3v15H6z" /><path d="M9 10h6M9 14h6M9 18h3" /></>) },
  { key: 'routes', label: 'Routes', path: '/routes', group: 'day', description: 'Make a route for one truck from the checked reports, then send it to the driver’s phone.', icon: svg(<><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" /></>) },
  { key: 'live', label: 'Live trucks', path: '/live', group: 'day', description: 'Where each truck is now, and your list of trucks: what each carries, who drives it and where it starts the day.', icon: svg(<><path d="M3 7h11v9H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>) },
  { key: 'analytics', label: 'Statistics', path: '/analytics', group: 'day', description: 'How collection is going: stops, waste, reports and trucks for the dates and ward you choose.', icon: svg(<><path d="M4 20h16" /><path d="M7 16v-5M12 16V6M17 16v-8" /></>) },
  { key: 'schedule', label: 'Pickup schedule', path: '/schedule', group: 'setup', description: 'Which days the truck comes to each zone. Residents see these days in the app and are told when they change.', icon: svg(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>) },
  { key: 'users', label: 'People', path: '/users', group: 'setup', description: 'Residents, collectors and office staff. Add accounts with a password, and change what each person can do.', icon: svg(<><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6" /></>) },
  { key: 'areas', label: 'Wards & zones', path: '/areas', group: 'setup', description: 'The places you collect from. Each ward is split into zones, and every resident belongs to the zone around their home.', icon: svg(<><path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z" /><path d="M9 4v14M15 6v14" /></>) },
] as PageDef[]).filter(p => p.key !== 'schedule' || SHOW_PICKUP_SCHEDULE);
const GROUPS: { key: PageDef['group']; label: string | null }[] = [{ key: 'day', label: null }, { key: 'setup', label: 'Set up' }];

/** Session gate: every page needs an admin or supervisor session. */
export default function App() {
  const [me, setMe] = useState<ApiUser | null | undefined>(undefined);
  const [authError, setAuthError] = useState('');
  const check = () => {
    setAuthError('');
    authApi.me().then(setMe).catch(e => { if (e instanceof ApiError && e.status === 401) setMe(null); else setAuthError(e instanceof ApiError ? e.message : 'SafaiRoute could not reach the server. Check that the API is running, then try again.'); });
  };
  useEffect(() => { check(); }, []);
  useEffect(() => { const expired = () => setMe(null); window.addEventListener('auth:expired', expired); return () => window.removeEventListener('auth:expired', expired); }, []);

  if (authError) return <main id="main" className="auth-page"><Card className="auth-card"><Brand /><h1>Can’t connect</h1><p role="alert">{authError}</p><Button primary onClick={check}>Try again</Button></Card></main>;
  if (me === undefined) return <main id="main" className="auth-page"><p role="status">Checking your session…</p></main>;
  if (!me || !isStaffAdmin(me)) return <LoginPage onSignedIn={setMe} notice={me ? 'This portal is for administrators and supervisors.' : undefined} />;
  return <Workspace me={me} signOut={async () => { await authApi.logout().catch(() => undefined); setMe(null); }} />;
}

/** Live trucks: where the trucks are now, and the list of trucks (formerly its own Vehicles page), as two tabs. */
function LiveTrucksPage({ notify, onChanged }: { notify: (t: string) => void; onChanged: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = new URLSearchParams(location.search).get('tab') === 'trucks' ? 'trucks' : 'now';
  const tabs = [{ key: 'now', label: 'Out now' }, { key: 'trucks', label: 'All trucks' }] as const;
  return <div className="page-content">
    <div className="tabs" role="tablist" aria-label="Live trucks sections">
      {tabs.map(t => <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-controls={`panel-${t.key}`} aria-selected={tab === t.key} className={tab === t.key ? 'tab is-active' : 'tab'}
        onClick={() => navigate(t.key === 'now' ? '/live' : '/live?tab=trucks', { replace: true })}>{t.label}</button>)}
    </div>
    <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-panel">
      {tab === 'now' ? <TrackingPanel /> : <VehiclesPanel notify={notify} onChanged={onChanged} />}
    </div>
  </div>;
}

function Workspace({ me, signOut }: { me: ApiUser; signOut: () => Promise<void> }) {
  const [message, setMessage] = useState('');
  const [menu, setMenu] = useState(false);
  const [fleetVersion, setFleetVersion] = useState(0);
  const location = useLocation();
  const page = PAGES.find(p => p.path === location.pathname);
  // Earlier builds kept sample records in this browser; drop them.
  useEffect(() => { try { localStorage.removeItem('smartwaste-demo-v1'); } catch { /* storage unavailable */ } }, []);
  useEffect(() => { setMenu(false); document.title = `${page?.label ?? 'Page not found'} · SafaiRoute Admin`; }, [location.pathname, page]);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(''), 5000); return () => clearTimeout(timer); }, [message]);
  const content: Record<PageKey, ReactNode> = {
    home: <HomePage me={me} />,
    reports: <ReportsPage notify={setMessage} />,
    routes: <div className="page-content"><RoutesPanel notify={setMessage} vehiclesVersion={fleetVersion} /></div>,
    live: <LiveTrucksPage notify={setMessage} onChanged={() => setFleetVersion(v => v + 1)} />,
    analytics: <StatisticsPage />,
    schedule: <div className="page-content"><SchedulesPanel notify={setMessage} /></div>,
    users: <UsersPage me={me} notify={setMessage} />,
    areas: <ZonesPanel me={me} notify={setMessage} />,
  };
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside id="sidebar" className={`sidebar ${menu ? 'is-open' : ''}`}>
      <Link to="/" className="brand-link" aria-label="SafaiRoute Admin, go to Home"><Brand /></Link>
      <nav aria-label="Admin navigation">
        {GROUPS.map(g => <div className={`nav-group nav-${g.key}`} key={g.key}>
          {g.label && <p className="nav-heading">{g.label}</p>}
          {PAGES.filter(p => p.group === g.key).map(p => <NavLink key={p.key} to={p.path} end onClick={() => setMenu(false)}>{p.icon}<span>{p.label}</span></NavLink>)}
        </div>)}
      </nav>
      <div className="sidebar-foot">
        <p className="sidebar-user"><strong>{me.displayName}</strong><span>{me.email ?? me.phone ?? ''}</span></p>
        <button className="sign-out" onClick={signOut}>{svg(<><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l5-5-5-5" /><path d="M15 12H4" /></>)}<span>Sign out</span></button>
      </div>
    </aside>
    <main id="main" tabIndex={-1}>
      <div className="workspace-inner">
        <header className="topbar">
          <div className="topbar-left">
            <button className="menu-toggle" aria-expanded={menu} aria-controls="sidebar" aria-label={menu ? 'Close menu' : 'Open menu'} onClick={() => setMenu(!menu)}>
              {svg(menu ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />)}
            </button>
            {page && <h1>{page.label}</h1>}
          </div>
          <span className="topbar-actions"><NotificationBell /></span>
        </header>
        {page?.description && <p className="description">{page.description}</p>}
        <Routes>
          {PAGES.map(p => <Route key={p.key} path={p.path} element={content[p.key]} />)}
          <Route path="/settings" element={<Navigate to="/areas" replace />} />
          <Route path="/collections" element={<Navigate to={SHOW_PICKUP_SCHEDULE ? '/schedule' : '/'} replace />} />
          {!SHOW_PICKUP_SCHEDULE && <Route path="/schedule" element={<Navigate to="/" replace />} />}
          <Route path="/vehicles" element={<Navigate to="/live?tab=trucks" replace />} />
          <Route path="*" element={<Card className="detail"><h1>Page not found</h1><p>This address doesn’t match any page.</p><Link className="button primary" to="/">Go to Home</Link></Card>} />
        </Routes>
      </div>
    </main>
    {message && <div className="toast" role="status">{message}<button aria-label="Dismiss notification" onClick={() => setMessage('')}>×</button></div>}
  </>;
}
