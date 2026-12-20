import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppHeader, AppText, Button, EmptyState, ErrorState, HeroCard, ListItemCard, ListItemSkeleton, Screen, StatusChip } from '@/components/ui';
import type { DriverRoute } from '@/api/routes';
import { useAssignedReports } from '@/hooks/useAssignedReports';
import { useMyRoute } from '@/hooks/useMyRoute';
import { categoryLabel, wasteAmountLabel } from '@/lib/status';
import { isLiveRoute, openStops, routeStatusLabel, shiftLabel, stopContents, stopTitle, timeLabel } from '@/lib/stops';
import { actions } from '@/store/appStore';
import { colors, spacing } from '@/theme/theme';

/** Figma "Collector / Today" (1:461), on the driver's route from GET /routes/mine. */
export default function CollectorToday() {
  const { route, error, loading } = useMyRoute();

  if (loading) {
    return (
      <Screen>
        <AppHeader title="Today" subtitle="Your collection work for today." />
        <ListItemSkeleton />
        <ListItemSkeleton />
      </Screen>
    );
  }
  if (!route) {
    return (
      <Screen>
        <AppHeader title="Today" subtitle="Your collection work for today." />
        {error ? (
          <ErrorState title="Route unavailable" message={error} onRetry={actions.loadRoute} />
        ) : (
          <EmptyState title="No route assigned" message="When the office sends you today’s route, its stops appear here." />
        )}
        <AssignedNotOnRoute route={undefined} />
      </Screen>
    );
  }

  const pending = openStops(route.stops);
  const live = isLiveRoute(route);
  const done = route.stops.length - pending.length;

  return (
    <Screen>
      <AppHeader title="Today" subtitle="Your collection work for today." />
      <HeroCard
        eyebrow={shiftLabel(route)}
        title={`${done} of ${route.stops.length} stops`}
        body={`${pending.length ? `${pending.length} remaining` : 'All stops done'} · Route ${route.reference} · ${route.vehicle.registrationNumber}`}
        progress={route.stops.length ? done / route.stops.length : 0}
      />
      <View style={styles.row}>
        <StatusChip label={routeStatusLabel[route.status]} tone={route.status === 'PUBLISHED' ? 'warning' : 'success'} />
        {error ? <StatusChip label="Offline" tone="danger" /> : null}
      </View>
      {live ? <Button label={route.status === 'PUBLISHED' ? 'Start today’s route' : 'Continue route'} onPress={() => router.navigate('/collector/route')} /> : null}
      {live ? <AppText variant="meta">The office sees your truck on the map only while the Route tab is open.</AppText> : null}
      <AppText variant="section" accessibilityRole="header">
        Next stops
      </AppText>
      {pending.length ? (
        pending.slice(0, 2).map((s, i) => (
          <ListItemCard
            key={s.id}
            title={stopTitle(s)}
            detail={`${stopContents(s)}${s.plannedArrival ? ` · planned ${timeLabel(s.plannedArrival)}` : ''}`}
            status={i === 0 ? 'Next' : 'After that'}
            onPress={() => router.navigate({ pathname: '/collector/route/stop/[id]', params: { id: s.id } })}
          />
        ))
      ) : (
        <EmptyState title="Shift complete" message="Every stop on this route has been recorded." />
      )}
      <AssignedNotOnRoute route={route} />
    </Screen>
  );
}

/**
 * Reports the office assigned to this collector that are not on their live route yet (for example,
 * assigned while they had no route out). They become stops when the office sends a route with them.
 */
function AssignedNotOnRoute({ route }: { route: DriverRoute | undefined | null }) {
  const { reports } = useAssignedReports();
  const onRoute = new Set(
    route && isLiveRoute(route) ? route.stops.flatMap((s) => s.items.flatMap((i) => (i.kind === 'REPORT' && i.report ? [i.report.id] : []))) : [],
  );
  const waiting = (reports ?? []).filter((r) => !onRoute.has(r.id));
  if (!waiting.length) return null;
  return (
    <>
      <AppText variant="section" accessibilityRole="header">
        Assigned to you, not on a route yet
      </AppText>
      <AppText variant="meta">The office assigned these to you. They appear as stops once the office sends you a route with them.</AppText>
      {waiting.map((r) => (
        <ListItemCard
          key={r.id}
          title={`${r.reference} · ${categoryLabel[r.category]}`}
          detail={`${r.description}${r.zone ? ` · ${r.zone.name}` : ''} · ${wasteAmountLabel[r.wasteAmount]}`}
          status="Waiting for a route"
          statusColor={colors.warningText}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: spacing.sm } });
