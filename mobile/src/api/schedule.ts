import { api } from './client';

/** DTOs from backend/app/modules/schedules/service.py (`_dto`, `_occurrences`). Keep them in sync. */
export type WasteType = 'MIXED' | 'ORGANIC' | 'RECYCLABLE';
export type ZoneRef = { id: string; code: string; name: string };
export type PickupOccurrence = {
  /** Kathmandu date, YYYY-MM-DD. */
  date: string;
  dateLabel: string;
  scheduleId: string;
  zone: ZoneRef;
  wasteType: WasteType;
  wasteLabel: string;
  /** "07:00" */
  windowStart: string;
  windowEnd: string;
  /** "7–9 AM" */
  windowLabel: string;
  note: string | null;
  cancelled: boolean;
  cancelReason: string | null;
};
export type PickupSchedule = {
  id: string;
  wasteLabel: string;
  /** "Every Mon and Thu, 7–9 AM" */
  summary: string;
  note: string | null;
};
export type MySchedule = {
  /** Null when the resident's home is not inside an active zone. */
  zone: ZoneRef | null;
  serviceArea: { id: string; code: string; name: string } | null;
  schedules: PickupSchedule[];
  upcoming: PickupOccurrence[];
};

export const scheduleApi = {
  mine: (days = 14) => api<MySchedule>(`/me/schedule?days=${days}`),
};
