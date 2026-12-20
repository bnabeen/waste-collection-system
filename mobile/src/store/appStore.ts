import { useSyncExternalStore } from 'react';

import { authApi, type AccountUser } from '@/api/auth';
import { ApiError } from '@/api/client';
import { notificationsApi, type ApiNotification } from '@/api/notifications';
import { reportsApi, type ApiReport } from '@/api/reports';
import type { DriverRoute } from '@/api/routes';
import { tokenStore } from '@/api/tokenStore';
import { routesApi } from '@/api/routes';
import type { Role } from '@/mocks/data';

/**
 * App store. The session (signed-in account and role), the resident's reports and notifications, and
 * the collector's route come from the SafaiRoute API.
 */
export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';

type State = {
  status: SessionStatus;
  user: AccountUser | null;
  role: Role | null;
  /** null until loaded. */
  reports: ApiReport[] | null;
  reportsError: string | null;
  /** The resident's notifications, newest first; null until loaded. */
  notifications: ApiNotification[] | null;
  unreadCount: number;
  notificationsError: string | null;
  /** A notification that arrived while the app was open, shown as a banner until dismissed. */
  banner: ApiNotification | null;
  /** The collector's route: undefined until loaded, null when none is assigned. */
  route: DriverRoute | null | undefined;
  routeError: string | null;
};

const initialState = (status: SessionStatus = 'signedOut'): State => ({
  status,
  user: null,
  role: null,
  reports: null,
  reportsError: null,
  notifications: null,
  unreadCount: 0,
  notificationsError: null,
  banner: null,
  route: undefined,
  routeError: null,
});

let state: State = initialState('loading');
const listeners = new Set<() => void>();
/** Notification ids already seen in this session, and whose they are: a new id later becomes the banner. */
let seenNotifications: Set<string> | null = null;
let seenFor: string | null = null;

function setState(update: (s: State) => Partial<State>) {
  state = { ...state, ...update(state) };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}

/** "10:24 AM" in Asia/Kathmandu, the service area's time zone. */
export function kathmanduTime(date = new Date()) {
  return date.toLocaleTimeString('en-US', { timeZone: 'Asia/Kathmandu', hour: 'numeric', minute: '2-digit' });
}

/** "7 Dec" in Asia/Kathmandu. */
export function kathmanduDate(date = new Date()) {
  return date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short' });
}

export const actions = {
  /** Store a signed-in account. Admin and supervisor accounts use the web admin portal. */
  setUser(user: AccountUser) {
    const role: Role = user.primaryRole === 'COLLECTOR' ? 'collector' : 'resident';
    setState(() => ({ status: 'signedIn', user, role }));
  },

  /** On launch: resume the saved session if the API still accepts it. */
  async restoreSession() {
    if (!(await tokenStore.get())) {
      setState(() => ({ status: 'signedOut' }));
      return;
    }
    try {
      const user = await authApi.me();
      if (user.primaryRole === 'RESIDENT' || user.primaryRole === 'COLLECTOR') actions.setUser(user);
      else await actions.signOut();
    } catch {
      // Expired, revoked or offline: sign in again.
      await tokenStore.clear();
      setState(() => ({ status: 'signedOut' }));
    }
  },

  async signOut() {
    seenNotifications = null;
    seenFor = null;
    await authApi.logout().catch(() => tokenStore.clear());
    state = initialState('signedOut');
    listeners.forEach((l) => l());
  },

  /** Load the resident's reports from the API (newest first). */
  async loadReports() {
    try {
      const reports = await reportsApi.list();
      setState(() => ({ reports, reportsError: null }));
    } catch (e) {
      setState(() => ({ reportsError: e instanceof ApiError ? e.message : 'Could not load your reports.' }));
    }
  },

  /** Put a report the API just returned at the top of the list (new) or update it in place. */
  reportSaved(report: ApiReport) {
    setState((s) => ({ reports: [report, ...(s.reports ?? []).filter((r) => r.id !== report.id)] }));
  },

  /**
   * Load the signed-in person's notifications (GET /notifications). An unread one that was not there
   * at the previous check is shown as a banner; the first load after sign-in only fills the list.
   */
  async loadNotifications() {
    try {
      const inbox = await notificationsApi.list();
      const owner = state.user?.id ?? null;
      if (owner !== seenFor) {
        seenNotifications = null;
        seenFor = owner;
      }
      const fresh = seenNotifications ? inbox.items.find((n) => !n.readAt && !seenNotifications?.has(n.id)) : undefined;
      seenNotifications = new Set([...(seenNotifications ?? []), ...inbox.items.map((n) => n.id)]);
      setState((s) => ({
        notifications: inbox.items, unreadCount: inbox.unreadCount, notificationsError: null, banner: fresh ?? s.banner,
      }));
    } catch (e) {
      setState(() => ({ notificationsError: e instanceof ApiError ? e.message : 'Could not load your notifications.' }));
    }
  },

  dismissBanner() {
    setState(() => ({ banner: null }));
  },

  /** Mark one notification read: shown at once, then saved (a failure reloads the real state). */
  async markNotificationRead(id: string) {
    if (state.banner?.id === id) setState(() => ({ banner: null }));
    const target = state.notifications?.find((n) => n.id === id);
    if (!target || target.readAt) return;
    const now = new Date().toISOString();
    setState((s) => ({
      notifications: s.notifications?.map((n) => (n.id === id ? { ...n, readAt: now } : n)) ?? null,
      unreadCount: Math.max(0, s.unreadCount - 1),
    }));
    try {
      const res = await notificationsApi.read(id);
      setState(() => ({ unreadCount: res.unreadCount }));
    } catch {
      await actions.loadNotifications();
    }
  },

  async markAllNotificationsRead() {
    const now = new Date().toISOString();
    setState((s) => ({ notifications: s.notifications?.map((n) => ({ ...n, readAt: n.readAt ?? now })) ?? null, unreadCount: 0 }));
    try {
      await notificationsApi.readAll();
    } catch {
      await actions.loadNotifications();
    }
  },

  /** Load the collector's route (GET /routes/mine). */
  async loadRoute() {
    try {
      const route = await routesApi.mine();
      setState(() => ({ route, routeError: null }));
    } catch (e) {
      setState(() => ({ routeError: e instanceof ApiError ? e.message : 'Could not load your route.' }));
    }
  },

  /** Store the route a driver action (start, arrive, complete, skip) returned. */
  routeSaved(route: DriverRoute) {
    setState(() => ({ route, routeError: null }));
  },
};
