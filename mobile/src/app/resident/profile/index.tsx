import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, Card, ListItemCard, Notice, Screen } from '@/components/ui';
import { RESIDENT } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/**
 * Figma "Resident / Profile" (1:415). The ward and zone come from the home location given at sign-up,
 * so they are shown, not edited here: picking a ward from a list would not move the resident's home.
 */
export default function ResidentProfile() {
  const user = useAppStore((s) => s.user);
  const unread = useAppStore((s) => s.unreadCount);
  const ward = user?.serviceArea?.name ?? RESIDENT.ward;
  const [notice, setNotice] = useState<string>();

  return (
    <Screen>
      <AppHeader title="Profile" subtitle="Your account and settings." />
      <Card>
        <AppText variant="cardHeading">{user?.displayName ?? RESIDENT.name}</AppText>
        <AppText variant="meta">{user?.phone ?? user?.email ?? 'Resident account'}</AppText>
      </Card>
      <ListItemCard
        title="Your ward"
        detail={`${ward} · set from your home location when you signed up`}
        status="How to change it"
        onPress={() => setNotice('Moved house? Contact your ward office and they will update your home location.')}
      />
      <ListItemCard
        title="Notifications"
        detail="Updates about your reports"
        status={unread ? `${unread} new` : 'Open'}
        onPress={() => router.push('/resident/profile/notifications')}
      />
      <ListItemCard
        title="Language"
        detail="English · नेपाली coming soon"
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
