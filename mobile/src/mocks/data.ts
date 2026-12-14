/**
 * Mock data that mirrors the Figma copy. It stands in for the API until Stage 2/6;
 * the shapes are deliberately small and will be replaced by the real API types.
 */

export type Role = 'resident' | 'collector';


export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  read: boolean;
  /** Report this notification is about, if any. */
  reportId?: string;
};

export type Collection = { id: string; dateLabel: string; window: string; wasteType: string; ward: string };

export type StopStatus = 'pending' | 'collected' | 'exception';

export type Stop = {
  id: string; // "09"
  name: string; // "Community bin"
  ward: string;
  wasteType: string;
  status: StopStatus;
  /** Time of the collection or exception, shown in History. */
  timeLabel?: string;
  exceptionReason?: string;
  quantityKg?: number;
  notes?: string;
  photoUri?: string;
};

export const RESIDENT = { name: 'Resident account', ward: 'Ward A', address: 'Ward A · Sample neighborhood' };
export const COLLECTOR = { name: 'Collection staff', vehicle: 'V-02', route: 'A-01', shiftLabel: 'SHIFT · 01 DEC' };

export const WARDS = ['Ward A', 'Ward B', 'Ward C', 'Ward D'];



export const WASTE_TYPES = ['Mixed waste', 'Recyclables', 'Organic waste', 'Hazardous waste'];

export const EXCEPTION_REASONS = ['Access blocked', 'Bin not put out', 'Bin damaged', 'Unsafe location', 'Vehicle issue', 'Other'];

export const NEXT_COLLECTION = {
  eyebrow: 'NEXT COLLECTION',
  title: 'Tomorrow · 8–10 AM',
  body: 'Mixed waste · Ward A  |  Put waste out before 8 AM',
};

export const CALENDAR = {
  monthLabel: 'December 2026',
  weekdays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
  /** Week of Mon 30 Nov – Sun 6 Dec 2026. */
  days: [30, 1, 2, 3, 4, 5, 6],
  /** Days in this week that have a collection. */
  collectionDays: [1, 4],
};

export const UPCOMING: Collection[] = [
  { id: 'c1', dateLabel: 'Tue, 1 Dec', window: '8–10 AM', wasteType: 'Mixed waste', ward: 'Ward A' },
  { id: 'c2', dateLabel: 'Fri, 4 Dec', window: '8–10 AM', wasteType: 'Recyclables', ward: 'Ward A' },
];

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  { id: 'n1', title: 'Pickup reminder', body: 'Tomorrow · 8–10 AM · Mixed waste', read: false },
  { id: 'n2', title: 'Report update', body: 'Your report #R-1042 has been assigned.', read: false, reportId: 'R-1042' },
  { id: 'n3', title: 'Schedule change', body: 'Friday collection shifted to 9 AM.', read: true },
];

export const INITIAL_STOPS: Stop[] = [
  { id: '01', name: 'Main road', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 8:05 AM' },
  { id: '02', name: 'School gate', ward: 'Ward A', wasteType: 'Recyclables', status: 'collected', timeLabel: 'Today · 8:22 AM' },
  { id: '03', name: 'Temple square', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 8:41 AM' },
  { id: '04', name: 'Health post', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 9:02 AM' },
  { id: '05', name: 'Bus park', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 9:28 AM' },
  {
    id: '06',
    name: 'Residential lane',
    ward: 'Ward A',
    wasteType: 'Mixed waste',
    status: 'exception',
    timeLabel: 'Today · 9:50 AM',
    exceptionReason: 'blocked access',
  },
  { id: '07', name: 'Community bin', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 10:03 AM' },
  { id: '08', name: 'Market lane', ward: 'Ward A', wasteType: 'Mixed waste', status: 'collected', timeLabel: 'Today · 10:24 AM' },
  { id: '09', name: 'Community bin', ward: 'Ward A', wasteType: 'Mixed waste', status: 'pending' },
  { id: '10', name: 'Residential lane', ward: 'Ward A', wasteType: 'Mixed waste', status: 'pending' },
  { id: '11', name: 'Ward office', ward: 'Ward B', wasteType: 'Recyclables', status: 'pending' },
  { id: '12', name: 'River bank', ward: 'Ward B', wasteType: 'Mixed waste', status: 'pending' },
];
