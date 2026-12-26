import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import {
  AppHeader,
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ListItemCard,
  ListItemSkeleton,
  LiveMap,
  Notice,
  Screen,
  StatusChip,
} from '@/components/ui';
import { NextStopCard } from '@/components/route/NextStopCard';
import { useRouteSharing } from '@/hooks/routeSharing';
import { MAX_ACCURACY_M, reachingOffice } from '@/hooks/useLocationSharing';
import { useMyRoute } from '@/hooks/useMyRoute';
import { routePath, stopMarker, vehicleMarker } from '@/lib/routeMap';
import { isLiveRoute, openStops, routeStatusLabel, stopContents, stopTitle, timeLabel } from '@/lib/stops';
import { actions, kathmanduTime } from '@/store/appStore';
import { sizes, spacing } from '@/theme/theme';

const openStop = (id: string) => router.push({ pathname: '/collector/route/stop/[id]', params: { id } });

/** Figma "Collector / Route" (1:510), on the driver's route from GET /routes/mine. */
export default function RouteScreen() {
  const { route, error, loading } = useMyRoute();
  // Location is shared while the Route tab is open (supervisor suggestion S-2; V5).
  const { sharing, paused, setPaused } = useRouteSharing();

  const stops = route?.stops ?? [];
  const pending = openStops(stops);
  const next = pending[0];
  const latest = route?.revisions.at(-1);
  // "Office can see your truck" only when the server accepted a reading recently, not just when GPS works.
  const reaching = reachingOffice(sharing);
  // Readings worse than 30 m are not sent (supervisor suggestion S-2), so indoors nothing may reach the office.
  const weakGps = !reaching && sharing.status === 'on' && !sharing.waiting && !!sharing.lastFix && sharing.lastFix.accuracyM > MAX_ACCURACY_M;
  const sharingLabel = paused
    ? 'Location paused'
    : sharing.status === 'error'
      ? 'Location off'
      : reaching
        ? 'Office can see your truck'
        : sharing.approximate
          ? 'Precise location is off'
          : weakGps
            ? 'GPS too weak to share'
          : sharing.uploadError
            ? 'Not reaching the office'
            : sharing.status === 'on'
              ? 'Sending your location…'
              : 'Finding your location…';
  const sharingTone = reaching && !paused ? 'success' : 'warning';

  return (
    <Screen>
      <AppHeader title="Route" subtitle="Go to each stop in this order." />

      {loading ? <ListItemSkeleton /> : null}
      {!loading && !route ? (
        error ? (
          <ErrorState title="Route unavailable" message={error} onRetry={actions.loadRoute} />
        ) : (
          <EmptyState title="No route assigned" message="When the office sends you today’s route, its stops and map appear here." />
        )
      ) : null}

      {route ? (
        <>
          {error ? <Notice tone="warning" message={`Showing the last loaded route. ${error}`} /> : null}
          {latest && latest.revision > 1 && isLiveRoute(route) ? (
            <Notice tone="info" message={`Your route changed: ${latest.reasonLabel}. Follow the new order below.`} />
          ) : null}
          {next ? <NextStopCard route={route} stop={next} position={sharing.position} /> : null}
          <LiveMap
            height={next ? sizes.routeMapCompactHeight : sizes.routeMapHeight}
            accessibilityLabel={`Route map: ${stops.length - pending.length} of ${stops.length} stops done${next ? `, next ${stopTitle(next)}` : ''}${sharing.position ? '. Your vehicle is shown in orange.' : '.'}`}
            path={routePath(route)}
            markers={[...stops.map((s) => stopMarker(s, next?.id, () => openStop(s.id))), ...vehicleMarker(sharing)]}
          />
          <AppText variant="caption">
            Tap a numbered stop to open it.{' '}
            {route.distanceSource === 'ESTIMATE' ? 'The line joins the stops in order; distances are estimates.' : 'The line follows the roads in the order to drive.'}
          </AppText>
          <View style={styles.row}>
            <StatusChip label={`Route ${route.reference}`} />
            <StatusChip label={pending.length ? `${stops.length - pending.length} of ${stops.length} stops done` : routeStatusLabel[route.status]} tone={pending.length ? 'warning' : 'success'} />
          </View>
          {pending.length > 1 ? (
            <AppText variant="section" accessibilityRole="header">
              After that
            </AppText>
          ) : null}
          {pending.slice(1).map((s) => (
            <ListItemCard
              key={s.id}
              title={stopTitle(s)}
              detail={`${stopContents(s)}${s.plannedArrival ? ` · planned ${timeLabel(s.plannedArrival)}` : ''}`}
              onPress={() => openStop(s.id)}
            />
          ))}
          {isLiveRoute(route) ? <Button label="Report a problem on the road" variant="secondary" onPress={() => router.push('/collector/route/trouble')} /> : null}
          {!pending.length ? <EmptyState title="Route complete" message="All stops have been collected or reported." /> : null}
        </>
      ) : null}
      <Card>
        <View style={styles.row}>
          <StatusChip label={sharingLabel} tone={sharingTone} />
        </View>
        <AppText variant="meta">
          Your location is shared with the office and residents while this screen is open.
          {sharing.lastFix ? ` GPS accurate to ${Math.round(sharing.lastFix.accuracyM)} m.` : ''}
          {sharing.waiting ? ` ${sharing.waiting} updates waiting to send.` : ''}
          {sharing.lastSentAt ? ` Last sent at ${kathmanduTime(sharing.lastSentAt)}.` : ''}
        </AppText>
        {!paused && sharing.approximate ? (
          <>
            <Notice
              tone="warning"
              message="SafaiRoute has only your approximate location (about 2 km), so the office cannot see your truck. Turn on “Use precise location” for SafaiRoute (or Expo Go)."
            />
            <Button label="Turn on precise location" onPress={sharing.askForPrecise} />
          </>
        ) : null}
        {!paused && weakGps && !sharing.approximate ? (
          <Notice
            tone="warning"
            message={`Your phone's GPS is accurate only to about ${Math.round(sharing.lastFix!.accuracyM)} m, so the office cannot see your truck. Locations are sent only when they are accurate to ${MAX_ACCURACY_M} m. Go outside or near a window and keep this screen open.`}
          />
        ) : null}
        {!paused && sharing.uploadError && !reaching ? <Notice tone="warning" message={`Your location is not reaching the office: ${sharing.uploadError} It keeps trying.`} /> : null}
        <Button label={paused ? 'Share my location again' : 'Pause sharing'} variant="secondary" onPress={() => setPaused(!paused)} />
      </Card>
      {sharing.error ? <Notice tone="danger" message={sharing.error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' } });
