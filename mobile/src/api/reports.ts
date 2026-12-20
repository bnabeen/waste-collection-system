import { File as DeviceFile } from 'expo-file-system';
import { Platform } from 'react-native';

import type { AreaRef } from './auth';
import { api } from './client';
import { API_BASE_URL } from './config';

/** DTOs from backend/app/modules/reports/service.py. Keep them in sync. */
export type ReportCategory =
  | 'ADDITIONAL_COLLECTION'
  | 'MISSED_COLLECTION'
  | 'ILLEGAL_DUMPING'
  | 'ROADSIDE_WASTE'
  | 'OVERFLOWING_BIN'
  | 'OTHER';
export type WasteAmount = 'SMALL' | 'MEDIUM' | 'LARGE';
export type ReportStatus = 'SUBMITTED' | 'VERIFIED' | 'ASSIGNED' | 'CLOSED' | 'REJECTED';

export type ReportPhoto = { id: string; url: string; mimeType: string; sizeBytes: number };
export type ReportEvent = { type: string; status: ReportStatus | null; message: string | null; at: string };

export type ApiReport = {
  id: string;
  reference: string; // "R-0007"
  category: ReportCategory;
  description: string;
  wasteAmount: WasteAmount;
  status: ReportStatus;
  location: { latitude: number; longitude: number; accuracyM: number | null; source: 'GPS' | 'HOME' };
  serviceArea: AreaRef;
  zone: AreaRef | null;
  urgency: number | null;
  capturedAt: string;
  createdAt: string;
  verifiedAt: string | null;
  closedAt: string | null;
  photos: ReportPhoto[];
  version: number;
  /** Only on GET /reports/{id}. */
  history?: ReportEvent[];
};

export type NewReport = {
  category: ReportCategory;
  description: string;
  wasteAmount: WasteAmount;
  /** GPS fix, or omit and set useHomeLocation. */
  location?: { latitude: number; longitude: number; accuracyM: number | null };
  useHomeLocation?: boolean;
  /** When the citizen made the report on the phone (ISO time with zone). */
  capturedAt: string;
  photoIds: string[];
};

/** A photo picked on the phone, as expo-image-picker returns it. */
export type PickedPhoto = { uri: string; mimeType?: string; fileName?: string | null; file?: File };

/** Absolute URL of an API path such as a photo's `url` ("/api/v1/report-photos/…"). */
export const apiUrl = (path: string) => API_BASE_URL.replace(/\/api\/v1$/, '') + path;

export const reportsApi = {
  list: () => api<{ items: ApiReport[] }>('/reports').then((r) => r.items),
  get: (id: string) => api<{ report: ApiReport }>(`/reports/${encodeURIComponent(id)}`).then((r) => r.report),
  create: (body: NewReport) => api<{ report: ApiReport }>('/reports', { method: 'POST', body }).then((r) => r.report),

  /** Upload one photo; send the returned id with the report. */
  async uploadPhoto(photo: PickedPhoto) {
    const form = new FormData();
    const name = photo.fileName || 'photo.jpg';
    if (Platform.OS === 'web') {
      // On web the picker gives a File (or a blob: URI we can read).
      const blob = photo.file ?? (await (await fetch(photo.uri)).blob());
      form.append('file', blob, name);
    } else {
      // The app's fetch is expo/fetch (Expo SDK 58), which cannot send React Native's { uri, name, type }
      // file parts ("Unsupported FormDataPart implementation"). An expo-file-system File is a Blob it can send.
      form.append('file', new DeviceFile(photo.uri) as unknown as Blob);
    }
    return api<{ photo: ReportPhoto }>('/report-photos', { method: 'POST', form }).then((r) => r.photo);
  },
};
