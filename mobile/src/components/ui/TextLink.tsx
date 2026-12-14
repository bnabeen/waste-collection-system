import { Pressable, StyleSheet } from 'react-native';

import { AppText } from './AppText';

type Props = { label: string; onPress: () => void; accessibilityLabel?: string };

/** Inline text action: "Forgot password?", "Already registered? Sign in" (13 semibold, primary). */
export function TextLink({ label, onPress, accessibilityLabel }: Props) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={12}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <AppText variant="link">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start' },
  pressed: { opacity: 0.6 },
});
