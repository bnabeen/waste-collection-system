import { Modal, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii, sizes, spacing, states } from '@/theme/theme';

import { AppText } from './AppText';
import { Button } from './Button';

type Props = {
  visible: boolean;
  title: string;
  options: readonly string[];
  value?: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

/** Bottom sheet used by SelectField pickers (category, ward, location, waste type, reason). */
export function OptionSheet({ visible, title, options, value, onSelect, onClose }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button">
        <Pressable style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]} onPress={() => {}} accessible={false}>
          <AppText variant="section" accessibilityRole="header">
            {title}
          </AppText>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {options.map((option) => {
              const selected = option === value;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    onSelect(option);
                    onClose();
                  }}
                  style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
                  <AppText variant="body" color={selected ? colors.primary : colors.text}>
                    {option}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
          {/* A visible way out: tapping the dimmed area also closes it, but that is not obvious to everyone. */}
          <Button label="Cancel" variant="secondary" onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: sizes.maxContentWidth,
    maxHeight: '70%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    padding: sizes.screenPadding,
    gap: spacing.md,
  },
  list: { flexGrow: 0 },
  listContent: { gap: spacing.sm },
  option: {
    minHeight: sizes.minTouch + 4,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
  },
  selected: { borderColor: colors.primary, backgroundColor: colors.successBg },
  pressed: { opacity: states.pressedOpacity },
});
