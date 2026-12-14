import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Card } from './components';
import { ApiError, authApi, errorText, isStaffAdmin, roleLabel, type ApiUser } from './http';

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return <main id="main" className="auth-page" tabIndex={-1}><Card className="auth-card"><div className="brand"><span className="brand-symbol"><img src="/assets/imgIconBrandActive.svg" alt="" width="24" height="24" /></span><span><strong>SmartWaste</strong><small>COLLECTIVE CARE</small></span></div><div><h1>{title}</h1><p className="description">{subtitle}</p></div>{children}</Card></main>;
}

/** Admin sign-in (backend-foundation.md §13 step 5). Residents and collectors are sent to the app. */
export function LoginPage({ onSignedIn, notice }: { onSignedIn: (user: ApiUser) => void; notice?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(notice ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'SmartWaste · Sign in'; }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const user = await authApi.login(email, password);
      if (!isStaffAdmin(user)) {
        await authApi.logout();
        setError('This portal is for administrators and supervisors. Residents and collectors use the SafaiRoute app.');
        return;
      }
      onSignedIn(user);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'RATE_LIMITED' ? e.message : errorText(e));
    } finally { setBusy(false); }
  }

  return <AuthShell title="Sign in" subtitle="Admin workspace for operations staff."><form className="auth-form" onSubmit={submit}>
    <div className="form-field"><label htmlFor="login-email">Email</label><input id="login-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></div>
    <div className="form-field"><label htmlFor="login-password">Password</label><input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" primary disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</Button>
  </form></AuthShell>;
}

/** /invite/:token — staff set their password from the link an administrator shared. */
export function InvitePage() {
  const { token = '' } = useParams();
  const [info, setInfo] = useState<Awaited<ReturnType<typeof authApi.invitation>> | null>(null);
  const [loadError, setLoadError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ApiUser | null>(null);
  useEffect(() => { document.title = 'SmartWaste · Accept invitation'; authApi.invitation(token).then(setInfo).catch(e => setLoadError(errorText(e))); }, [token]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    try { setDone(await authApi.acceptInvitation(token, password)); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  if (loadError) return <AuthShell title="Invitation" subtitle="Set up your staff account."><p className="form-error" role="alert">{loadError}</p><Link to="/">Go to sign in</Link></AuthShell>;
  if (!info) return <AuthShell title="Invitation" subtitle="Set up your staff account."><p role="status">Checking invitation…</p></AuthShell>;
  if (done) {
    const portal = isStaffAdmin(done);
    return <AuthShell title="Account ready" subtitle={`Welcome, ${done.displayName}.`}><p>{portal ? 'You can now sign in to the admin workspace.' : `Sign in to the SafaiRoute app with ${done.email} and your new password.`}</p>{portal && <Link className="button primary" to="/">Go to sign in</Link>}</AuthShell>;
  }
  return <AuthShell title="Accept invitation" subtitle={`${info.displayName} · ${roleLabel[info.role]}${info.serviceArea ? ` · ${info.serviceArea}` : ''}`}><form className="auth-form" onSubmit={submit}>
    <div className="form-field"><label htmlFor="invite-email">Email</label><input id="invite-email" type="email" value={info.email} readOnly /></div>
    <div className="form-field"><label htmlFor="invite-password">New password</label><input id="invite-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} /></div>
    <div className="form-field"><label htmlFor="invite-confirm">Confirm password</label><input id="invite-confirm" type="password" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" primary disabled={busy}>{busy ? 'Saving…' : 'Set password'}</Button>
  </form></AuthShell>;
}
