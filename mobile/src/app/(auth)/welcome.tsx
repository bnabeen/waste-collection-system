import { router } from 'expo-router';

import { AppHeader, AppText, Button, HeroCard, Screen } from '@/components/ui';

/** Figma "Shared / Welcome" (1:14). */
export default function Welcome() {
  return (
    <Screen>
      <AppHeader title="Welcome" subtitle="Cleaner streets start with us." />
      <HeroCard
        eyebrow="SMART COLLECTION"
        title="Waste, managed better."
        body="Know your pickup time. Report issues. Keep your community clean."
      />
      <AppText variant="section" accessibilityRole="header">
        Choose your access
      </AppText>
      <Button label="Sign in" onPress={() => router.push('/sign-in')} />
      <Button label="Create resident account" variant="secondary" onPress={() => router.push('/create-account')} />
      <AppText variant="caption">Collectors and administrators use assigned accounts.</AppText>
    </Screen>
  );
}
