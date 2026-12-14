import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Button, EmptyState, HeroCard, ListItemCard, Screen, StatusChip, TextLink } from '@/components/ui';
import { useMyVehicles } from '@/hooks/useMyVehicles';
import { categoryLabel, reportStatusLabel } from '@/lib/status';
import { vehicleSummary } from '@/lib/tracking';
import { NEXT_COLLECTION, RESIDENT } from '@/mocks/data';
import { actions, kathmanduDate, useAppStore } from '@/store/appStore';
import { spacing } from '@/theme/theme';

/** Figma "Resident / Home" (1:122). */
export default function ResidentHome() {
  const reports = useAppStore((s) => s.reports);
  const ward = useAppStore((s) => s.user?.serviceArea?.name) ?? RESIDENT.ward;
  const latest = reports?.[0];
  const vehicle = useMyVehicles().data?.vehicles[0];
  useFocusEffect(
    useCallback(() => {
      actions.loadReports();
    }, []),
  );

  return (
    <Screen>
      <AppHeader title="Home" subtitle="Your neighborhood, kept clean." />
      <HeroCard {...NEXT_COLLECTION} />
      <View style={styles.row}>
        <StatusChip label="On schedule" />
        <AppText variant="caption">Service area: {ward}</AppText>
      </View>
      <ListItemCard
        title="Collection vehicle"
        detail={vehicle ? vehicleSummary(vehicle) : 'Not on the road in your area right now'}
        status={vehicle ? 'Track live' : undefined}
        onPress={() => router.navigate('/resident/schedule/vehicle')}
      />
      <Button label="View pickup schedule" onPress={() => router.navigate('/resident/schedule')} />
      <Button label="Report a waste issue" variant="secondary" onPress={() => router.navigate('/resident/report')} />
      <View style={styles.sectionHeader}>
        <AppText variant="section" accessibilityRole="header">
          Recent activity
        </AppText>
        <TextLink label="See all" accessibilityLabel="See all reports" onPress={() => router.navigate('/resident/report/mine')} />
      </View>
      {latest ? (
        <ListItemCard
          title={categoryLabel[latest.category]}
          detail={`#${latest.reference} · Submitted ${kathmanduDate(new Date(latest.createdAt))}`}
          status={reportStatusLabel[latest.status]}
          onPress={() => router.navigate({ pathname: '/resident/report/[id]', params: { id: latest.id } })}
        />
      ) : (
        <EmptyState title="No activity yet" message="Reports you submit will appear here." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
