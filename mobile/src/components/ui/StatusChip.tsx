import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme/theme';

import { AppText } from './AppText';

export type ChipTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

const tones: Record<ChipTone, { bg: string; fg: string }> = {
  success: { bg: colors.successBg, fg: colors.successText }, // "On schedule", "Active route"
  warning: { bg: colors.warningBg, fg: colors.warningText }, // "Awaiting collection", "Delayed"
  info: { bg: colors.infoBg, fg: colors.infoText }, // "Synced"
  danger: { bg: colors.dangerBg, fg: colors.dangerText }, // "Offline", "Exception"
  neutral: { bg: colors.surface, fg: colors.textMuted },
};

type Props = { label: string; tone?: ChipTone };

/** Status chip: padding 7, radius 8, 12px semibold (Figma 1:141, 1:482, 1:586). */
export function StatusChip({ label, tone = 'success' }: Props) {
  const t = tones[tone];
  return (
    <View style={[styles.chip, { backgroundColor: t.bg }, tone === 'neutral' && styles.neutral]}>
      <AppText variant="chip" color={t.fg}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', padding: 7, borderRadius: radii.chip },
  neutral: { borderWidth: 1, borderColor: colors.border },
});
