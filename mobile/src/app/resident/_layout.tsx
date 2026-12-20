import { Redirect, Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { tabIcon, useTabBarScreenOptions } from '@/components/navigation/tabOptions';
import { NotificationsHost } from '@/components/notifications/NotificationsHost';
import { useNotificationsPolling } from '@/hooks/useNotifications';
import { useAppStore } from '@/store/appStore';

const badge = (unread: number) => (unread ? (unread > 9 ? '9+' : unread) : undefined);

/** Resident tabs: Home, Pickups (stack, with the live vehicle view), Report (stack), Profile (stack). */
export default function ResidentTabsLayout() {
  const screenOptions = useTabBarScreenOptions();
  const role = useAppStore((s) => s.role);
  const unread = useAppStore((s) => s.unreadCount);
  useNotificationsPolling(role === 'resident');

  if (role !== 'resident') return <Redirect href="/" />;

  return (
    <View style={styles.fill}>
      <Tabs screenOptions={screenOptions}>
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tabIcon('home'), tabBarAccessibilityLabel: 'Home' }} />
        <Tabs.Screen name="schedule" options={{ title: 'Pickups', tabBarIcon: tabIcon('schedule'), tabBarAccessibilityLabel: 'Pickup days' }} />
        <Tabs.Screen name="report" options={{ title: 'Report', tabBarIcon: tabIcon('report'), tabBarAccessibilityLabel: 'Report an issue' }} />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: tabIcon('profile'),
            tabBarBadge: badge(unread),
            tabBarAccessibilityLabel: unread ? `Profile, ${unread} unread notification${unread > 1 ? 's' : ''}` : 'Profile',
          }}
        />
      </Tabs>
      <NotificationsHost role="resident" />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
