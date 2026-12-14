import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { layout, TILE, type LatLng } from '@/lib/mapTiles';
import { colors, radii, sizes, spacing } from '@/theme/theme';

import { AppText } from './AppText';

type Marker = LatLng & { kind: 'home' | 'vehicle'; accuracyM?: number; label: string };
type Props = { markers: Marker[]; accessibilityLabel: string };

/**
 * A street map from OpenStreetMap tiles with home and vehicle markers. Drawn with plain views, so it
 * works in Expo Go and on the web; the vehicle's GPS accuracy is shown as a circle around it.
 */
export function LiveMap({ markers, accessibilityLabel }: Props) {
  const [width, setWidth] = useState(0);
  const height = sizes.liveMapHeight;
  const view = width && markers.length ? layout(markers, width, height) : null;

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
    >
      {view?.tiles.map((t) => (
        <Image key={t.key} source={{ uri: t.url }} style={[styles.tile, { left: t.x, top: t.y }]} cachePolicy="memory-disk" transition={150} />
      ))}
      {view &&
        markers.map((m) => {
          const at = view.place(m);
          const ring = m.accuracyM ? Math.max(sizes.mapMarker, (2 * m.accuracyM) / view.metresPerPixel(m.latitude)) : 0;
          return (
            <View key={`${m.kind}-${m.label}`} pointerEvents="none">
              {ring ? <View style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2, left: at.x - ring / 2, top: at.y - ring / 2 }]} /> : null}
              <View
                style={[
                  styles.marker,
                  m.kind === 'home' ? styles.home : styles.vehicle,
                  { left: at.x - sizes.mapMarker / 2, top: at.y - sizes.mapMarker / 2 },
                ]}
              />
            </View>
          );
        })}
      <View style={styles.attribution} pointerEvents="none">
        <AppText variant="caption">© OpenStreetMap contributors</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: sizes.liveMapHeight, borderRadius: radii.card, overflow: 'hidden', backgroundColor: colors.mapLand, borderWidth: 1, borderColor: colors.border },
  tile: { position: 'absolute', width: TILE, height: TILE },
  ring: { position: 'absolute', backgroundColor: colors.mapAccuracy },
  marker: { position: 'absolute', width: sizes.mapMarker, height: sizes.mapMarker, borderRadius: sizes.mapMarker / 2, borderWidth: 3, borderColor: colors.surface },
  home: { backgroundColor: colors.mapHome },
  vehicle: { backgroundColor: colors.mapVehicle },
  attribution: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: spacing.xs, backgroundColor: colors.mapAttribution },
});
