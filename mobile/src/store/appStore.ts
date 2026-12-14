import { useSyncExternalStore } from 'react';

import { authApi, type AccountUser } from '@/api/auth';
import { ApiError } from '@/api/client';
import { reportsApi, type ApiReport } from '@/api/reports';
import { tokenStore } from '@/api/tokenStore';
import {
  INITIAL_NOTIFICATIONS,
  INITIAL_STOPS,
  type NotificationItem,
  type Role,
  type Stop,
} from '@/mocks/data';

/**
 * App store. The session (signed-in account and role) and the resident's reports come from the
 * SafaiRoute API; notifications and stops are still mock data until those backend modules exist.
 */
export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';

type State = {
  status: SessionStatus;
  user: AccountUser | null;
  role: Role | null;
  /** null until loaded. */
  reports: ApiReport[] | null;
  reportsError: string | null;
  notifications: NotificationItem[];
  stops: Stop[];
  reminderOn: boolean;
  notificationsEnabled: boolean;
};

const initialState = (status: SessionStatus = 'signedOut'): State => ({
  status,
  user: null,
  role: null,
  reports: null,
  reportsError: null,
  notifications: INITIAL_NOTIFICATIONS,
  stops: INITIAL_STOPS,
  reminderOn: false,
  notificationsEnabled: true,
});

let state: State = initialState('loading');
const listeners = new Set<() => void>();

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

  markNotificationRead(id: string) {
    setState((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
  },
  toggleReminder() {
    setState((s) => ({ reminderOn: !s.reminderOn }));
  },
  toggleNotifications() {
    setState((s) => ({ notificationsEnabled: !s.notificationsEnabled }));
  },

  collectStop(id: string, input: { wasteType: string; quantityKg?: number; notes?: string; photoUri?: string }) {
    setState((s) => ({
      stops: s.stops.map((stop) =>
        stop.id === id ? { ...stop, ...input, status: 'collected', timeLabel: `Today · ${kathmanduTime()}` } : stop,
      ),
    }));
  },
  reportException(id: string, input: { reason: string; notes?: string; photoUri?: string }) {
    setState((s) => ({
      stops: s.stops.map((stop) =>
        stop.id === id
          ? {
              ...stop,
              status: 'exception',
              exceptionReason: input.reason.toLowerCase(),
              notes: input.notes,
              photoUri: input.photoUri,
              timeLabel: `Today · ${kathmanduTime()}`,
            }
          : stop,
      ),
    }));
  },
};
