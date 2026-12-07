import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { AppHeader, AppText, Card, EmptyState, ListItemCard, Screen, StatusChip } from '@/components/ui';
import { reportStatusLabel, reportStatusTone } from '@/lib/status';
import { useAppStore } from '@/store/appStore';
import { radii } from '@/theme/theme';

/** Figma "Resident / Report details" (1:326). */
export default function ReportDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const reports = useAppStore((s) => s.reports);
  const report = reports.find((r) => r.id === id);

  if (!report) {
    return (
      <Screen>
        <AppHeader title="Report details" />
        <EmptyState
          title="Report not found"
          message="It may have been removed."
          actionLabel="My reports"
          onAction={() => router.replace('/resident/report/mine')}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader title="Report details" subtitle={`Report #${report.id}`} />
      <StatusChip label={reportStatusLabel[report.status]} tone={reportStatusTone[report.status]} />
      <Card>
        <AppText variant="cardHeading">{report.category}</AppText>
        <AppText variant="meta">
          {report.ward} · Submitted {report.submittedLabel}
          {report.location ? ` · ${report.location}` : ''}
        </AppText>
        <AppText variant="body">{report.description}</AppText>
        {report.photoUri ? (
          <Image source={{ uri: report.photoUri }} style={styles.photo} contentFit="cover" accessibilityLabel="Attached photo" />
        ) : null}
      </Card>
      <AppText variant="section" accessibilityRole="header">
        Status history
      </AppText>
      {report.history.map((step) => (
        <ListItemCard key={step.title} title={step.title} detail={step.detail} status={step.status} />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'stretch', aspectRatio: 4 / 3, borderRadius: radii.input },
});
