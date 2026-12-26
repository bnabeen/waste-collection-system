import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { notificationsApi } from '@/api/notifications';
import { goToSubject, type InboxRole, type Subject } from '@/lib/notifications';
import { actions } from '@/store/appStore';

/**
 * Phone push alerts (Firebase Cloud Messaging, task T18), so alerts arrive while the app is closed.
 * They need an Android build of our own that contains `google-services.json`: Expo Go and the web
 * build cannot receive them, and there the app keeps to its in-app notifications.
 * Must match CHANNEL_ID in backend/app/modules/notifications/push.py.
 */
const CHANNEL_ID = 'alerts';
const supported = Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** Register this phone and handle taps on alerts. Returns a function that stops listening. */
export function startPush(role: InboxRole): () => void {
  if (!supported) return () => undefined;
  let stopped = false;
  const subscriptions: { remove(): void }[] = [];

  (async () => {
    // Loaded only where it works: importing it in Expo Go on Android reports an error.
    const Notifications = await import('expo-notifications');
    if (stopped) return;

    // While the app is open its own banner shows the alert, so the phone does not show it twice.
    Notifications.setNotificationHandler({
      handleNotification: async () => {
        actions.loadNotifications();
        return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
      },
    });

    const open = (response: { notification: { request: { content: { data?: Record<string, unknown> | null } } } }) => {
      const data = response.notification.request.content.data ?? {};
      const subject: Subject = { kind: text(data.kind) ?? '', reportId: text(data.reportId), routeId: text(data.routeId) };
      const id = text(data.notificationId);
      Notifications.clearLastNotificationResponse();
      if (id) notificationsApi.read(id).catch(() => undefined).finally(actions.loadNotifications);
      goToSubject(subject, role);
    };
    subscriptions.push(Notifications.addNotificationResponseReceivedListener(open));
    const last = Notifications.getLastNotificationResponse(); // the tap that started the app
    if (last) open(last);

    // Android 13+ asks for permission only once a channel exists.
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: 'Collection alerts', importance: Notifications.AndroidImportance.HIGH });
    let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && canAskAgain) ({ granted, canAskAgain } = await Notifications.requestPermissionsAsync());
    if (!granted || stopped) return;
    const save = (token: { data: unknown }) => {
      if (typeof token.data === 'string') notificationsApi.savePushToken(token.data).catch(() => undefined); // tried again at the next start
    };
    subscriptions.push(Notifications.addPushTokenListener(save));
    save(await Notifications.getDevicePushTokenAsync());
    if (stopped) subscriptions.forEach((s) => s.remove());
  })().catch((e) => {
    // E.g. a build without google-services.json. In-app notifications keep working.
    if (__DEV__) console.warn('[push] not available:', e);
  });

  return () => {
    stopped = true;
    subscriptions.forEach((s) => s.remove());
  };
}
