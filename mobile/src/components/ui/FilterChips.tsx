import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme/theme';

import { AppText } from './AppText';

type Props<T extends string> = {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: string;
};

/** Filter chips (Figma My reports 1:280 / History 1:718): 29px tall, selected = light green. */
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
            hitSlop={{ top: 8, bottom: 8 }}
            style={[styles.chip, selected && styles.selected]}>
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
    height: 29,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.successBg },
});
