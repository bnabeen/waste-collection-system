import { router } from 'expo-router';

import type { ApiNotification } from '@/api/notifications';
import { SHOW_PICKUP_SCHEDULE, TRUCK_SCREEN } from '@/lib/features';
import { actions, kathmanduDate, kathmanduTime } from '@/store/appStore';

export type InboxRole = 'resident' | 'collector';

/** "Today · 10:29 AM" or "19 Dec · 4:05 PM" (Asia/Kathmandu). */
export function notificationTime(iso: string) {
  const d = new Date(iso);
  return kathmanduDate(d) === kathmanduDate() ? `Today · ${kathmanduTime(d)}` : `${kathmanduDate(d)} · ${kathmanduTime(d)}`;
}

/** Alerts that need action now get the warning colour in the banner and the list. */
export const isUrgent = (n: ApiNotification) => n.kind === 'VEHICLE_NEAR' || n.kind === 'ROUTE_CHANGED' || n.kind === 'ROUTE_CANCELLED';

/** Mark it read and open what it is about. */
export function openNotification(n: ApiNotification, role: InboxRole) {
  actions.markNotificationRead(n.id);
  goToSubject(n, role);
}

/** What a notification is about; a push alert carries the same three values. */
export type Subject = Pick<ApiNotification, 'kind' | 'reportId' | 'routeId'>;

/** Open the vehicle map, the pickup days, the report, or the collector's route. */
export function goToSubject(n: Subject, role: InboxRole) {
  if (role === 'resident') {
    if (n.kind === 'VEHICLE_NEAR') router.navigate(TRUCK_SCREEN);
    else if (n.kind.startsWith('PICKUP_')) {
      if (SHOW_PICKUP_SCHEDULE) router.navigate('/resident/schedule');
    } else if (n.reportId) router.navigate({ pathname: '/resident/report/[id]', params: { id: n.reportId } });
    return;
  }
  // A report assigned to the collector may not be on a route yet: Today lists those as well as the route.
  if (n.kind === 'REPORT_ASSIGNED_TO_YOU') router.navigate('/collector');
  else if (n.routeId || n.reportId) router.navigate('/collector/route');
}
