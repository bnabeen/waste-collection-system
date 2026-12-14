import { Redirect, Stack } from 'expo-router';

import { useAppStore } from '@/store/appStore';
import { colors } from '@/theme/theme';

/** Signed-out screens: Welcome, Sign in, Create account, Reset password. */
export default function AuthLayout() {
  const role = useAppStore((s) => s.role);
  if (role) return <Redirect href={role === 'collector' ? '/collector' : '/resident'} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
