import { router } from 'expo-router';

import { AppHeader, AppText, Button, HeroCard, Screen } from '@/components/ui';

/** Figma "Shared / Welcome" (1:14). */
export default function Welcome() {
  return (
    <Screen>
      <AppHeader title="Welcome to SafaiRoute" subtitle="Cleaner streets for your neighbourhood." />
      <HeroCard
        eyebrow="FOR RESIDENTS AND COLLECTORS"
        title="Know when the waste truck comes."
        body="See your pickup days, watch the truck on the map, and report waste problems near your home."
      />
      <AppText variant="section" accessibilityRole="header">
        Get started
      </AppText>
      <Button label="Sign in" onPress={() => router.push('/sign-in')} />
      <Button label="Create resident account" variant="secondary" onPress={() => router.push('/create-account')} />
      <AppText variant="caption">Collectors: sign in with the account your municipality gave you.</AppText>
    </Screen>
  );
}
