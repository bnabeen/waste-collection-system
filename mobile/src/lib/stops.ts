import type { DriverRoute, RouteStatus, RouteStop } from '@/api/routes';
import type { ChipTone } from '@/components/ui';
import { categoryLabel } from '@/lib/status';
import { kathmanduDate, kathmanduTime } from '@/store/appStore';

/** Choices on the confirm screen; the choice is saved in the stop's note. */
export const WASTE_TYPES = ['Mixed waste', 'Recyclables', 'Organic waste', 'Hazardous waste'];

/** Choices on the problem screen; saved as the skip reason. */
export const EXCEPTION_REASONS = ['Access blocked', 'Bin not put out', 'Bin damaged', 'Unsafe location', 'Vehicle issue', 'Other'];

export const isOpenStop = (s: RouteStop) => s.status === 'PENDING' || s.status === 'ARRIVED';
export const openStops = (stops: RouteStop[]) => stops.filter(isOpenStop);
/** Collected or skipped stops, most recent first. */
export const closedStops = (stops: RouteStop[]) =>
  stops.filter((s) => !isOpenStop(s)).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

export const stopTitle = (s: RouteStop) => `Stop ${s.sequence} · ${s.kind === 'UNLOAD' ? 'Unload at depot' : s.label}`;

/** The driver's live route; a route completed today only fills History and the "complete" state. */
export const isLiveRoute = (route: DriverRoute | null | undefined): route is DriverRoute =>
  route?.status === 'PUBLISHED' || route?.status === 'IN_PROGRESS';

export const routeStatusLabel: Record<RouteStatus, string> = {
  PROPOSED: 'Being planned',
  PUBLISHED: 'Ready to start',
  IN_PROGRESS: 'Active route',
  COMPLETED: 'Route complete',
  CANCELLED: 'Cancelled',
};

export function stopStatusLabel(s: RouteStop) {
  switch (s.status) {
    case 'PENDING':
      return 'Awaiting collection';
    case 'ARRIVED':
      return 'Arrived';
    case 'COMPLETED':
      return s.kind === 'UNLOAD' ? 'Unloaded' : 'Collected';
    case 'SKIPPED':
      return `Skipped · ${s.note ?? 'reported'}`;
  }
}

export const stopTone = (s: RouteStop): ChipTone =>
  s.status === 'SKIPPED' ? 'danger' : s.status === 'COMPLETED' ? 'success' : s.status === 'ARRIVED' ? 'info' : 'warning';

/** "Today · 9:05 AM" style time of an ISO timestamp, in Asia/Kathmandu. */
export const timeLabel = (iso: string | null) => (iso ? kathmanduTime(new Date(iso)) : null);

/** "SHIFT · 20 DEC" from the route's shift start (or today). */
export const shiftLabel = (route: DriverRoute) => `SHIFT · ${kathmanduDate(route.shiftStart ? new Date(route.shiftStart) : new Date()).toUpperCase()}`;

/** One line about what is waiting at a stop: "2 citizen requests · 1 household · ~45 kg". */
export function stopContents(s: RouteStop) {
  if (s.kind === 'UNLOAD') return 'Empty the vehicle at the depot';
  const reports = s.items.filter((i) => i.kind === 'REPORT').length;
  const households = s.items.length - reports;
  const parts = [
    reports ? `${reports} citizen request${reports > 1 ? 's' : ''}` : null,
    households ? `${households} household${households > 1 ? 's' : ''}` : null,
    `~${Math.round(s.demandKg)} kg`,
  ];
  return parts.filter(Boolean).join(' · ');
}

/** Lines describing each item at a stop, for the stop details screen. */
export function itemLines(s: RouteStop) {
  return s.items.map((i) =>
    i.kind === 'REPORT'
      ? i.report
        ? `${i.report.reference} · ${categoryLabel[i.report.category]}${i.report.description ? ` · ${i.report.description}` : ''}`
        : 'Citizen request'
      : `Household · ${i.household.label}`,
  );
}

/** The note saved with a completed stop: the waste type, plus the collector's notes. */
export const completionNote = (wasteType: string, notes: string) => (notes ? `${wasteType} · ${notes}` : wasteType);

/** The skip reason sent to the API: the chosen reason, plus the collector's notes. */
export const skipReason = (reason: string, notes: string) => (notes ? `${reason}: ${notes}` : reason);
