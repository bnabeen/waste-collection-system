import type { MapMarker, StopState } from '@/components/ui/LiveMap';
import type { SharingState } from '@/hooks/useLocationSharing';
import type { Stop } from '@/mocks/data';

export function stopState(stop: Stop, nextId?: string): StopState {
  if (stop.status === 'collected') return 'done';
  if (stop.status === 'exception') return 'exception';
  return stop.id === nextId ? 'next' : 'pending';
}

export function stopMarker(stop: Stop, nextId: string | undefined, onPress?: () => void): MapMarker {
  return {
    latitude: stop.latitude,
    longitude: stop.longitude,
    kind: 'stop',
    state: stopState(stop, nextId),
    text: String(Number(stop.id)),
    label: `Stop ${stop.id}, ${stop.name}`,
    onPress,
  };
}

/** The collector's own position as a map marker, when GPS has a usable fix. */
export function vehicleMarker(sharing: SharingState): MapMarker[] {
  const p = sharing.position;
  return p ? [{ latitude: p.latitude, longitude: p.longitude, accuracyM: p.accuracyM, kind: 'vehicle', label: 'Your vehicle' }] : [];
}
