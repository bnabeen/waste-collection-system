import { StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Card, EmptyState, ErrorState, ListItemSkeleton, LiveMap, Notice, Screen, StatusChip } from '@/components/ui';
import { useMyVehicles } from '@/hooks/useMyVehicles';
import { agoLabel, secondsAgo, vehicleSummary } from '@/lib/tracking';
import { spacing } from '@/theme/theme';

/**
 * Live collection vehicle (like a ride-hailing app's driver view): the nearest vehicle that serves
 * the resident's ward and is sharing its location, on a street map with the resident's home.
 * Residents see only the latest position, never the vehicle's track.
 */
export default function TrackVehicle() {
  const { data, error } = useMyVehicles();
  const vehicle = data?.vehicles[0];

  return (
    <Screen>
      <AppHeader title="Collection vehicle" subtitle="See where the collection vehicle is right now." />
      {error && !data ? <ErrorState title="Vehicle location unavailable" message={error} /> : null}
      {!data && !error ? <ListItemSkeleton /> : null}
      {data && !vehicle ? (
        <EmptyState title="No vehicle on the road" message="When the collector for your area starts the route, the vehicle appears here." />
      ) : null}
      {vehicle ? (
        <>
          {vehicle.near ? <Notice tone="warning" message="The collection vehicle is near your home. Bring your waste out now." /> : null}
          <LiveMap
            accessibilityLabel={`Map: ${vehicle.label}, ${vehicleSummary(vehicle)}`}
            markers={[
              ...(data?.home ? [{ ...data.home, kind: 'home' as const, label: 'Your home' }] : []),
              { ...vehicle.position, kind: 'vehicle' as const, label: vehicle.label, accuracyM: vehicle.position.accuracyM },
            ]}
          />
          <View style={styles.legend}>
            <StatusChip label="● Vehicle" tone="warning" />
            {data?.home ? <StatusChip label="● Your home" /> : null}
          </View>
          <Card>
            <AppText variant="detailTitle">{vehicle.label}</AppText>
            <AppText variant="body">{vehicleSummary(vehicle)}</AppText>
            <AppText variant="meta">
              Updated {agoLabel(secondsAgo(vehicle.position.recordedAt))} · GPS ±{Math.round(vehicle.position.accuracyM)} m
            </AppText>
          </Card>
          <AppText variant="caption" style={styles.note}>
            Arrival time is a rough estimate from the distance. The vehicle may stop at other houses first.
          </AppText>
          {data && data.vehicles.length > 1 ? <AppText variant="caption">{data.vehicles.length - 1} more vehicle(s) are working in your area.</AppText> : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', gap: spacing.sm },
  note: { marginTop: -spacing.xs },
});
