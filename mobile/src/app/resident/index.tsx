import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Button, EmptyState, HeroCard, Icon, ListItemCard, Screen, TextLink } from '@/components/ui';
import { useMySchedule } from '@/hooks/useMySchedule';
import { useMyVehicles } from '@/hooks/useMyVehicles';
import { SHOW_PICKUP_SCHEDULE, TRUCK_SCREEN } from '@/lib/features';
import { categoryLabel, reportStatusLabel } from '@/lib/status';
import { nextPickupHero } from '@/lib/schedule';
import { vehicleSummary } from '@/lib/tracking';
import { RESIDENT } from '@/mocks/data';
import { actions, kathmanduDate, useAppStore } from '@/store/appStore';
import { colors, sizes, spacing, states } from '@/theme/theme';

/** Figma "Resident / Home" (1:122). */
export default function ResidentHome() {
  const reports = useAppStore((s) => s.reports);
  const ward = useAppStore((s) => s.user?.serviceArea?.name) ?? RESIDENT.ward;
  const latest = reports?.[0];
  const vehicle = useMyVehicles().data?.vehicles[0];
  const schedule = useMySchedule();
  useFocusEffect(
    useCallback(() => {
      actions.loadReports();
    }, []),
  );

  const firstName = useAppStore((s) => s.user?.displayName)?.split(' ')[0];

  // One job per block, most-used first: when is my pickup, where is the truck, report a problem, what happened to my reports.
  return (
    <Screen>
      <AppHeader title={firstName ? `Namaste, ${firstName}` : 'Home'} subtitle={`Your ward: ${ward}`} />
      {SHOW_PICKUP_SCHEDULE ? (
        <HeroCard
          {...nextPickupHero(schedule.data, schedule.error)}
          footer={
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="See all pickup days"
              hitSlop={spacing.sm}
              style={({ pressed }) => [styles.heroLink, pressed && styles.pressed]}
              onPress={() => router.navigate('/resident/schedule')}>
              <AppText variant="link" color={colors.onPrimaryDarkMuted}>
                See all pickup days
              </AppText>
              <Icon name="chevronRight" size={sizes.icon - 8} color={colors.onPrimaryDarkMuted} />
            </Pressable>
          }
        />
      ) : null}
      <ListItemCard
        title="Where is the truck?"
        detail={vehicle ? vehicleSummary(vehicle) : 'No truck is on the road in your area right now'}
        status={vehicle ? 'See it on the map' : 'Open map'}
        onPress={() => router.navigate(TRUCK_SCREEN)}
      />
      <Button label="Report a waste problem" onPress={() => router.navigate('/resident/report')} />
      <View style={styles.sectionHeader}>
        <AppText variant="section" accessibilityRole="header">
          Your reports
        </AppText>
        {latest ? <TextLink label="See all" accessibilityLabel="See all your reports" onPress={() => router.navigate('/resident/report/mine')} /> : null}
      </View>
      {latest ? (
        <ListItemCard
          title={categoryLabel[latest.category]}
          detail={`#${latest.reference} · Sent ${kathmanduDate(new Date(latest.createdAt))}`}
          status={reportStatusLabel[latest.status]}
          onPress={() => router.navigate({ pathname: '/resident/report/[id]', params: { id: latest.id } })}
        />
      ) : (
        <EmptyState title="No reports yet" message="Seen waste that needs clearing? Report it and follow what happens here." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  pressed: { opacity: states.pressedOpacity },
});
