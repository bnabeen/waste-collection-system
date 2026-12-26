import { useEffect } from 'react';

import { startPush } from '@/lib/push';
import type { InboxRole } from '@/lib/notifications';
import { actions } from '@/store/appStore';

/**
 * How often the app checks for new notifications while it is open. Short, so a "collection vehicle is
 * nearby" alert reaches the resident while there is still time to bring the waste out. While the app
 * is closed, phone push alerts do this (`lib/push.ts`).
 */
export const NOTIFICATIONS_REFRESH_MS = 15_000;

/** Load notifications now, keep checking while the signed-in tabs are shown, and register for push alerts. */
export function useNotificationsPolling(role: InboxRole, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    actions.loadNotifications();
    const timer = setInterval(actions.loadNotifications, NOTIFICATIONS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [enabled]);
  useEffect(() => (enabled ? startPush(role) : undefined), [enabled, role]);
}
