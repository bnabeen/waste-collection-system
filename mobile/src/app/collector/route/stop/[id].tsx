import { router, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

import { routesApi } from '@/api/routes';
import { AppHeader, AppText, Button, Card, EmptyState, ListItemSkeleton, LiveMap, Notice, Screen, StatusChip } from '@/components/ui';
import { useRouteSharing } from '@/hooks/routeSharing';
import { useMyRoute, useRouteAction } from '@/hooks/useMyRoute';
import { distanceM } from '@/lib/mapTiles';
import { routePath, stopMarker, vehicleMarker } from '@/lib/routeMap';
import { isLiveRoute, isOpenStop, itemLines, openStops, stopContents, stopStatusLabel, stopTitle, stopTone, timeLabel } from '@/lib/stops';
import { distanceLabel } from '@/lib/tracking';

/** Figma "Collector / Stop details" (1:572), for one stop of the driver's route. */
export default function StopDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { route, loading } = useMyRoute();
  const arrive = useRouteAction();
  const { sharing } = useRouteSharing();
  const stop = route?.stops.find((s) => s.id === id);

  if (loading) {
    return (
      <Screen>
        <AppHeader title="Stop details" />
        <ListItemSkeleton />
      </Screen>
    );
  }
  if (!route || !stop) {
    return (
      <Screen>
        <AppHeader title="Stop details" />
        <EmptyState
          title="Stop not found"
          message="It is not on your current route. The route may have been re-planned."
          actionLabel="Back to route"
          onAction={() => router.dismissTo('/collector/route')}
        />
      </Screen>
    );
  }

  const open = isOpenStop(stop) && isLiveRoute(route);
  const unload = stop.kind === 'UNLOAD';
  const me = sharing.position;
  const away = me ? distanceM(me, stop.location) : null;
  const { latitude, longitude } = stop.location;
  const directions = () => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`);
  const lines = itemLines(stop);

  return (
    <Screen>
      <AppHeader title="Stop details" subtitle={stopTitle(stop)} />
      <StatusChip label={stopStatusLabel(stop)} tone={stopTone(stop)} />
      <LiveMap
        accessibilityLabel={`Map showing ${stopTitle(stop)}${away != null ? `, ${distanceLabel(away)} from your vehicle` : ''}.`}
        path={routePath(route)}
        fit={me ? [stop.location, me] : [stop.location]}
        markers={[stopMarker(stop, open ? stop.id : openStops(route.stops)[0]?.id), ...vehicleMarker(sharing)]}
      />
      {away != null ? <AppText variant="meta">{distanceLabel(away)} from your vehicle (straight line)</AppText> : null}
      {open ? <Button label="Get directions" variant="secondary" onPress={directions} /> : null}
      <Card>
        <AppText variant="detailTitle">{unload ? 'Unload at depot' : stop.label}</AppText>
        <AppText variant="meta">
          {stopContents(stop)} · Route {route.reference}
        </AppText>
        {lines.map((line) => (
          <AppText key={line} variant="meta">
            • {line}
          </AppText>
        ))}
        {stop.plannedArrival ? <AppText variant="meta">Planned arrival {timeLabel(stop.plannedArrival)}</AppText> : null}
        {stop.arrivedAt ? <AppText variant="meta">Arrived {timeLabel(stop.arrivedAt)}</AppText> : null}
        {stop.completedAt ? (
          <AppText variant="meta">
            {stop.status === 'SKIPPED' ? 'Skipped' : 'Completed'} {timeLabel(stop.completedAt)}
            {stop.collectedKg != null && !unload ? ` · ${Math.round(stop.collectedKg)} kg collected` : ''}
          </AppText>
        ) : null}
        {stop.note && stop.status === 'COMPLETED' ? <AppText variant="meta">Note: {stop.note}</AppText> : null}
        {open ? <AppText variant="meta">{unload ? 'Confirm once the vehicle is empty.' : 'Confirm only after collecting waste.'}</AppText> : null}
      </Card>
      {arrive.error ? <Notice tone="danger" message={arrive.error} /> : null}
      {open ? (
        <>
          {stop.status === 'PENDING' ? (
            <Button label="I've arrived" variant="secondary" loading={arrive.busy} onPress={() => arrive.run(() => routesApi.arrive(route.id, stop.id))} />
          ) : null}
          <Button
            label={unload ? 'Mark unloaded' : 'Mark collected'}
            onPress={() => router.push({ pathname: '/collector/route/confirm/[id]', params: { id: stop.id } })}
          />
          <Button
            label={unload ? 'Cannot unload' : 'Can’t collect here'}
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
