import type { ReportCategory, ReportStatus, WasteAmount } from '@/api/reports';
import type { ChipTone } from '@/components/ui';

/** Citizen-facing wording for the report statuses (backend codes in backend/app/modules/reports). */
export const reportStatusLabel: Record<ReportStatus, string> = {
  SUBMITTED: 'Submitted',
  VERIFIED: 'Verified',
  ASSIGNED: 'Collector assigned',
  CLOSED: 'Resolved',
  REJECTED: 'Not accepted',
};

export const reportStatusTone: Record<ReportStatus, ChipTone> = {
  SUBMITTED: 'info',
  VERIFIED: 'info',
  ASSIGNED: 'warning',
  CLOSED: 'success',
  REJECTED: 'danger',
};

export const isOpenReport = (status: ReportStatus) => status !== 'CLOSED' && status !== 'REJECTED';

/** Request types first (proposal §5.1.3: request additional collection, then report problems). */
export const categoryLabel: Record<ReportCategory, string> = {
  ADDITIONAL_COLLECTION: 'Request extra collection',
  MISSED_COLLECTION: 'Missed collection',
  OVERFLOWING_BIN: 'Overflowing bin',
  ROADSIDE_WASTE: 'Waste piled by the road',
  ILLEGAL_DUMPING: 'Illegal dumping',
  OTHER: 'Other waste problem',
};

export const wasteAmountLabel: Record<WasteAmount, string> = {
  SMALL: 'Small · one or two bags',
  MEDIUM: 'Medium · a few bags',
  LARGE: 'Large · a pile or cart load',
};

/** Reverse lookup for pickers that work with labels. */
export function codeFor<T extends string>(labels: Record<T, string>, label: string | undefined): T | undefined {
  return (Object.keys(labels) as T[]).find((code) => labels[code] === label);
}
