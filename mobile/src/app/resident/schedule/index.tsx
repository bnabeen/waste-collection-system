import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, ListItemCard, Notice, Screen, WeekCalendar } from '@/components/ui';
import { CALENDAR, UPCOMING } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Resident / Schedule" (1:168). */
export default function Schedule() {
  const [selected, setSelected] = useState(1);
  const reminderOn = useAppStore((s) => s.reminderOn);
  const next = UPCOMING[0];

  return (
    <Screen>
      <AppHeader title="Schedule" subtitle="Plan ahead for your next pickup." />
      <Button label="Where is the collection vehicle?" variant="secondary" onPress={() => router.push('/resident/schedule/vehicle')} />
      <WeekCalendar
        monthLabel={CALENDAR.monthLabel}
        weekdays={CALENDAR.weekdays}
        days={CALENDAR.days}
        markedDays={CALENDAR.collectionDays}
        selected={selected}
        onSelect={setSelected}
      />
      <AppText variant="section" accessibilityRole="header">
        Upcoming collections
      </AppText>
      {UPCOMING.map((c) => (
        <ListItemCard key={c.id} title={`${c.dateLabel} · ${c.window}`} detail={`${c.wasteType} · ${c.ward}`} status="Scheduled" />
      ))}
      {reminderOn ? <Notice message={`Reminder set for ${next.dateLabel} · 7:30 AM, before your ${next.window} pickup.`} /> : null}
      <Button
        label={reminderOn ? 'Turn off pickup reminder' : 'Set pickup reminder'}
        variant={reminderOn ? 'secondary' : 'primary'}
        onPress={actions.toggleReminder}
      />
    </Screen>
  );
}
