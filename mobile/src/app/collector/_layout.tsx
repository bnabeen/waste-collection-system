import { Redirect, Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { tabIcon, useTabBarScreenOptions } from '@/components/navigation/tabOptions';
import { NotificationsHost } from '@/components/notifications/NotificationsHost';
import { useNotificationsPolling } from '@/hooks/useNotifications';
import { useAppStore } from '@/store/appStore';

const badge = (unread: number) => (unread ? (unread > 9 ? '9+' : unread) : undefined);

/** Collector tabs: Today, Route (stack: stop, confirm, problem), History, Profile (stack: notifications). */
export default function CollectorTabsLayout() {
  const screenOptions = useTabBarScreenOptions();
  const role = useAppStore((s) => s.role);
  const unread = useAppStore((s) => s.unreadCount);
  useNotificationsPolling('collector', role === 'collector');
  if (role !== 'collector') return <Redirect href="/" />;

  return (
    <View style={styles.fill}>
      <Tabs screenOptions={screenOptions}>
        <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: tabIcon('today'), tabBarAccessibilityLabel: 'Today' }} />
        <Tabs.Screen name="route" options={{ title: 'Route', tabBarIcon: tabIcon('route'), tabBarAccessibilityLabel: 'Route' }} />
        <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: tabIcon('history'), tabBarAccessibilityLabel: 'History' }} />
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
      <NotificationsHost role="collector" />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
