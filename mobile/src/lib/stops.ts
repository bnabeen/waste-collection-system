import type { Stop } from '@/mocks/data';

export const stopTitle = (s: Stop) => `Stop ${s.id} · ${s.name}`;
export const pendingStops = (stops: Stop[]) => stops.filter((s) => s.status === 'pending');
export const doneCount = (stops: Stop[]) => stops.filter((s) => s.status !== 'pending').length;
export const historyStatus = (s: Stop) => (s.status === 'exception' ? `Exception · ${s.exceptionReason ?? 'reported'}` : 'Collected');
