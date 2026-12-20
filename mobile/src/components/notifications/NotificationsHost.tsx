import { useCallback } from 'react';

import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { isUrgent, openNotification, type InboxRole } from '@/lib/notifications';
import { actions, useAppStore } from '@/store/appStore';

/** The banner for a notification that just arrived, placed over the signed-in tabs. */
export function NotificationsHost({ role }: { role: InboxRole }) {
  const banner = useAppStore((s) => s.banner);
  const close = useCallback(() => actions.dismissBanner(), []);
  return (
    <NotificationBanner
      notification={banner}
      urgent={!!banner && isUrgent(banner)}
      onClose={close}
      onOpen={() => banner && openNotification(banner, role)}
    />
  );
}
