import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppHeader, Button, PhotoPickerCard, PickerField, Screen, TextField } from '@/components/ui';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { WASTE_TYPES } from '@/mocks/data';
import { actions, useAppStore } from '@/store/appStore';

/** Figma "Collector / Confirm collection" (1:628). */
export default function ConfirmCollection() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stop = useAppStore((s) => s.stops).find((s) => s.id === id);
  const [wasteType, setWasteType] = useState(stop?.wasteType ?? WASTE_TYPES[0]);
  const [quantity, setQuantity] = useState('');
  const [notes, setNotes] = useState('');
  const [quantityError, setQuantityError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const photo = usePhotoPicker();

  function submit() {
    const kg = quantity.trim() ? Number(quantity) : undefined;
    if (kg !== undefined && (!Number.isFinite(kg) || kg <= 0 || kg > 5000)) {
      setQuantityError('Enter a weight between 0 and 5000 kg, or leave it empty.');
      return;
    }
    setQuantityError(undefined);
    setLoading(true);
    setTimeout(() => {
      actions.collectStop(id, { wasteType, quantityKg: kg, notes: notes.trim() || undefined, photoUri: photo.uri });
      router.dismissTo('/collector/route');
    }, 400);
  }

  return (
    <Screen>
      <AppHeader title="Confirm collection" subtitle="Record the completed service." />
      <PickerField label="Waste type" placeholder="Select waste type" options={WASTE_TYPES} value={wasteType} onChange={setWasteType} />
      <TextField
        label="Quantity (optional)"
        placeholder="Enter estimated kg"
        keyboardType="decimal-pad"
        value={quantity}
        onChangeText={setQuantity}
        error={quantityError}
      />
      <PhotoPickerCard title="Photo evidence" helper="Optional · Capture completion photo" uri={photo.uri} onPress={photo.pick} onRemove={photo.clear} />
      <TextField label="Notes" placeholder="Add notes (optional)" value={notes} onChangeText={setNotes} maxLength={300} />
      <Button label="Confirm completion" loading={loading} disabled={!stop || stop.status !== 'pending'} onPress={submit} />
    </Screen>
  );
}
