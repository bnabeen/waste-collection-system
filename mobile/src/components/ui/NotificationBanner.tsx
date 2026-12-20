import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ApiNotification } from '@/api/notifications';
import { colors, radii, sizes, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

/** How long a banner stays before it hides itself (it is still in the Notifications list). */
const BANNER_MS = 10_000;

type Props = { notification: ApiNotification | null; urgent: boolean; onOpen: () => void; onClose: () => void };

/**
 * In-app alert at the top of the screen for a notification that arrived while the app is open
 * (e.g. "Collection vehicle is nearby"). Tap to open it; it hides after 10 s or with ×.
 */
export function NotificationBanner({ notification, urgent, onOpen, onClose }: Props) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(onClose, BANNER_MS);
    return () => clearTimeout(timer);
  }, [notification, onClose]);
  if (!notification) return null;

  const tone = urgent ? { bg: colors.warningBg, fg: colors.warningText } : { bg: colors.surface, fg: colors.text };
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + spacing.sm }]}>
      <View style={[styles.banner, { backgroundColor: tone.bg }]} accessibilityLiveRegion="assertive" accessibilityRole="alert">
        <Pressable
          style={styles.main}
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={`${notification.title}. ${notification.body}`}
          accessibilityHint="Opens it">
          <Icon name={urgent ? 'truck' : 'inbox'} color={tone.fg} />
          <View style={styles.text}>
            <AppText variant="cardTitle" color={tone.fg}>
              {notification.title}
            </AppText>
            <AppText variant="meta" color={tone.fg} numberOfLines={3}>
              {notification.body}
            </AppText>
          </View>
        </Pressable>
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Dismiss notification" hitSlop={spacing.sm}>
          <AppText variant="cardTitle" color={tone.fg}>
            ×
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg, alignItems: 'center' },
  banner: {
    width: '100%',
    maxWidth: sizes.maxContentWidth,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOpacity: 1,
    shadowRadius: sizes.bannerShadowRadius,
    elevation: sizes.bannerElevation,
  },
  main: { flex: 1, flexDirection: 'row', gap: spacing.md, padding: spacing.lg, minHeight: sizes.minTouch },
  text: { flex: 1, gap: spacing.xxs },
  close: { minWidth: sizes.minTouch, minHeight: sizes.minTouch, alignItems: 'center', justifyContent: 'center' },
});
