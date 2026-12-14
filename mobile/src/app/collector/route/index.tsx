import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Button, Card, EmptyState, ListItemCard, LiveMap, Notice, Screen, StatusChip } from '@/components/ui';
import { useRouteSharing } from '@/hooks/routeSharing';
import { stopMarker, vehicleMarker } from '@/lib/routeMap';
import { pendingStops } from '@/lib/stops';
import { COLLECTOR } from '@/mocks/data';
import { useAppStore } from '@/store/appStore';
import { sizes, spacing } from '@/theme/theme';

const openStop = (id: string) => router.push({ pathname: '/collector/route/stop/[id]', params: { id } });

/** Figma "Collector / Route" (1:510). */
export default function RouteScreen() {
  const stops = useAppStore((s) => s.stops);
  const pending = pendingStops(stops);
  const next = pending[0];
  // Location is shared while the Route tab is open (supervisor suggestion S-2; V5).
  const { sharing, paused, setPaused } = useRouteSharing();
  const firstPending = stops.findIndex((s) => s.status === 'pending');
  const done = stops.length - pending.length;

  return (
    <Screen>
      <AppHeader title="Route" subtitle="Follow the assigned collection sequence." />
      <Card>
        <View style={styles.row}>
          <StatusChip
            label={paused ? 'Location paused' : sharing.status === 'on' ? 'Sharing location' : sharing.status === 'error' ? 'Location off' : 'Starting GPS…'}
            tone={paused || sharing.status === 'error' ? 'warning' : 'success'}
          />
          {sharing.lastFix ? <AppText variant="meta">GPS ±{Math.round(sharing.lastFix.accuracyM)} m</AppText> : null}
        </View>
        <AppText variant="meta">
          {sharing.sent} sent · {sharing.droppedOnPhone + sharing.droppedOnServer} dropped as inaccurate
          {sharing.waiting ? ` · ${sharing.waiting} waiting to send` : ''}
        </AppText>
        <Button label={paused ? 'Resume sharing' : 'Pause sharing'} variant="secondary" onPress={() => setPaused(!paused)} />
      </Card>
      {sharing.error ? <Notice tone="danger" message={sharing.error} /> : null}
      <LiveMap
        height={sizes.routeMapHeight}
        accessibilityLabel={`Route map: ${done} of ${stops.length} stops done${next ? `, next stop ${next.id} ${next.name}` : ''}${sharing.position ? '. Your vehicle is shown in orange.' : '.'}`}
        path={{ points: stops, doneCount: firstPending < 0 ? stops.length : firstPending }}
        markers={[...stops.map((s) => stopMarker(s, next?.id, () => openStop(s.id))), ...vehicleMarker(sharing)]}
      />
      <AppText variant="caption">Tap a stop to open it. The line joins stops in order; road directions come with route planning.</AppText>
      <View style={styles.row}>
        <StatusChip label={`Route ${COLLECTOR.route}`} />
        <StatusChip label={`${pending.length} stops remaining`} tone="warning" />
      </View>
      {pending.length ? (
        pending.map((s, i) => (
          <ListItemCard
            key={s.id}
            title={`${s.id} · ${s.name}`}
            detail={i === 0 ? `Next stop · ${s.ward}` : s.ward}
            status={i === 0 ? 'Navigate' : 'Pending'}
            onPress={() => openStop(s.id)}
          />
        ))
      ) : (
        <EmptyState title="Route complete" message="All stops have been collected or reported." />
      )}
      {next ? <Button label="View next stop" onPress={() => openStop(next.id)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: spacing.sm } });
