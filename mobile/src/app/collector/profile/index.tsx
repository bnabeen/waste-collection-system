import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, Card, ListItemCard, Notice, Screen } from '@/components/ui';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Collector / Profile" (1:766). */
export default function CollectorProfile() {
  const [notice, setNotice] = useState<string>();
  const user = useAppStore((s) => s.user);
  const route = useAppStore((s) => s.route);
  const routeError = useAppStore((s) => s.routeError);
  const unread = useAppStore((s) => s.unreadCount);
  const assignment = route ? `Vehicle ${route.vehicle.registrationNumber} · Route ${route.reference}` : 'No route assigned today';

  return (
    <Screen>
      <AppHeader title="Profile" subtitle="Your staff account and sync status." />
      <Card>
        <AppText variant="cardHeading">{user?.displayName ?? 'Collection staff'}</AppText>
        <AppText variant="meta">
          {user?.serviceArea?.name ? `${user.serviceArea.name} · ` : ''}
          {assignment}
        </AppText>
      </Card>
      <ListItemCard
        title="Notifications"
        detail="New routes, route changes and reports assigned to you"
        status={unread ? `${unread} new` : 'Open'}
        onPress={() => router.navigate('/collector/profile/notifications')}
      />
      <ListItemCard
        title="Connectivity"
        detail={routeError ? routeError : 'Stops are saved to the server as you record them'}
        status={routeError ? 'Offline' : 'Online'}
        onPress={() => setNotice(routeError ? 'Records could not reach the server. Check your connection.' : 'All collection records are synced.')}
      />
      <ListItemCard
        title="Help & support"
        detail="Contact dispatcher"
        status="Available"
        onPress={() => setNotice('Dispatcher contact will be provided by the admin portal.')}
      />
      <ListItemCard
        title="Language"
        detail="English · नेपाली planned"
        status="Change"
        onPress={() => setNotice('नेपाली (Nepali) is planned for a later release.')}
      />
      {notice ? <Notice message={notice} tone="info" /> : null}
      <Button
        label="Sign out"
        variant="secondary"
        onPress={async () => {
          await actions.signOut();
          router.replace('/welcome');
        }}
      />
    </Screen>
  );
}
