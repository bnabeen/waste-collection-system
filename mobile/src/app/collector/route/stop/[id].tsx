import { router, useLocalSearchParams } from 'expo-router';

import { AppHeader, AppText, Button, Card, EmptyState, RouteMap, Screen, StatusChip } from '@/components/ui';
import { historyStatus, stopTitle } from '@/lib/stops';
import { COLLECTOR } from '@/mocks/data';
import { useAppStore } from '@/store/appStore';

/** Figma "Collector / Stop details" (1:572). */
export default function StopDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stops = useAppStore((s) => s.stops);
  const stop = stops.find((s) => s.id === id);

  if (!stop) {
    return (
      <Screen>
        <AppHeader title="Stop details" />
        <EmptyState title="Stop not found" message="It is not on today's route." actionLabel="Back to route" onAction={() => router.dismissTo('/collector/route')} />
      </Screen>
    );
  }

  const pending = stop.status === 'pending';

  return (
    <Screen>
      <AppHeader title="Stop details" subtitle={stopTitle(stop)} />
      <StatusChip
        label={pending ? 'Awaiting collection' : historyStatus(stop)}
        tone={pending ? 'warning' : stop.status === 'exception' ? 'danger' : 'success'}
      />
      <RouteMap accessibilityLabel={`Map showing ${stopTitle(stop)} in orange.`} />
      <Card>
        <AppText variant="detailTitle">
          {stop.ward} · {stop.name}
        </AppText>
        <AppText variant="meta">
          {stop.wasteType} · Assigned route {COLLECTOR.route}
        </AppText>
        <AppText variant="meta">{pending ? 'Confirm only after collecting waste.' : `Recorded ${stop.timeLabel?.toLowerCase()}.`}</AppText>
      </Card>
      {pending ? (
        <>
          <Button label="Mark collected" onPress={() => router.push({ pathname: '/collector/route/confirm/[id]', params: { id: stop.id } })} />
          <Button
            label="Report problem"
            variant="secondary"
            onPress={() => router.push({ pathname: '/collector/route/problem/[id]', params: { id: stop.id } })}
          />
        </>
      ) : (
        <Button label="Back to route" variant="secondary" onPress={() => router.dismissTo('/collector/route')} />
      )}
    </Screen>
  );
}
