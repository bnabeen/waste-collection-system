import { useId, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radii, sizes, spacing, typography } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

type Props = TextInputProps & {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  error?: string;
  helper?: string;
};

/** Figma symbol "Field / Input" (1:6): label above, 50px white box, radius 10. */
export function TextField({ ref, label, error, helper, multiline, style, ...rest }: Props) {
  const id = useId();
  return (
    <View style={styles.wrap}>
      <AppText variant="label" nativeID={id}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        aria-labelledby={id}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        style={[styles.input, multiline && styles.multiline, !!error && styles.inputError, style]}
        {...rest}
      />
      {error ? (
        <AppText variant="caption" color={colors.dangerText} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="caption">{helper}</AppText>
      ) : null}
    </View>
  );
}

type SelectProps = {
  label: string;
  value?: string;
  placeholder: string;
  onPress: () => void;
  error?: string;
};

/** Same look as Field / Input, but opens a picker (category, ward, location…). */
export function SelectField({ label, value, placeholder, onPress, error }: SelectProps) {
  return (
    <View style={styles.wrap}>
      <AppText variant="label">{label}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? placeholder}`}
        onPress={onPress}
        style={[styles.input, styles.select, !!error && styles.inputError]}>
        <AppText variant="input" color={value ? colors.text : colors.textMuted} numberOfLines={1} style={styles.flex}>
          {value ?? placeholder}
        </AppText>
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      </Pressable>
      {error ? (
        <AppText variant="caption" color={colors.dangerText} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: 7 },
  input: {
    ...typography.input,
    minHeight: sizes.inputHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  inputError: { borderColor: colors.dangerText },
  select: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
});
