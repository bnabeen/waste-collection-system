import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, spacing, states } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

type Props = {
  title?: string;
  helper?: string;
  /** Picked photo: a local file URI, or a bundled asset (number) in previews. */
  uri?: string | number;
  onPress: () => void;
  onRemove?: () => void;
};

/** Figma "Add photo" card (Resident / Report issue 1:255). Picking logic lives in the screen. */
export function PhotoPickerCard({ title = 'Add photo', helper = 'Optional · Take or upload a photo', uri, onPress, onRemove }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={uri ? 'Change photo' : `${title}. ${helper}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.row}>
        <View style={styles.text}>
          <AppText variant="cardTitle" color={colors.primary}>
            {uri ? 'Photo added' : title}
          </AppText>
          <AppText variant="caption">{uri ? 'Tap to change' : helper}</AppText>
        </View>
        {uri ? (
          <Image source={typeof uri === 'number' ? uri : { uri }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
        ) : (
          <Icon name="camera" color={colors.primary} />
        )}
      </View>
      {uri && onRemove ? (
        <Pressable accessibilityRole="button" onPress={onRemove} hitSlop={12} style={styles.remove}>
          <AppText variant="status" color={colors.dangerText}>
            Remove photo
          </AppText>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.card,
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, gap: spacing.md },
  thumb: { width: 56, height: 56, borderRadius: radii.input },
  remove: { alignSelf: 'flex-start', minHeight: 24, justifyContent: 'center' },
  pressed: { opacity: states.pressedOpacity },
});
