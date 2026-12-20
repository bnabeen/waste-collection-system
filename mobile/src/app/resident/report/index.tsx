import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { authApi, type AreaRef } from '@/api/auth';
import { ApiError } from '@/api/client';
import { reportsApi, type ReportCategory, type WasteAmount } from '@/api/reports';
import {
  AppHeader,
  AppText,
  Button,
  Card,
  Notice,
  OptionSheet,
  PhotoPickerCard,
  PickerField,
  Screen,
  TextField,
  TextLink,
} from '@/components/ui';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { currentPosition, LocationError, type Fix } from '@/lib/location';
import { categoryLabel, codeFor, wasteAmountLabel } from '@/lib/status';
import { actions, kathmanduTime } from '@/store/appStore';
import { colors, spacing } from '@/theme/theme';

type Errors = Partial<Record<'category' | 'wasteAmount' | 'location' | 'description' | 'photo' | 'form', string>>;
type Place =
  | { kind: 'locating' }
  | { kind: 'gps'; fix: Fix; at: Date; zone?: AreaRef; ward?: AreaRef; outside?: boolean }
  | { kind: 'failed'; message: string }
  | { kind: 'home' };

/** A GPS radius above this is shown as "weak" so the citizen can retry outside (S-2: GPS accuracy). */
const WEAK_ACCURACY_M = 50;
const PHOTO_ACTIONS = ['Take photo', 'Choose from gallery'] as const;

/**
 * Figma "Resident / Report issue" (1:233) on the API (proposal §5.3.1 step 2): the location and
 * time are captured automatically when the screen opens; the citizen adds the type, amount,
 * a photo and a description.
 */
export default function ReportIssue() {
  const [category, setCategory] = useState<string>();
  const [amount, setAmount] = useState<string>();
  const [description, setDescription] = useState('');
  const [place, setPlace] = useState<Place>({ kind: 'locating' });
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const photo = usePhotoPicker();

  /** Takes a GPS fix (the screen starts in the "locating" state). */
  const capture = useCallback(async () => {
    try {
      const fix = await currentPosition();
      const at = new Date();
      setPlace({ kind: 'gps', fix, at });
      // Tell the citizen which zone this is (or that it is outside the service area) before they send.
      authApi.locate(fix).then(
        (m) => setPlace((p) => (p.kind === 'gps' && p.fix === fix ? { ...p, zone: m.zone, ward: m.serviceArea } : p)),
        (e) => {
          if (e instanceof ApiError && e.code === 'OUTSIDE_SERVICE_AREA') setPlace((p) => (p.kind === 'gps' && p.fix === fix ? { ...p, outside: true } : p));
        },
      );
    } catch (e) {
      setPlace({ kind: 'failed', message: e instanceof LocationError ? e.message : 'Could not get your location.' });
    }
  }, []);

  // A fresh fix each time the screen is shown: the citizen may have walked to the problem.
  useFocusEffect(
    useCallback(() => {
      capture();
    }, [capture]),
  );

  function locate() {
    setPlace({ kind: 'locating' });
    capture();
  }

  async function submit() {
    const categoryCode = codeFor(categoryLabel, category);
    const amountCode = codeFor(wasteAmountLabel, amount);
    const next: Errors = {
      category: categoryCode ? undefined : 'Choose what you are reporting.',
      wasteAmount: amountCode ? undefined : 'Choose how much waste there is.',
      location:
        place.kind === 'locating'
          ? 'Wait for your location, or use your home location.'
          : place.kind === 'failed'
            ? 'Turn on location and try again, or use your home location.'
            : place.kind === 'gps' && place.outside
              ? 'This place is outside the area we serve.'
              : undefined,
      description: description.trim().length >= 5 ? undefined : 'Describe the problem in a few words.',
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    setLoading(true);
    try {
      const photoIds = photo.photo ? [(await reportsApi.uploadPhoto(photo.photo)).id] : [];
      const report = await reportsApi.create({
        category: categoryCode as ReportCategory,
        wasteAmount: amountCode as WasteAmount,
        description: description.trim(),
        photoIds,
        ...(place.kind === 'gps'
          ? { location: { latitude: place.fix.latitude, longitude: place.fix.longitude, accuracyM: place.fix.accuracyM }, capturedAt: place.at.toISOString() }
          : { useHomeLocation: true, capturedAt: new Date().toISOString() }),
      });
      actions.reportSaved(report);
      setCategory(undefined);
      setAmount(undefined);
      setDescription('');
      photo.clear();
      router.push({ pathname: '/resident/report/[id]', params: { id: report.id, created: '1' } });
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors({
          category: e.field('category'),
          wasteAmount: e.field('wasteAmount'),
          location: e.field('location') ?? e.field('capturedAt'),
          description: e.field('description'),
          photo: e.field('file') ?? e.field('photoIds'),
          form: e.details.length ? undefined : e.message,
        });
      } else {
        setErrors({ form: 'Something went wrong. Try again.' });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <AppHeader title="Report a problem" subtitle="Ask for a pickup, or tell the municipality about waste that needs clearing." />
      <PickerField
        label="What is it?"
        placeholder="Choose a request or problem"
        options={Object.values(categoryLabel)}
        value={category}
        onChange={setCategory}
        error={errors.category}
      />
      <LocationCard place={place} error={errors.location} onRetry={locate} onUseHome={() => setPlace({ kind: 'home' })} />
      <PickerField
        label="How much waste?"
        placeholder="Choose an estimate"
        options={Object.values(wasteAmountLabel)}
        value={amount}
        onChange={setAmount}
        error={errors.wasteAmount}
      />
      <PhotoPickerCard
        helper="Optional · Take or upload a photo"
        uri={photo.photo?.uri}
        onPress={() => setPhotoSheet(true)}
        onRemove={photo.clear}
      />
      {photo.error || errors.photo ? <Notice tone="danger" message={(photo.error ?? errors.photo)!} /> : null}
      <OptionSheet
        visible={photoSheet}
        title="Add photo"
        options={PHOTO_ACTIONS}
        onSelect={(choice) => (choice === 'Take photo' ? photo.takePhoto() : photo.chooseFromLibrary())}
        onClose={() => setPhotoSheet(false)}
      />
      <TextField
        label="Description"
        placeholder="Describe the problem..."
        value={description}
        onChangeText={setDescription}
        maxLength={1000}
        multiline
        error={errors.description}
      />
      {errors.form ? <Notice tone="danger" message={errors.form} /> : null}
      <Button label="Send report" loading={loading} onPress={submit} />
      <AppText variant="caption">Only the service team can see your contact information.</AppText>
      <TextLink label="View my reports" onPress={() => router.push('/resident/report/mine')} />
    </Screen>
  );
}

function LocationCard({ place, error, onRetry, onUseHome }: { place: Place; error?: string; onRetry: () => void; onUseHome: () => void }) {
  const weak = place.kind === 'gps' && (place.fix.accuracyM ?? Infinity) > WEAK_ACCURACY_M;
  return (
    <Card>
      <AppText variant="label">Location</AppText>
      {place.kind === 'locating' ? (
        <AppText variant="body">Finding your location…</AppText>
      ) : place.kind === 'gps' ? (
        <View style={styles.lines}>
          <AppText variant="body">
            {place.outside ? 'Outside the area SafaiRoute covers' : place.zone ? `${place.zone.name} · ${place.ward?.name}` : 'Location captured'}
          </AppText>
          <AppText variant="caption" color={weak ? colors.warningText : undefined}>
            {place.fix.accuracyM !== null ? `Accurate to about ${Math.round(place.fix.accuracyM)} m` : 'Accuracy unknown'}
            {` · ${kathmanduTime(place.at)}`}
            {weak ? ' · Weak signal: move into the open and refresh' : ''}
          </AppText>
        </View>
      ) : place.kind === 'home' ? (
        <AppText variant="body">Your registered home location will be used.</AppText>
      ) : (
        <AppText variant="body" color={colors.dangerText}>
          {place.message}
        </AppText>
      )}
      {error ? (
        <AppText variant="caption" color={colors.dangerText} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <View style={styles.links}>
        {place.kind !== 'locating' ? <TextLink label={place.kind === 'gps' ? 'Refresh location' : 'Use GPS location'} onPress={onRetry} /> : null}
        {place.kind !== 'home' ? <TextLink label="Use my home location" onPress={onUseHome} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  lines: { gap: spacing.xs },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
});
