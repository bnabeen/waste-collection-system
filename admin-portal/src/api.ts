import { seed, STORAGE_KEY, type DemoData } from './data';

// Replace this adapter with authenticated HTTP calls when a backend exists.
// No credentials or server connection are required by this frontend demo.
export interface AdminRepository {
  load(): Promise<DemoData>;
  save(data: DemoData): Promise<void>;
}
function isDemoData(value: unknown): value is DemoData {
  if (!value || typeof value !== 'object') return false;
  const v = value as DemoData;
  return ['reports', 'collections', 'routes', 'users'].every(key => {
    const rows = v[key as keyof DemoData];
    return Array.isArray(rows) && rows.every(row => typeof row.id === 'string' && typeof row.area === 'string' && typeof row.status === 'string');
  }) && Array.isArray(v.settings?.areas) && v.settings.areas.every(a => typeof a === 'string') && typeof v.settings.categories === 'string' && typeof v.settings.reminders === 'boolean' && typeof v.settings.access === 'boolean';
}
export const adminRepository: AdminRepository = {
  async load() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return structuredClone(seed);
    try { const parsed: unknown = JSON.parse(saved); if (isDemoData(parsed)) return parsed; } catch { /* Recover malformed demo storage. */ }
    return structuredClone(seed);
  },
  async save(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); },
};
