import type { DriverRoute, RouteStop } from '@/api/routes';
import type { MapMarker, StopState } from '@/components/ui/LiveMap';
import type { SharingState } from '@/hooks/useLocationSharing';
import { distanceM, type LatLng } from '@/lib/mapTiles';
import { isOpenStop } from '@/lib/stops';

export function stopState(stop: RouteStop, nextId?: string): StopState {
  if (stop.status === 'COMPLETED') return 'done';
  if (stop.status === 'SKIPPED') return 'exception';
  return stop.id === nextId ? 'next' : 'pending';
}

export function stopMarker(stop: RouteStop, nextId: string | undefined, onPress?: () => void): MapMarker {
  return {
    ...stop.location,
    kind: 'stop',
    state: stopState(stop, nextId),
    text: String(stop.sequence),
    label: `Stop ${stop.sequence}, ${stop.label}`,
    onPress,
  };
}

/** The line through the stops in order, with the stops already done drawn as driven. */
export function stopsPath(stops: RouteStop[]): { points: LatLng[]; doneCount: number } {
  const firstOpen = stops.findIndex(isOpenStop);
  return { points: stops.map((s) => s.location), doneCount: firstOpen < 0 ? stops.length : firstOpen };
}

/**
 * The route's line for the map: the road path from OSRM when the route has one (it follows the
 * streets), otherwise straight lines between the stops. The part up to the last finished stop is
 * drawn as driven: each stop is matched to the nearest path point after the previous stop's.
 */
export function routePath(route: DriverRoute): { points: LatLng[]; doneCount: number } {
  if (route.path.length < 2) return stopsPath(route.stops);
  const points = route.path.map(([latitude, longitude]) => ({ latitude, longitude }));
  const firstOpen = route.stops.findIndex(isOpenStop);
  const doneStops = firstOpen < 0 ? route.stops.length : firstOpen;
  if (doneStops === 0) return { points, doneCount: 0 };
  if (doneStops === route.stops.length) return { points, doneCount: points.length };
  let at = 0;
  for (const stop of route.stops.slice(0, doneStops)) {
    let best = at;
    for (let i = at; i < points.length; i++) {
      if (distanceM(points[i], stop.location) < distanceM(points[best], stop.location)) best = i;
    }
    at = best;
  }
  return { points, doneCount: at + 1 };
}

/** The collector's own position as a map marker, when GPS has a usable fix. */
export function vehicleMarker(sharing: SharingState): MapMarker[] {
  const p = sharing.position;
  return p ? [{ latitude: p.latitude, longitude: p.longitude, accuracyM: p.accuracyM, kind: 'vehicle', label: 'Your vehicle' }] : [];
}
