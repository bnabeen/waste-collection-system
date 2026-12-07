import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, PhotoPickerCard, PickerField, Screen, TextField, TextLink } from '@/components/ui';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { ISSUE_CATEGORIES, LOCATION_OPTIONS } from '@/mocks/data';
import { required } from '@/lib/validation';
import { actions } from '@/store/appStore';

type Errors = Partial<Record<'location' | 'description', string>>;

/** Figma "Resident / Report issue" (1:233). */
export default function ReportIssue() {
  const [category, setCategory] = useState(ISSUE_CATEGORIES[0]);
  const [location, setLocation] = useState<string>();
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const photo = usePhotoPicker();

  function submit() {
    const next: Errors = {
      location: required(location, 'Select a location or use GPS.'),
      description: required(description, 'Describe the issue.'),
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    setLoading(true);
    setTimeout(() => {
      const id = actions.submitReport({ category, location, description: description.trim(), photoUri: photo.uri });
      setLoading(false);
      setLocation(undefined);
      setDescription('');
      photo.clear();
      router.push({ pathname: '/resident/report/[id]', params: { id } });
    }, 400);
  }

  return (
    <Screen>
      <AppHeader title="Report issue" subtitle="Tell us what needs attention." />
      <PickerField label="Issue category" placeholder="Choose a category" options={ISSUE_CATEGORIES} value={category} onChange={setCategory} />
      <PickerField
        label="Location"
        placeholder="Select location or use GPS"
        options={LOCATION_OPTIONS}
        value={location}
        onChange={setLocation}
        error={errors.location}
      />
      <PhotoPickerCard uri={photo.uri} onPress={photo.pick} onRemove={photo.clear} />
      <TextField
        label="Description"
        placeholder="Describe the issue..."
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        error={errors.description}
      />
      <Button label="Submit report" loading={loading} onPress={submit} />
      <AppText variant="caption">Only the service team can see your contact information.</AppText>
      <TextLink label="View my reports" onPress={() => router.push('/resident/report/mine')} />
    </Screen>
  );
}
