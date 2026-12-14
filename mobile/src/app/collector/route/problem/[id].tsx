import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppHeader, Button, PhotoPickerCard, PickerField, Screen, TextField } from '@/components/ui';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { EXCEPTION_REASONS } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Collector / Report problem" (1:674). */
export default function ReportProblem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stop = useAppStore((s) => s.stops).find((s) => s.id === id);
  const [reason, setReason] = useState(EXCEPTION_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const photo = usePhotoPicker();

  function submit() {
    if (reason === 'Other' && !notes.trim()) {
      setNotesError('Describe the problem when the reason is “Other”.');
      return;
    }
    setNotesError(undefined);
    setLoading(true);
    setTimeout(() => {
      actions.reportException(id, { reason, notes: notes.trim() || undefined, photoUri: photo.uri });
      router.dismissTo('/collector/route');
    }, 400);
  }

  return (
    <Screen>
      <AppHeader title="Report problem" subtitle="Record an exception at this stop." />
      <PickerField label="Reason" placeholder="Select a reason" options={EXCEPTION_REASONS} value={reason} onChange={setReason} />
      <TextField label="Notes" placeholder="Describe the problem" value={notes} onChangeText={setNotes} maxLength={300} error={notesError} />
      <PhotoPickerCard helper="Optional evidence" uri={photo.uri} onPress={photo.pick} onRemove={photo.clear} />
      <Button label="Submit exception" loading={loading} disabled={!stop || stop.status !== 'pending'} onPress={submit} />
      <Button label="Back to stop" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
