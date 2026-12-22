import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Brand, Button, Card } from './components';
import { ApiError, authApi, errorText, isStaffAdmin, type ApiUser } from './http';

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return <main id="main" className="auth-page" tabIndex={-1}><Card className="auth-card"><Brand /><div><h1>{title}</h1><p className="description">{subtitle}</p></div>{children}</Card></main>;
}

/** Admin sign-in (backend-foundation.md §13 step 5). Residents and collectors are sent to the app. */
export function LoginPage({ onSignedIn, notice }: { onSignedIn: (user: ApiUser) => void; notice?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(notice ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Sign in · SafaiRoute Admin'; }, []);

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

  return <AuthShell title="Sign in" subtitle="For municipality staff who manage waste collection."><form className="auth-form" onSubmit={submit}>
    <div className="form-field"><label htmlFor="login-email">Email</label><input id="login-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></div>
    <div className="form-field"><label htmlFor="login-password">Password</label><input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" primary disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
  </form></AuthShell>;
}
