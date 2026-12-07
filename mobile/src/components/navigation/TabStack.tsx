import { Stack } from 'expo-router';

import { colors } from '@/theme/theme';

/** Header-less stack used inside a tab, so detail screens keep the tab bar (as in Figma). */
export function TabStack() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
