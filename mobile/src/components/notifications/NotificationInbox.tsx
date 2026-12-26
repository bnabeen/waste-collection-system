import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { AppHeader, AppText, Button, EmptyState, ErrorState, ListItemCard, ListItemSkeleton, Notice, Screen } from '@/components/ui';
import { NOTIFICATIONS_REFRESH_MS } from '@/hooks/useNotifications';
import { SHOW_PICKUP_SCHEDULE } from '@/lib/features';
import { notificationTime, openNotification, type InboxRole } from '@/lib/notifications';
import { actions, useAppStore } from '@/store/appStore';

const COPY: Record<InboxRole, { subtitle: string; empty: string }> = {
  resident: {
    subtitle: SHOW_PICKUP_SCHEDULE ? 'Updates about your reports and pickup days, and when the collection vehicle is near.' : 'Updates about your reports, and when the collection vehicle is near.',
    empty: 'When the municipality checks your report, or the collection vehicle comes near you, you will see it here.',
  },
  collector: {
    subtitle: 'Routes sent to you, changes to your route, and reports assigned to you.',
    empty: 'When the municipality sends you a route or changes it, you will see it here.',
  },
};

/** The notification list for either role (GET /notifications): newest first, open one to see what it is about. */
export function NotificationInbox({ role }: { role: InboxRole }) {
  const notifications = useAppStore((s) => s.notifications);
  const unread = useAppStore((s) => s.unreadCount);
  const error = useAppStore((s) => s.notificationsError);
  useFocusEffect(
    useCallback(() => {
      actions.loadNotifications();
    }, []),
  );

  return (
    <Screen>
      <AppHeader title="Notifications" subtitle={COPY[role].subtitle} />
      {notifications === null && !error ? <ListItemSkeleton /> : null}
      {notifications === null && error ? <ErrorState title="Notifications unavailable" message={error} onRetry={actions.loadNotifications} /> : null}
      {notifications && error ? <Notice tone="warning" message={`Showing saved notifications. ${error}`} /> : null}
      {notifications?.length ? (
        <>
          {notifications.map((n) => (
            <ListItemCard
              key={n.id}
              title={n.title}
              detail={`${n.body}\n${notificationTime(n.createdAt)}`}
              status={n.readAt ? 'Read' : 'New'}
              onPress={() => openNotification(n, role)}
            />
          ))}
          {unread ? <Button label="Mark all as read" variant="secondary" onPress={actions.markAllNotificationsRead} /> : null}
        </>
      ) : null}
      {notifications && !notifications.length ? <EmptyState title="You're all caught up" message={COPY[role].empty} /> : null}
      <AppText variant="caption">Checked every {NOTIFICATIONS_REFRESH_MS / 1000} seconds while the app is open.</AppText>
    </Screen>
  );
}
