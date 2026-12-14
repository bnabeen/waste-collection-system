import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

import { trackingApi, type GpsPoint } from '@/api/tracking';
import { watchPosition } from '@/lib/location';

/** S-2 on the phone: high-accuracy mode, a reading every ~5 s or 10 m (native), and readings worse than
 * 30 m dropped before upload (the server checks again and also drops impossible jumps). */
const MAX_ACCURACY_M = 30;
const SEND_EVERY_MS = 10_000;
const MAX_QUEUE = 500; // about 40 minutes offline at one reading every 5 s

export type SharingState = {
  status: 'off' | 'starting' | 'on' | 'error';
  error?: string;
  lastFix?: { accuracyM: number; at: Date };
  /** Latest reading good enough to send (accuracy ≤ 30 m), for the collector's own map. */
  position?: { latitude: number; longitude: number; accuracyM: number };
  sent: number;
  droppedOnPhone: number;
  droppedOnServer: number;
  waiting: number; // readings queued for the next upload
};

const newTripId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/**
 * Shares the collector's location while `active` (the route screen is open). Readings are queued and
 * sent in batches, so a short loss of signal loses nothing. Foreground only: background tracking
 * needs a development build (PROGRESS.md V5 note).
 */
export function useLocationSharing(active: boolean) {
  const [state, setState] = useState<SharingState>({ status: 'off', sent: 0, droppedOnPhone: 0, droppedOnServer: 0, waiting: 0 });
  const queue = useRef<GpsPoint[]>([]);
  const trip = useRef(newTripId());
  const sending = useRef(false);

  const flush = useCallback(async () => {
    if (sending.current || !queue.current.length) return;
    sending.current = true;
    const batch = queue.current.slice(0, 100);
    try {
      const result = await trackingApi.send(batch, trip.current);
      queue.current = queue.current.slice(batch.length);
      const dropped = Object.values(result.rejected).reduce((a, b) => a + (b ?? 0), 0);
      setState((s) => ({ ...s, sent: s.sent + result.accepted, droppedOnServer: s.droppedOnServer + dropped, waiting: queue.current.length }));
    } catch {
      // Keep the readings and try again on the next round (no signal, server busy).
    } finally {
      sending.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let subscription: { remove: () => void } | undefined;
    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (!permission.granted) {
        setState((s) => ({ ...s, status: 'error', error: 'Location permission was not given. Allow location for SafaiRoute in your settings.' }));
        return;
      }
      setState((s) => ({ ...s, status: 'starting', error: undefined }));
      try {
        subscription = await watchPosition(
          (fix) => {
            const accuracyM = fix.accuracy ?? Number.POSITIVE_INFINITY;
            if (accuracyM > MAX_ACCURACY_M) {
              setState((s) => ({ ...s, status: 'on', droppedOnPhone: s.droppedOnPhone + 1, lastFix: { accuracyM, at: new Date(fix.timestamp) } }));
              return;
            }
            queue.current = [
              ...queue.current,
              {
                latitude: fix.latitude,
                longitude: fix.longitude,
                accuracyM,
                speedMps: fix.speed != null && fix.speed >= 0 ? fix.speed : null,
                headingDeg: fix.heading != null && fix.heading >= 0 ? fix.heading : null,
                recordedAt: new Date(fix.timestamp).toISOString(),
              },
            ].slice(-MAX_QUEUE);
            setState((s) => ({
              ...s,
              status: 'on',
              error: undefined,
              lastFix: { accuracyM, at: new Date(fix.timestamp) },
              position: { latitude: fix.latitude, longitude: fix.longitude, accuracyM },
              waiting: queue.current.length,
            }));
          },
          (message) => setState((s) => ({ ...s, error: message })),
        );
        if (cancelled) subscription.remove();
      } catch {
        if (!cancelled) setState((s) => ({ ...s, status: 'error', error: 'Could not start GPS. Turn on location services and try again.' }));
      }
    })();
    const timer = setInterval(flush, SEND_EVERY_MS);
    return () => {
      cancelled = true;
      subscription?.remove();
      clearInterval(timer);
      flush();
      setState((s) => ({ ...s, status: 'off' }));
    };
  }, [active, flush]);

  return state;
}
