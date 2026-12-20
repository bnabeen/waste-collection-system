import * as Location from 'expo-location';
import { Platform } from 'react-native';

import type { LatLng } from '@/api/auth';

export type Fix = LatLng & { accuracyM: number | null };

export class LocationError extends Error {}

/**
 * One GPS fix while the app is open (foreground permission only). Works on web through the
 * browser's geolocation, which needs localhost or HTTPS.
 */
export async function currentPosition(): Promise<Fix> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new LocationError('Location permission was not given. Allow location for SafaiRoute in your settings.');
  }
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyM: fix.coords.accuracy ?? null };
  } catch {
    throw new LocationError('Could not get your location. Turn on location services and try again.');
  }
}

/** Ask for a position directly when the watch has been quiet this long. */
const HEARTBEAT_MS = 15_000;

export type WatchFix = { latitude: number; longitude: number; accuracy: number | null; speed: number | null; heading: number | null; timestamp: number };

/**
 * Continuous high-accuracy GPS readings. Native uses expo-location. On web the browser API is used
 * directly: expo-location 58.0.x on web emits readings under the browser's watch id but registers
 * the callback under its own counter, and stops the watch when the two differ.
 */
export async function watchPosition(onFix: (fix: WatchFix) => void, onError: (message: string) => void): Promise<{ remove: () => void }> {
  // Phones and browsers report a new position mainly when it changes, so a parked truck (or a collector
  // standing at a stop) could go silent and drop off the Live map after 10 minutes. If nothing has come
  // for HEARTBEAT_MS, ask for the current position directly.
  let lastFixAt = Date.now();
  const emit = (fix: WatchFix) => { lastFixAt = Date.now(); onFix(fix); };
  const heartbeat = (ask: () => void) => setInterval(() => { if (Date.now() - lastFixAt >= HEARTBEAT_MS) ask(); }, HEARTBEAT_MS);

  if (Platform.OS === 'web') {
    if (!('geolocation' in navigator)) throw new LocationError('This browser cannot share location.');
    const toFix = (p: GeolocationPosition): WatchFix => ({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, timestamp: p.timestamp });
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 };
    const id = navigator.geolocation.watchPosition(
      (p) => emit(toFix(p)),
      (e) => onError(e.code === e.PERMISSION_DENIED ? 'Location permission was not given. Allow location for this site.' : 'GPS signal lost. Waiting for a new fix.'),
      options,
    );
    const timer = heartbeat(() => navigator.geolocation.getCurrentPosition((p) => emit(toFix(p)), () => undefined, options));
    return { remove: () => { navigator.geolocation.clearWatch(id); clearInterval(timer); } };
  }
  // distanceInterval 0: a reading every ~5 s even when not moving (with 10 m, a still phone sent almost nothing).
  const toFix = (p: Location.LocationObject): WatchFix => ({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, timestamp: p.timestamp });
  const subscription = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 5000, distanceInterval: 0 },
    (p) => emit(toFix(p)),
  );
  const timer = heartbeat(() => {
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then((p) => emit(toFix(p))).catch(() => undefined);
  });
  return { remove: () => { subscription.remove(); clearInterval(timer); } };
}
