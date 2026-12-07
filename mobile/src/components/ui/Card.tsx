import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii, spacing } from '@/theme/theme';

import { AppText } from './AppText';

type CardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** Generic white card (Figma "Card", radius 16, padding 16, gap 12). */
export function Card({ children, style }: CardProps) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type HeroCardProps = {
  eyebrow: string;
  title: string;
  body?: string;
};

/** Dark green hero card: NEXT COLLECTION (resident) / SHIFT (collector). */
export function HeroCard({ eyebrow, title, body }: HeroCardProps) {
  return (
    <View style={styles.hero} accessible accessibilityLabel={[eyebrow, title, body].filter(Boolean).join('. ')}>
      <AppText variant="heroEyebrow">{eyebrow}</AppText>
      <AppText variant="heroTitle">{title}</AppText>
      {body ? <AppText variant="heroBody">{body}</AppText> : null}
    </View>
  );
}

type ListItemProps = {
  title: string;
  detail: string;
  status?: string;
  statusColor?: string;
  onPress?: () => void;
  /** Optional right-aligned element, e.g. a "Navigate" link. */
  trailing?: ReactNode;
};

/** Figma symbol "Card / List item" (1:10): title 15 semibold, detail 13, status 12 primary. */
export function ListItemCard({ title, detail, status, statusColor = colors.primary, onPress, trailing }: ListItemProps) {
  const content = (
    <>
      <View style={styles.listText}>
        <AppText variant="cardTitle">{title}</AppText>
        <AppText variant="meta">{detail}</AppText>
        {status ? (
          <AppText variant="status" color={statusColor}>
            {status}
          </AppText>
        ) : null}
      </View>
      {trailing}
    </>
  );

  if (!onPress) {
    return <View style={styles.listItem}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, status].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.listItem, pressed && styles.pressed]}>
      {content}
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
  hero: {
    alignSelf: 'stretch',
    backgroundColor: colors.primaryDark,
    borderRadius: radii.card,
    padding: spacing.lg,
    gap: 9,
  },
  listItem: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.listCard,
    padding: 14,
  },
  listText: { flex: 1, gap: 6 },
  pressed: { opacity: 0.85 },
});
