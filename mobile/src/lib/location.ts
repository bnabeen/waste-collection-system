import * as Location from 'expo-location';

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
    throw new LocationError('Location permission was not given. Allow it in settings, or pick your ward instead.');
  }
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyM: fix.coords.accuracy ?? null };
  } catch {
    throw new LocationError('Could not get your location. Turn on location services and try again.');
  }
}
