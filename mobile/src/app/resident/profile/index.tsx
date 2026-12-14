import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, Card, ListItemCard, Notice, PickerField, Screen } from '@/components/ui';
import { RESIDENT, WARDS } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Resident / Profile" (1:415). */
export default function ResidentProfile() {
  const user = useAppStore((s) => s.user);
  const notificationsEnabled = useAppStore((s) => s.notificationsEnabled);
  const unread = useAppStore((s) => s.notifications).filter((n) => !n.read).length;
  const [ward, setWard] = useState(user?.serviceArea?.name ?? RESIDENT.ward);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string>();

  return (
    <Screen>
      <AppHeader title="Profile" subtitle="Manage your account and preferences." />
      <Card>
        <AppText variant="cardHeading">{user?.displayName ?? RESIDENT.name}</AppText>
        <AppText variant="meta">
          {ward} · {user?.phone ?? user?.email ?? 'Resident account'}
        </AppText>
      </Card>
      {editing ? (
        <PickerField
          label="Service address"
          placeholder="Select your service area"
          options={WARDS}
          value={ward}
          onChange={(w) => {
            setWard(w);
            setEditing(false);
            setNotice(`Service area changed to ${w}.`);
          }}
        />
      ) : (
        <ListItemCard title="Service address" detail={`${ward} · Sample neighborhood`} status="Edit" onPress={() => setEditing(true)} />
      )}
      <ListItemCard
        title="Language"
        detail="English · नेपाली planned"
        status="Change"
        onPress={() => setNotice('नेपाली (Nepali) is planned for a later release.')}
      />
      <ListItemCard
        title="Notifications"
        detail={unread ? `Pickup and report updates · ${unread} new` : 'Pickup and report updates'}
        status={notificationsEnabled ? 'Enabled' : 'Disabled'}
        onPress={() => router.push('/resident/profile/notifications')}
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
