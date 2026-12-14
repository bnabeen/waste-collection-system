import { router, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

import { AppHeader, AppText, Button, Card, EmptyState, LiveMap, Screen, StatusChip } from '@/components/ui';
import { useRouteSharing } from '@/hooks/routeSharing';
import { distanceM } from '@/lib/mapTiles';
import { stopMarker, vehicleMarker } from '@/lib/routeMap';
import { historyStatus, pendingStops, stopTitle } from '@/lib/stops';
import { distanceLabel } from '@/lib/tracking';
import { COLLECTOR } from '@/mocks/data';
import { useAppStore } from '@/store/appStore';

/** Figma "Collector / Stop details" (1:572). */
export default function StopDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stops = useAppStore((s) => s.stops);
  const stop = stops.find((s) => s.id === id);
  const { sharing } = useRouteSharing();

  if (!stop) {
    return (
      <Screen>
        <AppHeader title="Stop details" />
        <EmptyState title="Stop not found" message="It is not on today's route." actionLabel="Back to route" onAction={() => router.dismissTo('/collector/route')} />
      </Screen>
    );
  }

  const pending = stop.status === 'pending';
  const me = sharing.position;
  const away = me ? distanceM(me, stop) : null;
  const directions = () => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${stop.latitude},${stop.longitude}&travelmode=driving`);

  return (
    <Screen>
      <AppHeader title="Stop details" subtitle={stopTitle(stop)} />
      <StatusChip
        label={pending ? 'Awaiting collection' : historyStatus(stop)}
        tone={pending ? 'warning' : stop.status === 'exception' ? 'danger' : 'success'}
      />
      <LiveMap
        accessibilityLabel={`Map showing ${stopTitle(stop)}${away != null ? `, ${distanceLabel(away)} from your vehicle` : ''}.`}
        path={{ points: stops, doneCount: 0 }}
        fit={me ? [stop, me] : [stop]}
        markers={[stopMarker(stop, pending ? stop.id : pendingStops(stops)[0]?.id), ...vehicleMarker(sharing)]}
      />
      {away != null ? <AppText variant="meta">{distanceLabel(away)} from your vehicle (straight line)</AppText> : null}
      {pending ? <Button label="Directions in Maps" variant="secondary" onPress={directions} /> : null}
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
