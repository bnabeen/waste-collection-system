import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { routesApi } from '@/api/routes';
import { AppHeader, AppText, Button, Notice, PickerField, Screen, TextField } from '@/components/ui';
import { useMyRoute, useRouteAction } from '@/hooks/useMyRoute';
import { completionNote, isLiveRoute, isOpenStop, stopTitle, WASTE_TYPES } from '@/lib/stops';

/**
 * Figma "Collector / Confirm collection" (1:628). Saves the stop as completed with the weight
 * collected; its citizen requests close and the residents see "Collected". The waste type and notes
 * are saved as the stop's note. (The Figma photo field is left out: the API does not store stop photos yet.)
 */
export default function ConfirmCollection() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { route } = useMyRoute();
  const stop = route?.stops.find((s) => s.id === id);
  const unload = stop?.kind === 'UNLOAD';
  const [wasteType, setWasteType] = useState(WASTE_TYPES[0]);
  const [quantity, setQuantity] = useState('');
  const [notes, setNotes] = useState('');
  const [quantityError, setQuantityError] = useState<string>();
  const action = useRouteAction();

  async function submit() {
    if (!route || !stop) return;
    const kg = quantity.trim() ? Number(quantity) : undefined;
    if (kg !== undefined && (!Number.isFinite(kg) || kg < 0 || kg > 5000)) {
      setQuantityError('Enter a weight between 0 and 5000 kg, or leave it empty.');
      return;
    }
    setQuantityError(undefined);
    const note = unload ? notes.trim() || undefined : completionNote(wasteType, notes.trim());
    if (await action.run(() => routesApi.complete(route.id, stop.id, { collectedKg: unload ? undefined : kg, note }))) {
      router.dismissTo('/collector/route');
    }
  }

  const canSubmit = !!route && !!stop && isLiveRoute(route) && isOpenStop(stop);

  return (
    <Screen>
      <AppHeader title={unload ? 'Confirm unloading' : 'Confirm collection'} subtitle={stop ? stopTitle(stop) : 'Record the completed service.'} />
      {!stop ? <Notice tone="warning" message="This stop is no longer on your route. Go back to see the current plan." /> : null}
      {!unload ? (
        <>
          <PickerField label="Waste type" placeholder="Select waste type" options={WASTE_TYPES} value={wasteType} onChange={setWasteType} />
          <TextField
            label="Quantity (optional)"
            placeholder={stop ? `Estimated ${Math.round(stop.demandKg)} kg` : 'Enter estimated kg'}
            keyboardType="decimal-pad"
            value={quantity}
            onChangeText={setQuantity}
            error={quantityError}
          />
          <AppText variant="caption">Leave it empty to record the planned estimate.</AppText>
        </>
      ) : null}
      <TextField label="Notes" placeholder="Add notes (optional)" value={notes} onChangeText={setNotes} maxLength={300} />
      {action.error ? <Notice tone="danger" message={action.error} /> : null}
      <Button label={unload ? 'Save as unloaded' : 'Save as collected'} loading={action.busy} disabled={!canSubmit} onPress={submit} />
    </Screen>
  );
}
