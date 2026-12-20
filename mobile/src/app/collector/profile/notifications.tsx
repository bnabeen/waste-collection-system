import { NotificationInbox } from '@/components/notifications/NotificationInbox';

/** Collector notifications (opened from Profile): routes sent to them, route changes, reports assigned. */
export default function CollectorNotifications() {
  return <NotificationInbox role="collector" />;
}
