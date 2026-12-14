import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';

import { ApiError } from '@/api/client';
import { reportsApi, type ApiReport } from '@/api/reports';
import { AppHeader, AppText, Card, EmptyState, ErrorState, ListItemCard, ListItemSkeleton, Notice, Screen, StatusChip } from '@/components/ui';
import { useApiImage } from '@/hooks/useApiImage';
import { categoryLabel, reportStatusLabel, reportStatusTone, wasteAmountLabel } from '@/lib/status';
import { kathmanduDate, kathmanduTime } from '@/store/appStore';
import { radii } from '@/theme/theme';

const when = (iso: string) => `${kathmanduDate(new Date(iso))} · ${kathmanduTime(new Date(iso))}`;

/** Figma "Resident / Report details" (1:326), from GET /reports/{id} with its status history. */
export default function ReportDetails() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const [report, setReport] = useState<ApiReport | null>();
  const [error, setError] = useState<string>();

  const load = useCallback(() => {
    setError(undefined);
    reportsApi.get(id).then(setReport, (e) => {
      if (e instanceof ApiError && e.status === 404) setReport(null);
      else setError(e instanceof ApiError ? e.message : 'Could not load this report.');
    });
  }, [id]);
  useFocusEffect(load);

  if (error) {
    return (
      <Screen>
        <AppHeader title="Report details" />
        <ErrorState message={error} onRetry={load} />
      </Screen>
    );
  }
  if (report === undefined) {
    return (
      <Screen>
        <AppHeader title="Report details" />
        <ListItemSkeleton />
        <ListItemSkeleton />
      </Screen>
    );
  }
  if (report === null) {
    return (
      <Screen>
        <AppHeader title="Report details" />
        <EmptyState title="Report not found" message="It may have been removed." actionLabel="My reports" onAction={() => router.replace('/resident/report/mine')} />
      </Screen>
    );
  }

  const where = report.location.source === 'HOME' ? 'Home location' : `GPS${report.location.accuracyM !== null ? ` ±${Math.round(report.location.accuracyM)} m` : ''}`;
  return (
    <Screen>
      <AppHeader title="Report details" subtitle={`Report #${report.reference}`} />
      {created ? <Notice message="Report sent. We will let you know when the municipality checks it." /> : null}
      <StatusChip label={reportStatusLabel[report.status]} tone={reportStatusTone[report.status]} />
      <Card>
        <AppText variant="cardHeading">{categoryLabel[report.category]}</AppText>
        <AppText variant="meta">
          {report.zone ? `${report.zone.name} · ` : ''}
          {report.serviceArea.name} · {where}
        </AppText>
        <AppText variant="meta">Reported {when(report.capturedAt)} · {wasteAmountLabel[report.wasteAmount]}</AppText>
        <AppText variant="body">{report.description}</AppText>
        {report.photos.map((p) => (
          <ReportPhoto key={p.id} url={p.url} />
        ))}
      </Card>
      <AppText variant="section" accessibilityRole="header">
        Status history
      </AppText>
      {(report.history ?? []).map((step, i) => (
        <ListItemCard
          key={`${step.at}-${i}`}
          title={`${String(i + 1).padStart(2, '0')} · ${step.status ? reportStatusLabel[step.status] : step.type}`}
          detail={when(step.at)}
          status={step.message ?? ''}
        />
      ))}
    </Screen>
  );
}

function ReportPhoto({ url }: { url: string }) {
  const source = useApiImage(url);
  return source ? <Image source={source} style={styles.photo} contentFit="cover" accessibilityLabel="Attached photo" /> : null;
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'stretch', aspectRatio: 4 / 3, borderRadius: radii.input },
});
