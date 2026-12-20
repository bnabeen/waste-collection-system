import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import type { DriverRoute, RouteStop } from '@/api/routes';
import { routesApi } from '@/api/routes';
import { AppText, Button, Card, Notice } from '@/components/ui';
import { useRouteAction } from '@/hooks/useMyRoute';
import { distanceM } from '@/lib/mapTiles';
import { stopContents, timeLabel } from '@/lib/stops';
import { distanceLabel } from '@/lib/tracking';
import { colors, radii, sizes, spacing } from '@/theme/theme';

type Props = {
  route: DriverRoute;
  stop: RouteStop;
  /** The driver's latest good GPS position, for "400 m away". */
  position?: { latitude: number; longitude: number };
};

/**
 * The one thing a driver needs at a glance: where to go next and what to do there. Its buttons follow
 * the stop: before the route starts, Start route; on the way, Navigate and I'm here; at the stop,
 * Collected and Can't collect (the same screens as the stop details).
 */
export function NextStopCard({ route, stop, position }: Props) {
  const action = useRouteAction();
  const unload = stop.kind === 'UNLOAD';
  const away = position ? distanceM(position, stop.location) : null;
  const facts = [
    unload ? 'Empty the truck, then carry on' : stopContents(stop),
    away != null ? `${distanceLabel(away)} away` : null,
    stop.plannedArrival ? `planned ${timeLabel(stop.plannedArrival)}` : null,
  ].filter(Boolean);
  const navigate = () =>
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${stop.location.latitude},${stop.location.longitude}&travelmode=driving`);
  const open = (pathname: '/collector/route/confirm/[id]' | '/collector/route/problem/[id]') => router.push({ pathname, params: { id: stop.id } });

  return (
    <Card style={styles.card}>
      <AppText variant="status" color={colors.primary}>
        {stop.status === 'ARRIVED' ? `You are at stop ${stop.sequence}` : `Next stop · ${stop.sequence}`}
      </AppText>
      <AppText variant="detailTitle">{unload ? 'Unload at the depot' : stop.label}</AppText>
      <AppText variant="meta">{facts.join(' · ')}</AppText>
      {action.error ? <Notice tone="danger" message={action.error} /> : null}
      {route.status === 'PUBLISHED' ? (
        <Pair
          first={<Button label="Navigate" variant="secondary" onPress={navigate} />}
          second={<Button label="Start route" loading={action.busy} onPress={() => action.run(() => routesApi.start(route.id))} />}
        />
      ) : stop.status === 'ARRIVED' ? (
        <Pair
          first={<Button label="Can’t collect" variant="secondary" onPress={() => open('/collector/route/problem/[id]')} />}
          second={<Button label={unload ? 'Unloaded' : 'Collected'} onPress={() => open('/collector/route/confirm/[id]')} />}
        />
      ) : (
        <Pair
          first={<Button label="Navigate" variant="secondary" onPress={navigate} />}
          second={<Button label="I’m here" loading={action.busy} onPress={() => action.run(() => routesApi.arrive(route.id, stop.id))} />}
        />
      )}
    </Card>
  );
}

function Pair({ first, second }: { first: ReactNode; second: ReactNode }) {
  return (
    <View style={styles.pair}>
      <View style={styles.half}>{first}</View>
      <View style={styles.half}>{second}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: sizes.nextStopBorder, borderColor: colors.primary, borderRadius: radii.card },
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
});
