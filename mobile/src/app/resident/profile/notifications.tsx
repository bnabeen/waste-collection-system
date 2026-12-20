import { NotificationInbox } from '@/components/notifications/NotificationInbox';

/**
 * Figma "Resident / Notifications" (1:374), from GET /notifications (task T14, supervisor suggestion
 * S-1): every change to the resident's reports and the "collection vehicle is nearby" alert, newest
 * first. Pickup-day changes and cancellations arrive here too (T17); phone push alerts come with T18.
 */
export default function ResidentNotifications() {
  return <NotificationInbox role="resident" />;
}
