import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { AppHeader, EmptyState, ErrorState, FilterChips, ListItemCard, ListItemSkeleton, Screen } from '@/components/ui';
import { useMyRoute } from '@/hooks/useMyRoute';
import { closedStops, stopStatusLabel, stopTitle, timeLabel } from '@/lib/stops';
import { actions } from '@/store/appStore';
import { colors } from '@/theme/theme';

const FILTERS = ['All', 'Completed', 'Exceptions'] as const;

/** Figma "Collector / History" (1:718): stops recorded on today's route, most recent first. */
export default function History() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const { route, error, loading } = useMyRoute();
  const visible = useMemo(
    () =>
      closedStops(route?.stops ?? []).filter((s) =>
        filter === 'All' ? true : filter === 'Completed' ? s.status === 'COMPLETED' : s.status === 'SKIPPED',
      ),
    [route, filter],
  );

  return (
    <Screen>
      <AppHeader title="History" subtitle="Stops you have collected or skipped today." />
      <FilterChips label="Filter history" options={FILTERS} value={filter} onChange={setFilter} />
      {loading ? <ListItemSkeleton /> : null}
      {!loading && !route && error ? <ErrorState title="History unavailable" message={error} onRetry={actions.loadRoute} /> : null}
      {!loading && (route || !error) ? (
        visible.length ? (
          visible.map((s) => (
            <ListItemCard
              key={s.id}
              title={stopTitle(s)}
              detail={`Today · ${timeLabel(s.completedAt) ?? ''}${route ? ` · Route ${route.reference}` : ''}`}
              status={stopStatusLabel(s)}
              statusColor={s.status === 'SKIPPED' ? colors.dangerText : undefined}
              onPress={() => router.navigate({ pathname: '/collector/route/stop/[id]', params: { id: s.id } })}
            />
          ))
        ) : (
          <EmptyState title="Nothing here yet" message="Stops you record today will appear here." />
        )
      ) : null}
    </Screen>
  );
}
