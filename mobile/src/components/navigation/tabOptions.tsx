import type { TabsScreenOptions } from 'expo-router/tabs';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { colors, sizes, typography } from '@/theme/theme';

/** Divider (1) + gap (10) + item (53) from Figma "Bottom navigation" (e.g. 1:153). */
const TAB_BAR_HEIGHT = 1 + 10 + sizes.tabItemHeight;

/**
 * Bottom navigation styled after Figma: 1px top divider #DCE6DE inset 20px, 4 items 83×53,
 * 24px icon, 2px gap, 11px semibold label, active = primary, inactive = muted,
 * on the page background. Adds the device's bottom safe-area inset below the items.
 */
export function useTabBarScreenOptions(): TabsScreenOptions {
  const { bottom } = useSafeAreaInsets();
  return {
    headerShown: false,
    sceneStyle: { backgroundColor: colors.background },
    tabBarActiveTintColor: colors.primary,
    tabBarInactiveTintColor: colors.textMuted,
    tabBarLabelPosition: 'below-icon',
    tabBarLabelStyle: { fontFamily: typography.tab.fontFamily, fontSize: typography.tab.fontSize, lineHeight: typography.tab.lineHeight, marginTop: 2 },
    tabBarStyle: {
      height: TAB_BAR_HEIGHT + bottom,
      paddingTop: 10,
      paddingBottom: bottom,
      backgroundColor: colors.background,
      borderTopColor: colors.border,
      borderTopWidth: 1,
      marginHorizontal: sizes.screenPadding,
      elevation: 0,
      shadowOpacity: 0,
    },
    tabBarItemStyle: { height: sizes.tabItemHeight, paddingVertical: 0, justifyContent: 'center' },
    tabBarIconStyle: { width: sizes.icon, height: sizes.icon },
  };
}

export function tabIcon(name: IconName) {
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} color={color} />;
  }
  return TabIcon;
}
