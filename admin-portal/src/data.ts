export type Report = { id: string; issue: string; area: string; date: string; status: string; team: string };
export type Collection = { id: string; area: string; waste: string; team: string; status: string; date: string };
export type WasteRoute = { id: string; area: string; stops: number; completed: number; vehicle: string; team: string; status: string; optimized: boolean };
export type User = { id: string; name: string; role: string; area: string; status: string };
export type Settings = { areas: string[]; categories: string; reminders: boolean; access: boolean };
export type DemoData = { reports: Report[]; collections: Collection[]; routes: WasteRoute[]; users: User[]; settings: Settings };
export const seed: DemoData = {
  reports: [
    { id: 'R-1042', issue: 'Missed pickup', area: 'Ward A', date: '29 Nov', status: 'In progress', team: 'Team 02' },
    { id: 'R-1041', issue: 'Overflowing bin', area: 'Ward B', date: '29 Nov', status: 'Open', team: '' },
    { id: 'R-1031', issue: 'Overflowing bin', area: 'Ward A', date: '25 Nov', status: 'Resolved', team: 'Team 01' },
  ],
  collections: [
    { id: 'S-001', area: 'Ward A', waste: 'Mixed waste', team: 'Team 02', status: 'In progress', date: '2026-12-01' },
    { id: 'S-002', area: 'Ward B', waste: 'Recyclables', team: 'Team 03', status: 'Scheduled', date: '2026-12-01' },
    { id: 'S-003', area: 'Ward C', waste: 'Mixed waste', team: 'Team 01', status: 'Completed', date: '2026-12-01' },
  ],
  routes: [
    { id: 'A-01', area: 'Ward A', stops: 12, completed: 8, vehicle: 'V-02', team: 'Team 02', status: 'Active', optimized: false },
    { id: 'B-01', area: 'Ward B', stops: 15, completed: 0, vehicle: 'V-03', team: 'Team 03', status: 'Scheduled', optimized: false },
  ],
  users: [
    { id: 'U-1001', name: 'Resident 01', role: 'Resident', area: 'Ward A', status: 'Active' },
    { id: 'U-2001', name: 'Team 02', role: 'Collector', area: 'Ward A', status: 'Active' },
    { id: 'U-3001', name: 'Operations admin', role: 'Administrator', area: 'All wards', status: 'Active' },
  ],
  settings: { areas: ['Ward A', 'Ward B'], categories: 'Mixed, recyclable, organic', reminders: true, access: true },
};
export const STORAGE_KEY = 'smartwaste-demo-v1';
export const analytics = [
  { id: 'Ward A', area: 'Ward A', planned: 60, completed: 54, exceptions: 2, rate: '90%', status: 'Completed' },
  { id: 'Ward B', area: 'Ward B', planned: 48, completed: 40, exceptions: 4, rate: '83%', status: 'In progress' },
];
export function filterRows<T extends { area: string; status: string }>(rows: T[], query: string, area: string, status: string): T[] {
  return rows.filter(row => (!area || row.area === area) && (!status || row.status === status) && Object.values(row).join(' ').toLowerCase().includes(query.toLowerCase().trim()));
}
export function toCSV(headers: string[], rows: (string | number)[][]): string {
  const escape = (value: string | number) => {
    const text = String(value);
    // Neutralize spreadsheet formulas in exported user-supplied values.
    return '"' + (/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"';
  };
  return [headers, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
}
