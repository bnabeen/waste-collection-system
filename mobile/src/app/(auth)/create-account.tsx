import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { authApi, type AreaRef, type LatLng, type ZoneMatch } from '@/api/auth';
import { ApiError } from '@/api/client';
import { AppHeader, Button, Notice, PickerField, Screen, TextField, TextLink } from '@/components/ui';
import { currentPosition, LocationError } from '@/lib/location';
import { isNepalPhone, required } from '@/lib/validation';
import { actions } from '@/store/appStore';

type Errors = Partial<Record<'name' | 'phone' | 'ward' | 'password', string>>;

/**
 * Figma "Shared / Create account" (1:66). POST /auth/register creates an active resident account.
 *
 * Proposal §5.3.1 step 1: the citizen gives their location and the system finds their collection
 * zone. "Use my current location" sends the GPS point; picking a ward stays as the fallback.
 */
export default function CreateAccount() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ward, setWard] = useState<string>();
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [areas, setAreas] = useState<AreaRef[]>([]);
  const [areasError, setAreasError] = useState<string>();
  const [home, setHome] = useState<{ point: LatLng; match: ZoneMatch }>();
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string>();

  const fetchAreas = () =>
    authApi
      .serviceAreas()
      .then((items) => {
        setAreas(items);
        setAreasError(undefined);
      })
      .catch((e) => setAreasError(e instanceof ApiError ? e.message : 'Could not load the list of wards.'));

  useEffect(() => {
    fetchAreas();
  }, []);

  async function useMyLocation() {
    setLocating(true);
    setLocationError(undefined);
    try {
      const fix = await currentPosition();
      const point = { latitude: fix.latitude, longitude: fix.longitude };
      const match = await authApi.locate(point);
      setHome({ point, match });
      setWard(match.serviceArea.name);
      setErrors((e) => ({ ...e, ward: undefined }));
    } catch (e) {
      setHome(undefined);
      if (e instanceof LocationError) setLocationError(`${e.message} Or pick your ward instead.`);
      else if (e instanceof ApiError) setLocationError(e.message);
      else setLocationError('Could not find your zone. Pick your ward instead.');
    } finally {
      setLocating(false);
    }
  }

  function pickWard(name: string) {
    setWard(name);
    // Choosing a different ward by hand means the GPS point is not the home location.
    if (home && home.match.serviceArea.name !== name) setHome(undefined);
  }

  async function submit() {
    const next: Errors = {
      name: required(name, 'Enter your full name.'),
      phone: isNepalPhone(phone) ? undefined : 'Enter a 10-digit mobile number starting with 98 or 97.',
      ward: home ? undefined : required(ward, 'Choose your ward, or press Use my current location.'),
      password: password.length >= 8 ? undefined : 'Password must be at least 8 characters.',
    };
    setErrors(next);
    setFormError(undefined);
    if (Object.values(next).some(Boolean)) return;
    const area = areas.find((a) => a.name === ward);
    if (!home && !area) return;

    setLoading(true);
    try {
      const user = await authApi.register({
        displayName: name.trim(),
        phone,
        password,
        ...(home ? { location: home.point } : { serviceAreaId: area!.id }),
      });
      actions.setUser(user);
      router.replace('/resident');
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'ACCOUNT_EXISTS') setErrors({ phone: e.message });
        else if (e.details.length) {
          setErrors({
            name: e.field('displayName'),
            phone: e.field('phone'),
            ward: e.field('serviceAreaId') ?? e.field('location'),
            password: e.field('password'),
          });
        } else setFormError(e.message);
      } else setFormError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <AppHeader title="Create account" subtitle="For residents. It takes about a minute." />
      <TextField label="Full name" placeholder="Your full name" autoComplete="name" value={name} onChangeText={setName} error={errors.name} />
      <TextField
        label="Phone number"
        placeholder="98XXXXXXXX"
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={10}
        value={phone}
        onChangeText={setPhone}
        error={errors.phone}
      />
      <Button
        label={home ? 'Update my location' : 'Use my current location'}
        variant="secondary"
        loading={locating}
        onPress={useMyLocation}
      />
      {home ? (
        <Notice tone="info" message={`Your home is in ${home.match.zone.name}, ${home.match.serviceArea.name}.`} />
      ) : null}
      {locationError ? <Notice tone="warning" message={locationError} /> : null}
      <PickerField
        label="Your ward"
        placeholder={areas.length ? 'Or choose your ward from the list' : 'Loading wards…'}
        options={areas.map((a) => a.name)}
        value={ward}
        onChange={pickWard}
        error={errors.ward ?? areasError}
      />
      {areasError ? <TextLink label="Try loading wards again" onPress={fetchAreas} /> : null}
      <TextField
        label="Password"
        placeholder="At least 8 characters"
        secureTextEntry
        autoComplete="new-password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
      />
      {formError ? <Notice message={formError} tone="danger" /> : null}
      <Button label="Create account" loading={loading} onPress={submit} />
      <TextLink label="Already registered? Sign in" onPress={() => router.replace('/sign-in')} />
    </Screen>
  );
}
