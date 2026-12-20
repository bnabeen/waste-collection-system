import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii, sizes, spacing, states } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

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
  /** Optional 0–1 completion ratio rendered as a high-contrast progress bar. */
  progress?: number;
  /** Optional secondary link or action rendered cleanly inside the hero. */
  footer?: ReactNode;
};

/** Dark green hero card: NEXT COLLECTION (resident) / SHIFT (collector). */
export function HeroCard({ eyebrow, title, body, progress, footer }: HeroCardProps) {
  const clamped = progress === undefined ? undefined : Math.max(0, Math.min(1, progress));
  return (
    <View style={styles.hero} accessible accessibilityLabel={[eyebrow, title, body].filter(Boolean).join('. ')}>
      <AppText variant="heroEyebrow">{eyebrow}</AppText>
      <AppText variant="heroTitle">{title}</AppText>
      {body ? <AppText variant="heroBody">{body}</AppText> : null}
      {clamped !== undefined ? (
        <View
          style={styles.progressTrack}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}>
          <View style={[styles.progressFill, { width: `${clamped * 100}%` }]} />
        </View>
      ) : null}
      {footer ? <View style={styles.heroFooter}>{footer}</View> : null}
    </View>
  );
}

type ListItemProps = {
  title: string;
  detail: string;
  status?: string;
  statusColor?: string;
  onPress?: () => void;
  /** Optional right-aligned element, e.g. a "Navigate" link. Defaults to a chevron when pressable. */
  trailing?: ReactNode;
};

/** Figma symbol "Card / List item" (1:10): title 15 semibold, detail 13, status 12 primary. */
export function ListItemCard({ title, detail, status, statusColor = colors.primary, onPress, trailing }: ListItemProps) {
  const right = trailing ?? (onPress ? <Icon name="chevronRight" size={sizes.icon - 4} color={colors.textMuted} /> : null);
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
      {right}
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
    elevation: sizes.heroElevation,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: sizes.heroShadowRadius,
  },
  progressTrack: {
    alignSelf: 'stretch',
    height: sizes.progressBarHeight,
    borderRadius: radii.pill,
    backgroundColor: colors.heroTrack,
    overflow: 'hidden',
    marginTop: spacing.xxs,
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.onPrimaryDarkMuted,
  },
  heroFooter: {
    alignItems: 'flex-start',
    marginTop: spacing.xxs,
  },
  listItem: {
    alignSelf: 'stretch',
    minHeight: sizes.minTouch,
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
  pressed: { backgroundColor: colors.pressedSurface, opacity: states.pressedOpacity },
});
