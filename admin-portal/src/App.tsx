import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Button, Card } from './components';
import { InvitePage, LoginPage } from './auth';
import { ApiError, authApi, isStaffAdmin, roleLabel, type ApiUser } from './http';
import { UsersPage } from './users';
import { ZonesPanel } from './zones';
import { ReportsPage } from './reports';
import { TrackingPanel } from './tracking';
import { RoutesPanel } from './routes';
import { VehiclesPanel } from './fleet';

const pages = ['Overview', 'Reports', 'Collections', 'Routes', 'Users', 'Analytics', 'Settings'] as const;
type Page = typeof pages[number];
const descriptions: Record<Page, string> = {
  Overview: 'Monitor the collection network and service requests.', Reports: 'Review, assign and resolve citizen reports.',
  Collections: 'Manage schedules and monitor pickup completion.', Routes: 'Plan and assign efficient collection routes.',
  Users: 'Manage residents, collectors and authorized administrators.', Analytics: 'Understand collection performance and service quality.',
  Settings: 'Configure collection zones and collection locations.',
};
const pathFor = (page: Page) => page === 'Overview' ? '/' : `/${page.toLowerCase()}`;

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
  const [message, setMessage] = useState('');
  const [menu, setMenu] = useState(false);
  const [fleetVersion, setFleetVersion] = useState(0);
  const location = useLocation();
  const roleName = me.primaryRole ? roleLabel[me.primaryRole] : 'Staff';
  const page = pages.find(p => pathFor(p) === location.pathname);
  // Earlier builds kept sample records in this browser; drop them.
  useEffect(() => { try { localStorage.removeItem('smartwaste-demo-v1'); } catch { /* storage unavailable */ } }, []);
  useEffect(() => { setMenu(false); document.title = `SmartWaste · ${page ?? 'Page not found'}`; }, [location.pathname, page]);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(''), 5000); return () => clearTimeout(timer); }, [message]);
  const content: Record<Page, ReactNode> = {
    Overview: <OverviewPage />,
    Reports: <ReportsPage notify={setMessage} />,
    Collections: <NotBuilt what="Collection schedules" needs="the fleet and scheduling modules" />,
    Routes: <div className="page-content"><RoutesPanel notify={setMessage} vehiclesVersion={fleetVersion} /><VehiclesPanel notify={setMessage} onChanged={() => setFleetVersion(v => v + 1)} /><TrackingPanel /></div>,
    Users: <UsersPage me={me} notify={setMessage} />,
    Analytics: <NotBuilt what="Analytics" needs="completed collections to measure" />,
    Settings: <ZonesPanel me={me} notify={setMessage} />,
  };
  return <><a className="skip-link" href="#main">Skip to content</a><button className="menu-toggle" aria-expanded={menu} aria-controls="sidebar" onClick={() => setMenu(!menu)}>{menu ? 'Close menu' : 'Open menu'}</button><aside id="sidebar" className={`sidebar ${menu ? 'is-open' : ''}`}><Link to="/" className="brand"><span className="brand-symbol"><img src="/assets/imgIconBrandActive.svg" alt="" width="24" height="24" /></span><span><strong>SmartWaste</strong><small>COLLECTIVE CARE</small></span></Link><p className="workspace-label">ADMIN WORKSPACE</p><nav aria-label="Admin navigation">{pages.map(p => <NavLink key={p} to={pathFor(p)} end onClick={() => setMenu(false)}>{({ isActive }) => <><img src={`/assets/imgIcon${p}${isActive ? 'Active' : 'Default'}.svg`} width="24" height="24" alt="" /><span>{p}</span></>}</NavLink>)}</nav><p className="signed-in">Signed in · {me.displayName}<br /><button className="sign-out" onClick={signOut}>Sign out</button></p></aside><main id="main" tabIndex={-1}><header className="topbar"><span>Operations / {page ?? 'Not found'}</span><span className="admin-label">{roleName}</span></header>{page && <><h1>{page}</h1><p className="description">{descriptions[page]}</p></>}<Routes>{pages.map(p => <Route key={p} path={pathFor(p)} element={content[p]} />)}<Route path="*" element={<Card><h1>Page not found</h1><Link to="/">Return to Overview</Link></Card>} /></Routes></main>{message && <div className="toast" role="status">{message}<button aria-label="Dismiss notification" onClick={() => setMessage('')}>×</button></div>}</>;
}

/** No dashboard figures until there is real collection data; point to the pages that are live. */
function OverviewPage() {
  return <div className="page-content"><Card className="detail"><h2>Live today</h2><p>The dashboard will summarise collections once scheduling and routing are built. These pages already work with real data:</p><Link to="/reports">Reports · verify, prioritise, assign and close citizen reports</Link><Link to="/routes">Routes · live positions of collectors sharing their location</Link><Link to="/users">Users · residents, collectors and staff invitations</Link><Link to="/settings">Settings · collection zones and locations</Link></Card></div>;
}

function NotBuilt({ what, needs }: { what: string; needs: string }) {
  return <Card className="detail"><h2>Not built yet</h2><p>{what} will appear here once {needs} exist. Nothing on this page is sample data.</p></Card>;
}
