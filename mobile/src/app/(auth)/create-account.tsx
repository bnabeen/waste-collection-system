import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { authApi, type AreaRef } from '@/api/auth';
import { ApiError } from '@/api/client';
import { AppHeader, Button, Notice, PickerField, Screen, TextField, TextLink } from '@/components/ui';
import { isNepalPhone, required } from '@/lib/validation';
import { actions } from '@/store/appStore';

type Errors = Partial<Record<'name' | 'phone' | 'ward' | 'password', string>>;

/** Figma "Shared / Create account" (1:66). POST /auth/register creates an active resident account. */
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

  const fetchAreas = () =>
    authApi
      .serviceAreas()
      .then((items) => {
        setAreas(items);
        setAreasError(undefined);
      })
      .catch((e) => setAreasError(e instanceof ApiError ? e.message : 'Could not load service areas.'));

  useEffect(() => {
    fetchAreas();
  }, []);

  async function submit() {
    const next: Errors = {
      name: required(name, 'Enter your full name.'),
      phone: isNepalPhone(phone) ? undefined : 'Enter a 10-digit mobile number starting with 98 or 97.',
      ward: required(ward, 'Select your service area.'),
      password: password.length >= 8 ? undefined : 'Password must be at least 8 characters.',
    };
    setErrors(next);
    setFormError(undefined);
    if (Object.values(next).some(Boolean)) return;
    const area = areas.find((a) => a.name === ward);
    if (!area) return;

    setLoading(true);
    try {
      const user = await authApi.register({ displayName: name.trim(), phone, serviceAreaId: area.id, password });
      actions.setUser(user);
      router.replace('/resident');
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'ACCOUNT_EXISTS') setErrors({ phone: e.message });
        else if (e.details.length) {
          setErrors({ name: e.field('displayName'), phone: e.field('phone'), ward: e.field('serviceAreaId'), password: e.field('password') });
        } else setFormError(e.message);
      } else setFormError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <AppHeader title="Create account" subtitle="Register as a resident." />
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
      <PickerField
        label="Address / ward"
        placeholder={areas.length ? 'Select your service area' : 'Loading service areas…'}
        options={areas.map((a) => a.name)}
        value={ward}
        onChange={setWard}
        error={errors.ward ?? areasError}
      />
      {areasError ? <TextLink label="Retry loading service areas" onPress={fetchAreas} /> : null}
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
