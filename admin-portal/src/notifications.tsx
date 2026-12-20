import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { notificationsApi, type ApiNotification } from './http';

/** How often the bell checks for new notifications. */
const POLL_MS = 30_000;

const when = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Where a notification leads: the report or the route it is about. */
const target = (n: ApiNotification) => n.reportId ? `/reports?report=${n.reportId}` : n.routeId ? `/routes?route=${n.routeId}` : null;

/**
 * The bell in the top bar: what needs staff attention in their wards (new reports to check, stops the
 * driver could not collect, problems on a route, routes finished). Backend: GET /notifications.
 */
export function NotificationBell() {
  const [inbox, setInbox] = useState<{ items: ApiNotification[]; unreadCount: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const load = useCallback(() => {
    notificationsApi.list().then(r => { setInbox(r); setFailed(false); }).catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener('focus', load);
    return () => { clearInterval(timer); window.removeEventListener('focus', load); };
  }, [load]);

  // Close on Escape, on a click outside, and after moving to another page.
  useEffect(() => {
    if (!open) return;
    // Escape hands focus back to the bell, so keyboard users are not left at the top of the page.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', click); };
  }, [open]);
  useEffect(() => setOpen(false), [location.pathname, location.search]);

  const openOne = (n: ApiNotification) => {
    if (!n.readAt) {
      setInbox(b => b && { unreadCount: Math.max(0, b.unreadCount - 1), items: b.items.map(i => i.id === n.id ? { ...i, readAt: new Date().toISOString() } : i) });
      notificationsApi.read(n.id).then(r => setInbox(b => b && { ...b, unreadCount: r.unreadCount })).catch(load);
    }
    const to = target(n);
    if (to) navigate(to);
  };
  const readAll = () => {
    setInbox(b => b && { unreadCount: 0, items: b.items.map(i => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })) });
    notificationsApi.readAll().catch(load);
  };

  const unread = inbox?.unreadCount ?? 0;
  return <div className="bell" ref={box}>
    <button ref={button} className="bell-button" aria-haspopup="true" aria-expanded={open} onClick={() => { setOpen(o => !o); if (!open) load(); }}
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0" />
      </svg>
      {unread > 0 && <span className="bell-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
    </button>
    {open && <div className="bell-panel" role="dialog" aria-label="Notifications">
      <div className="bell-head">
        <strong>Notifications</strong>
        {unread > 0 && <button className="link-button" onClick={readAll}>Mark all as read</button>}
      </div>
      {failed && !inbox && <p className="bell-empty" role="alert">Notifications could not be loaded. They will try again shortly.</p>}
      {!failed && !inbox && <p className="bell-empty" role="status">Loading…</p>}
      {inbox && !inbox.items.length && <p className="bell-empty">Nothing new. New reports, skipped stops and problems on routes will show here.</p>}
      {inbox && inbox.items.length > 0 && <ul>
        {inbox.items.map(n => <li key={n.id}>
          <button className={n.readAt ? 'bell-item' : 'bell-item unread'} onClick={() => openOne(n)}>
            <span className="bell-title">{n.title}</span>
            <span className="bell-body">{n.body}</span>
            <span className="bell-time">{when(n.createdAt)}{n.readAt ? '' : ' · New'}</span>
          </button>
        </li>)}
      </ul>}
    </div>}
  </div>;
}
