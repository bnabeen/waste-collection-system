import { api } from './client';

/** DTO from backend/app/modules/notifications/service.py. Keep them in sync. */
export type ApiNotification = {
  id: string;
  /**
   * Residents: REPORT_* (a step of their report) and VEHICLE_NEAR (the collection vehicle is close).
   * Collectors: ROUTE_SENT, ROUTE_CHANGED, ROUTE_CANCELLED, REPORT_ASSIGNED_TO_YOU.
   */
  kind: string;
  title: string;
  body: string;
  /** The report it is about; opening the notification opens the report. */
  reportId: string | null;
  /** The route it is about (route changes, vehicle nearby). */
  routeId: string | null;
  createdAt: string;
  readAt: string | null;
};

export type Inbox = { items: ApiNotification[]; unreadCount: number };

export const notificationsApi = {
  list: () => api<Inbox>('/notifications'),
  read: (id: string) =>
    api<{ notification: ApiNotification; unreadCount: number }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  readAll: () => api<{ unreadCount: number }>('/notifications/read-all', { method: 'POST' }),
};
