import { router } from 'expo-router';
import { useState } from 'react';

import {
  AppHeader,
  AppText,
  Button,
  EmptyState,
  ErrorState,
  ListItemCard,
  ListItemSkeleton,
  Notice,
  Screen,
  WeekCalendar,
} from '@/components/ui';
import { useMySchedule } from '@/hooks/useMySchedule';
import { SHOW_PICKUP_SCHEDULE } from '@/lib/features';
import { pickupDay, weekStrip } from '@/lib/schedule';
import { colors } from '@/theme/theme';

import TrackVehicle from './vehicle';

/** While pickup schedules are hidden, this tab is the live truck map. */
export default SHOW_PICKUP_SCHEDULE ? Schedule : TrackVehicle;

/** Figma "Resident / Schedule" (1:168), on the resident's real pickup days (GET /me/schedule). */
function Schedule() {
  const { data, error, retry } = useMySchedule();
  const week = weekStrip(data);
  const [selected, setSelected] = useState<number>();
  const day = selected ?? week.days[0];
  const selectedDate = week.dates[week.days.indexOf(day)];
  const onDay = data?.upcoming.filter((o) => o.date === selectedDate) ?? [];

  const truckButton = <Button label="Where is the truck now?" variant="secondary" onPress={() => router.push('/resident/schedule/vehicle')} />;

  if (!data) {
    return (
      <Screen>
        <AppHeader title="Pickup days" subtitle="When the waste truck comes to your area." />
        {error ? <ErrorState message={error} onRetry={retry} /> : <ListItemSkeleton />}
      </Screen>
    );
  }

  const zoneLine = data.zone ? `Zone ${data.zone.code} · ${data.zone.name}` : undefined;
  return (
    <Screen>
      <AppHeader
        title="Pickup days"
        subtitle={zoneLine ? `${zoneLine}. Days with a dot have a pickup.` : 'When the waste truck comes to your area.'}
      />
      {!data.zone ? (
        <EmptyState
          title="Your home is not in a service zone"
          message="Pickup days show here once your home is inside a zone the municipality collects from."
        />
      ) : !data.schedules.length ? (
        <EmptyState title="No pickup days yet" message="The municipality has not set pickup days for your area. You will get a notification when it does." />
      ) : (
        <>
          <WeekCalendar
            monthLabel={week.monthLabel}
            weekdays={week.weekdays}
            days={week.days}
            markedDays={week.markedDays}
            selected={day}
            onSelect={setSelected}
          />
          <AppText variant="section" accessibilityRole="header">
            {selectedDate ? pickupDay(selectedDate) : 'Selected day'}
          </AppText>
          {onDay.length ? (
            onDay.map((o) => (
              <ListItemCard
                key={o.scheduleId}
                title={o.windowLabel}
                detail={o.cancelled ? `${o.wasteLabel} · ${o.cancelReason}` : [o.wasteLabel, o.note].filter(Boolean).join(' · ')}
                status={o.cancelled ? 'Cancelled' : 'Scheduled'}
                statusColor={o.cancelled ? colors.dangerText : colors.primary}
              />
            ))
          ) : (
            <AppText variant="meta">No pickup on this day.</AppText>
          )}
          <AppText variant="section" accessibilityRole="header">
            Coming pickups
          </AppText>
          {data.upcoming.map((o) => (
            <ListItemCard
              key={o.scheduleId + o.date}
              title={`${pickupDay(o.date)} · ${o.windowLabel}`}
              detail={o.cancelled ? `${o.wasteLabel} · Cancelled: ${o.cancelReason}` : o.wasteLabel}
              status={o.cancelled ? 'Cancelled' : 'Scheduled'}
              statusColor={o.cancelled ? colors.dangerText : colors.primary}
            />
          ))}
          <AppText variant="section" accessibilityRole="header">
            Regular days
          </AppText>
          {data.schedules.map((s) => (
            <ListItemCard key={s.id} title={s.summary} detail={[s.wasteLabel, s.note].filter(Boolean).join(' · ')} />
          ))}
          <Notice tone="info" message="You get a notification when pickup days change or a day is cancelled." />
        </>
      )}
      {truckButton}
    </Screen>
  );
}
