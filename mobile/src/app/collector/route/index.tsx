import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppHeader, Button, EmptyState, ListItemCard, RouteMap, Screen, StatusChip } from '@/components/ui';
import { pendingStops } from '@/lib/stops';
import { COLLECTOR } from '@/mocks/data';
import { useAppStore } from '@/store/appStore';
import { spacing } from '@/theme/theme';

const openStop = (id: string) => router.push({ pathname: '/collector/route/stop/[id]', params: { id } });

/** Figma "Collector / Route" (1:510). */
export default function RouteScreen() {
  const stops = useAppStore((s) => s.stops);
  const pending = pendingStops(stops);
  const next = pending[0];

  return (
    <Screen>
      <AppHeader title="Route" subtitle="Follow the assigned collection sequence." />
      <RouteMap />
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
