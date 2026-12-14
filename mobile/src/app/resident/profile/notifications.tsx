import { router } from 'expo-router';

import { AppHeader, Button, EmptyState, ListItemCard, Screen } from '@/components/ui';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Resident / Notifications" (1:374). */
export default function Notifications() {
  const notifications = useAppStore((s) => s.notifications);
  const enabled = useAppStore((s) => s.notificationsEnabled);

  return (
    <Screen>
      <AppHeader title="Notifications" subtitle="Stay updated about your service." />
      {notifications.length ? (
        notifications.map((n) => (
          <ListItemCard
            key={n.id}
            title={n.title}
            detail={n.body}
            status={n.read ? 'Read' : 'New'}
            onPress={() => {
              actions.markNotificationRead(n.id);
              if (n.reportId) router.navigate({ pathname: '/resident/report/[id]', params: { id: n.reportId } });
            }}
          />
        ))
      ) : (
        <EmptyState title="You're all caught up" message="Pickup reminders and report updates will appear here." />
      )}
      <Button
        label={enabled ? 'Turn off notifications' : 'Turn on notifications'}
        variant="secondary"
        onPress={actions.toggleNotifications}
      />
    </Screen>
  );
}
