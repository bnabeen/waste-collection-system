import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { routesApi } from '@/api/routes';
import { AppHeader, AppText, Button, Notice, PickerField, Screen, TextField } from '@/components/ui';
import { useMyRoute, useRouteAction } from '@/hooks/useMyRoute';
import { EXCEPTION_REASONS, isLiveRoute, isOpenStop, skipReason, stopTitle } from '@/lib/stops';

/**
 * Figma "Collector / Report problem" (1:674). Skips the stop with a reason; its citizen requests are
 * told why and go back on the waiting list for the next route. (The Figma photo field is left out:
 * the API does not store stop photos yet.)
 */
export default function ReportProblem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { route } = useMyRoute();
  const stop = route?.stops.find((s) => s.id === id);
  const [reason, setReason] = useState(EXCEPTION_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState<string>();
  const action = useRouteAction();

  async function submit() {
    if (!route || !stop) return;
    if (reason === 'Other' && notes.trim().length < 3) {
      setNotesError('Describe the problem when the reason is “Other”.');
      return;
    }
    setNotesError(undefined);
    if (await action.run(() => routesApi.skip(route.id, stop.id, skipReason(reason, notes.trim())))) {
      router.dismissTo('/collector/route');
    }
  }

  const canSubmit = !!route && !!stop && isLiveRoute(route) && isOpenStop(stop);

  return (
    <Screen>
      <AppHeader title="Can’t collect here" subtitle={stop ? stopTitle(stop) : 'Tell the office why this stop was skipped.'} />
      {!stop ? <Notice tone="warning" message="This stop is no longer on your route. Go back to see the current plan." /> : null}
      <PickerField label="Reason" placeholder="Select a reason" options={EXCEPTION_REASONS} value={reason} onChange={setReason} />
      <TextField label="Notes" placeholder="Describe the problem" value={notes} onChangeText={setNotes} maxLength={250} error={notesError} />
      <AppText variant="caption">The stop is skipped. Its requests go back on the waiting list, and the residents are told why.</AppText>
      {action.error ? <Notice tone="danger" message={action.error} /> : null}
      <Button label="Skip this stop" loading={action.busy} disabled={!canSubmit} onPress={submit} />
      <Button label="Back to stop" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
