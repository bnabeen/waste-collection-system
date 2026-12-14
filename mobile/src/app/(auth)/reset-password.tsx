import { router } from 'expo-router';
import { useState } from 'react';

import { AppHeader, AppText, Button, Notice, Screen, TextField } from '@/components/ui';
import { isEmailOrPhone } from '@/lib/validation';

/** Figma "Shared / Reset password" (1:99). */
export default function ResetPassword() {
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);

  function submit() {
    if (!isEmailOrPhone(contact)) {
      setError('Enter a valid email or 10-digit phone number.');
      return;
    }
    setError(undefined);
    // Password reset needs SMS/email delivery (notifications module), which is not built yet.
    setSent(true);
  }

  return (
    <Screen>
      <AppHeader title="Reset password" subtitle="Recover access to your account." />
      <TextField
        label="Email or phone"
        placeholder="Your registered contact"
        autoCapitalize="none"
        keyboardType="email-address"
        value={contact}
        onChangeText={setContact}
        onSubmitEditing={submit}
        error={error}
      />
      {sent ? (
        <Notice tone="info" message="Password reset by code is not available yet. Contact your ward office or an administrator to reset your password." />
      ) : null}
      <Button label="Send reset code" onPress={submit} />
      <Button label="Back to sign in" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))} />
      <AppText variant="caption">A verification code will be sent to your registered contact.</AppText>
    </Screen>
  );
}
