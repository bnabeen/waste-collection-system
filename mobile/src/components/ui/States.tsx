import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View, type DimensionValue } from 'react-native';

import { colors, radii, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Icon } from './Icon';

/** Pulsing grey block used to build loading skeletons. */
export function Skeleton({ height = 16, width = '100%', radius = radii.input }: { height?: number; width?: DimensionValue; radius?: number }) {
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={{ height, width, borderRadius: radius, backgroundColor: colors.skeleton, opacity }} />;
}

/** Skeleton with the same shape as Card / List item. */
export function ListItemSkeleton() {
  return (
    <View style={styles.card} accessibilityLabel="Loading" accessibilityRole="progressbar">
      <Skeleton height={16} width="60%" />
      <Skeleton height={13} width="85%" />
      <Skeleton height={12} width="30%" />
    </View>
  );
}

type EmptyProps = { title: string; message?: string; actionLabel?: string; onAction?: () => void };

export function EmptyState({ title, message, actionLabel, onAction }: EmptyProps) {
  return (
    <View style={styles.card} accessible accessibilityLabel={[title, message].filter(Boolean).join('. ')}>
      <Icon name="inbox" color={colors.primary} />
      <AppText variant="cardTitle">{title}</AppText>
      {message ? <AppText variant="meta">{message}</AppText> : null}
      {actionLabel && onAction ? <Button label={actionLabel} variant="secondary" onPress={onAction} /> : null}
    </View>
  );
}

type ErrorProps = { title?: string; message?: string; onRetry?: () => void };

export function ErrorState({ title = 'Something went wrong', message = 'Check your connection and try again.', onRetry }: ErrorProps) {
  return (
    <View style={styles.card} accessibilityRole="alert">
      <Icon name="alert" color={colors.dangerText} />
      <AppText variant="cardTitle">{title}</AppText>
      <AppText variant="meta">{message}</AppText>
      {onRetry ? <Button label="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.listCard,
    padding: 14,
    gap: spacing.sm,
  },
});
