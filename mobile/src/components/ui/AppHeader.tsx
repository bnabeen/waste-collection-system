import { StyleSheet, View } from 'react-native';

import { colors, radii, sizes, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

export const APP_NAME = 'SafaiRoute';
export const APP_TAGLINE = 'COLLECTIVE CARE';

/** Logo tile + "SafaiRoute" / "COLLECTIVE CARE" (Figma 1:127). */
export function BrandMark() {
  return (
    <View style={styles.brand} accessible accessibilityRole="header" accessibilityLabel={`${APP_NAME}, ${APP_TAGLINE}`}>
      <View style={styles.logo}>
        <Icon name="brand" color={colors.onPrimary} />
      </View>
      <View style={styles.brandText}>
        <AppText variant="brand">{APP_NAME}</AppText>
        <AppText variant="tagline">{APP_TAGLINE}</AppText>
      </View>
    </View>
  );
}

type Props = { title: string; subtitle?: string };

/** Brand mark, then large page title + muted subtitle (Figma 1:133). */
export function AppHeader({ title, subtitle }: Props) {
  return (
    <View style={styles.header}>
      <BrandMark />
      <View style={styles.titles}>
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
        {subtitle ? <AppText variant="subtitle">{subtitle}</AppText> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: sizes.sectionGap },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: {
    width: sizes.logoTile,
    height: sizes.logoTile,
    borderRadius: radii.logo,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { gap: spacing.xxs },
  titles: { gap: 5 },
});
