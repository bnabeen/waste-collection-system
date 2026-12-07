import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { AppHeader, EmptyState, FilterChips, ListItemCard, Screen } from '@/components/ui';
import { historyStatus, stopTitle } from '@/lib/stops';
import { useAppStore } from '@/store/appStore';

const FILTERS = ['All', 'Completed', 'Exceptions'] as const;

/** Figma "Collector / History" (1:718). Most recent first. */
export default function History() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const stops = useAppStore((s) => s.stops);
  const visible = useMemo(
    () =>
      stops
        .filter((s) => s.status !== 'pending')
        .filter((s) => (filter === 'All' ? true : filter === 'Completed' ? s.status === 'collected' : s.status === 'exception'))
        .reverse(),
    [stops, filter],
  );

  return (
    <Screen>
      <AppHeader title="History" subtitle="Review completed and missed stops." />
      <FilterChips label="Filter history" options={FILTERS} value={filter} onChange={setFilter} />
      {visible.length ? (
        visible.map((s) => (
          <ListItemCard
            key={s.id}
            title={stopTitle(s)}
            detail={s.timeLabel ?? 'Today'}
            status={historyStatus(s)}
            onPress={() => router.navigate({ pathname: '/collector/route/stop/[id]', params: { id: s.id } })}
          />
        ))
      ) : (
        <EmptyState title="Nothing here yet" message="Stops you record today will appear here." />
      )}
    </Screen>
  );
}
