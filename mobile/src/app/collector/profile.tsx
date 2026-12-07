import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, Card, ListItemCard, Notice, Screen } from '@/components/ui';
import { COLLECTOR } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Collector / Profile" (1:766). */
export default function CollectorProfile() {
  const [notice, setNotice] = useState<string>();
  const user = useAppStore((s) => s.user);

  return (
    <Screen>
      <AppHeader title="Profile" subtitle="Your staff account and sync status." />
      <Card>
        <AppText variant="cardHeading">{user?.displayName ?? COLLECTOR.name}</AppText>
        <AppText variant="meta">
          {user?.serviceArea?.name ? `${user.serviceArea.name} · ` : ''}Vehicle {COLLECTOR.vehicle} · Route {COLLECTOR.route}
        </AppText>
      </Card>
      <ListItemCard
        title="Connectivity"
        detail="Last synced just now"
        status="Online"
        onPress={() => setNotice('All collection records are synced.')}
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
