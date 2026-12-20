import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, sizes, spacing, states } from '@/theme/theme';

import { AppText } from './AppText';

type Props<T extends string> = {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: string;
};

/** Filter chips (Figma My reports 1:280 / History 1:718), selected = light green. 36 tall with a 48 touch area. */
export function FilterChips<T extends string>({ options, value, onChange, label }: Props<T>) {
  return (
    <View style={styles.row} accessibilityRole="tablist" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option)}
            hitSlop={{ top: sizes.chipHitSlop, bottom: sizes.chipHitSlop }}
            style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}>
            <AppText variant="chip" color={colors.primary}>
              {option}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    minHeight: sizes.chipHeight,
    paddingHorizontal: spacing.md,
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.successBg, borderColor: colors.primary },
  pressed: { opacity: states.pressedOpacity },
});
