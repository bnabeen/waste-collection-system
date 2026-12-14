import { Redirect, Tabs } from 'expo-router';

import { tabIcon, useTabBarScreenOptions } from '@/components/navigation/tabOptions';
import { useAppStore } from '@/store/appStore';

/** Collector tabs: Today, Route (stack: stop, confirm, problem), History, Profile. */
export default function CollectorTabsLayout() {
  const screenOptions = useTabBarScreenOptions();
  const role = useAppStore((s) => s.role);
  if (role !== 'collector') return <Redirect href="/" />;

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: tabIcon('today'), tabBarAccessibilityLabel: 'Today' }} />
      <Tabs.Screen name="route" options={{ title: 'Route', tabBarIcon: tabIcon('route'), tabBarAccessibilityLabel: 'Route' }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: tabIcon('history'), tabBarAccessibilityLabel: 'History' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: tabIcon('profile'), tabBarAccessibilityLabel: 'Profile' }} />
    </Tabs>
  );
}
