import { Redirect, Tabs } from 'expo-router';

import { tabIcon, useTabBarScreenOptions } from '@/components/navigation/tabOptions';
import { useAppStore } from '@/store/appStore';

/** Resident tabs: Home, Schedule (stack, with the live vehicle view), Report (stack), Profile (stack). */
export default function ResidentTabsLayout() {
  const screenOptions = useTabBarScreenOptions();
  const role = useAppStore((s) => s.role);
  if (role !== 'resident') return <Redirect href="/" />;

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tabIcon('home'), tabBarAccessibilityLabel: 'Home' }} />
      <Tabs.Screen name="schedule" options={{ title: 'Schedule', tabBarIcon: tabIcon('schedule'), tabBarAccessibilityLabel: 'Schedule' }} />
      <Tabs.Screen name="report" options={{ title: 'Report', tabBarIcon: tabIcon('report'), tabBarAccessibilityLabel: 'Report an issue' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: tabIcon('profile'), tabBarAccessibilityLabel: 'Profile' }} />
    </Tabs>
  );
}
