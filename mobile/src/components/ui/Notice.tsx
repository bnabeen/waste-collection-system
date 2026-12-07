import { StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import type { ChipTone } from './StatusChip';

const tones: Record<Exclude<ChipTone, 'neutral'>, { bg: string; fg: string }> = {
  success: { bg: colors.successBg, fg: colors.successText },
  warning: { bg: colors.warningBg, fg: colors.warningText },
  info: { bg: colors.infoBg, fg: colors.infoText },
  danger: { bg: colors.dangerBg, fg: colors.dangerText },
};

type Props = { message: string; tone?: Exclude<ChipTone, 'neutral'> };

/** Inline confirmation / info banner, announced to screen readers. */
export function Notice({ message, tone = 'success' }: Props) {
  const t = tones[tone];
  return (
    <View style={[styles.box, { backgroundColor: t.bg }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <AppText variant="label" color={t.fg}>
        {message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', borderRadius: radii.input, padding: spacing.md },
});
