import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { TextInput } from 'react-native';

import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import { AppHeader, AppText, Button, Notice, Screen, TextField, TextLink } from '@/components/ui';
import { isEmailOrPhone } from '@/lib/validation';
import { actions } from '@/store/appStore';

/** Figma "Shared / Sign in" (1:38). POST /auth/login; the role comes from the server. */
export default function SignIn() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [formError, setFormError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    const next = {
      identifier: isEmailOrPhone(identifier) ? undefined : 'Enter a valid email or 10-digit phone number.',
      password: password ? undefined : 'Enter your password.',
    };
    setErrors(next);
    setFormError(undefined);
    if (next.identifier || next.password) return;

    setLoading(true);
    try {
      const user = await authApi.login(identifier.trim(), password);
      if (user.primaryRole !== 'RESIDENT' && user.primaryRole !== 'COLLECTOR') {
        await authApi.logout();
        setFormError('Administrator accounts use the SafaiRoute admin portal on the web.');
        return;
      }
      actions.setUser(user);
      router.replace(user.primaryRole === 'COLLECTOR' ? '/collector' : '/resident');
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <AppHeader title="Sign in" subtitle="Residents and collectors sign in here." />
      <TextField
        label="Email or phone"
        placeholder="name@example.com"
        autoCapitalize="none"
        autoComplete="username"
        keyboardType="email-address"
        returnKeyType="next"
        value={identifier}
        onChangeText={setIdentifier}
        onSubmitEditing={() => passwordRef.current?.focus()}
        error={errors.identifier}
      />
      <TextField
        ref={passwordRef}
        label="Password"
        placeholder="Enter password"
        secureTextEntry
        autoComplete="current-password"
        returnKeyType="go"
        value={password}
        onChangeText={setPassword}
        onSubmitEditing={submit}
        error={errors.password}
      />
      <TextLink label="Forgot password?" onPress={() => router.push('/reset-password')} />
      {formError ? <Notice message={formError} tone="danger" /> : null}
      <Button label="Sign in" loading={loading} onPress={submit} />
      <Button label="Create resident account" variant="secondary" onPress={() => router.replace('/create-account')} />
      <AppText variant="caption">The app opens the right screens for residents and collectors after you sign in.</AppText>
    </Screen>
  );
}
