import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { AppHeader, Button, EmptyState, ErrorState, FilterChips, ListItemCard, ListItemSkeleton, Screen } from '@/components/ui';
import { categoryLabel, isOpenReport, reportStatusLabel } from '@/lib/status';
import { actions, kathmanduDate, useAppStore } from '@/store/appStore';

const FILTERS = ['All', 'Open', 'Closed'] as const;

/** Figma "Resident / My reports" (1:280), from GET /reports. Refreshes each time it is shown. */
export default function MyReports() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const reports = useAppStore((s) => s.reports);
  const error = useAppStore((s) => s.reportsError);
  useFocusEffect(
    useCallback(() => {
      actions.loadReports();
    }, []),
  );
  const visible = useMemo(
    () => (reports ?? []).filter((r) => (filter === 'All' ? true : filter === 'Open' ? isOpenReport(r.status) : !isOpenReport(r.status))),
    [reports, filter],
  );

  return (
    <Screen>
      <AppHeader title="My reports" subtitle="See what has happened to each report you sent." />
      <FilterChips label="Filter reports" options={FILTERS} value={filter} onChange={setFilter} />
      {reports === null ? (
        error ? (
          <ErrorState message={error} onRetry={actions.loadReports} />
        ) : (
          <>
            <ListItemSkeleton />
            <ListItemSkeleton />
          </>
        )
      ) : visible.length ? (
        visible.map((r) => (
          <ListItemCard
            key={r.id}
            title={`#${r.reference} · ${categoryLabel[r.category]}`}
            detail={`${r.zone?.name ?? r.serviceArea.name} · ${kathmanduDate(new Date(r.createdAt))}`}
            status={reportStatusLabel[r.status]}
            onPress={() => router.push({ pathname: '/resident/report/[id]', params: { id: r.id } })}
          />
        ))
      ) : (
        <EmptyState title="No reports here" message={filter === 'All' ? 'Reports you send will appear here.' : `You have no ${filter.toLowerCase()} reports.`} />
      )}
      <Button label="New report" variant="secondary" onPress={() => router.dismissTo('/resident/report')} />
    </Screen>
  );
}
