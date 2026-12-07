import type { ChipTone } from '@/components/ui';
import type { ReportStatus } from '@/mocks/data';

export const reportStatusLabel: Record<ReportStatus, string> = {
  submitted: 'Submitted',
  in_progress: 'In progress',
  resolved: 'Resolved',
};

export const reportStatusTone: Record<ReportStatus, ChipTone> = {
  submitted: 'info',
  in_progress: 'warning',
  resolved: 'success',
};
