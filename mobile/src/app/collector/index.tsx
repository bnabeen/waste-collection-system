import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Button, EmptyState, HeroCard, ListItemCard, Screen, StatusChip } from '@/components/ui';
import { doneCount, pendingStops, stopTitle } from '@/lib/stops';
import { COLLECTOR } from '@/mocks/data';
import { useAppStore } from '@/store/appStore';
import { spacing } from '@/theme/theme';

/** Figma "Collector / Today" (1:461). */
export default function CollectorToday() {
  const stops = useAppStore((s) => s.stops);
  const pending = pendingStops(stops);
  const done = doneCount(stops);

  return (
    <Screen>
      <AppHeader title="Today" subtitle="Your assigned collection work." />
      <HeroCard
        eyebrow={COLLECTOR.shiftLabel}
        title={`${done} of ${stops.length} stops`}
        body={pending.length ? `${pending.length} remaining · Route ${COLLECTOR.route}` : `All stops done · Route ${COLLECTOR.route}`}
      />
      <View style={styles.row}>
        <StatusChip label={pending.length ? 'Active route' : 'Route complete'} />
        <StatusChip label="Synced" tone="info" />
      </View>
      <AppText variant="section" accessibilityRole="header">
        Next assigned stops
      </AppText>
      {pending.length ? (
        pending.slice(0, 2).map((s, i) => (
          <ListItemCard
            key={s.id}
            title={stopTitle(s)}
            detail={`${s.ward} · ${s.wasteType}`}
            status={i === 0 ? 'Due next' : 'Pending'}
            onPress={() => router.navigate({ pathname: '/collector/route/stop/[id]', params: { id: s.id } })}
          />
        ))
      ) : (
        <EmptyState title="Shift complete" message="Every stop on this route has been recorded." />
      )}
      <Button label="Open route" onPress={() => router.navigate('/collector/route')} />
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: spacing.sm } });
