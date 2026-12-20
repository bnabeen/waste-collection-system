import { useEffect } from 'react';

import { actions } from '@/store/appStore';

/**
 * How often the app checks for new notifications while it is open. Short, so a "collection vehicle is
 * nearby" alert reaches the resident while there is still time to bring the waste out. Phone push
 * alerts when the app is closed are task T18 (FCM).
 */
export const NOTIFICATIONS_REFRESH_MS = 15_000;

/** Load notifications now and keep checking while the signed-in tabs are shown. */
export function useNotificationsPolling(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    actions.loadNotifications();
    const timer = setInterval(actions.loadNotifications, NOTIFICATIONS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [enabled]);
}
