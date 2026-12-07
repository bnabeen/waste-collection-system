import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { AppHeader, Button, EmptyState, FilterChips, ListItemCard, Screen } from '@/components/ui';
import { reportStatusLabel } from '@/lib/status';
import { useAppStore } from '@/store/appStore';

const FILTERS = ['All', 'Open', 'Resolved'] as const;

/** Figma "Resident / My reports" (1:280). */
export default function MyReports() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const reports = useAppStore((s) => s.reports);
  const visible = useMemo(
    () =>
      reports.filter((r) => (filter === 'All' ? true : filter === 'Resolved' ? r.status === 'resolved' : r.status !== 'resolved')),
    [reports, filter],
  );

  return (
    <Screen>
      <AppHeader title="My reports" subtitle="Track the progress of your reports." />
      <FilterChips label="Filter reports" options={FILTERS} value={filter} onChange={setFilter} />
      {visible.length ? (
        visible.map((r) => (
          <ListItemCard
            key={r.id}
            title={`#${r.id} · ${r.category}`}
            detail={`${r.ward} · ${r.submittedLabel}`}
            status={reportStatusLabel[r.status]}
            onPress={() => router.push({ pathname: '/resident/report/[id]', params: { id: r.id } })}
          />
        ))
      ) : (
        <EmptyState title="No reports here" message={`You have no ${filter.toLowerCase()} reports.`} />
      )}
      <Button label="New report" variant="secondary" onPress={() => router.dismissTo('/resident/report')} />
    </Screen>
  );
}
