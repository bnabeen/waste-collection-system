import { Image } from 'expo-image';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { layout, TILE, type LatLng } from '@/lib/mapTiles';
import { colors, radii, sizes, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

export type StopState = 'done' | 'pending' | 'next' | 'exception';
export type MapMarker = LatLng & {
  kind: 'home' | 'vehicle' | 'stop';
  label: string;
  /** GPS accuracy radius in metres, drawn as a circle around the marker. */
  accuracyM?: number;
  /** Stop markers: their state and the short text inside them (the stop number). */
  state?: StopState;
  text?: string;
  onPress?: () => void;
};
type Props = {
  markers: MapMarker[];
  accessibilityLabel: string;
  /** A line through these points in order; the first `doneCount` points are already driven. */
  path?: { points: LatLng[]; doneCount?: number };
  /** Points the map must show (default: every marker). */
  fit?: LatLng[];
  /** Map height (default sizes.liveMapHeight). */
  height?: number;
};

/**
 * OpenStreetMap's tile servers block requests that do not name the app (they answer with an "Access blocked"
 * 403 image). Browsers send their own User-Agent and Referer, but native image downloads use a generic one,
 * so on phones we identify the app as the tile usage policy asks: https://operations.osmfoundation.org/policies/tiles/
 */
const TILE_HEADERS = Platform.OS === 'web' ? undefined : { 'User-Agent': 'SafaiRoute/1.0 (waste collection app; BCA project)' };
/**
 * Tiles are kept on the phone (memory and disk). Phones that loaded the map before the header was added
 * saved OSM's "Access blocked" image, which OSM marks as valid for 7 days, under the tile's address. A new
 * cache key makes them download the real tile again; change the version if that ever happens again.
 */
const TILE_CACHE = 'osm-v2';

/**
 * A real street map from OpenStreetMap tiles with markers, an accuracy circle and an optional route
 * line. Drawn with plain views (Web Mercator maths in lib/mapTiles), so it works in Expo Go and on the web.
 */
export function LiveMap({ markers, accessibilityLabel, path, fit, height = sizes.liveMapHeight }: Props) {
  const [width, setWidth] = useState(0);
  const frame = fit?.length ? fit : markers;
  const view = width && frame.length ? layout(frame, width, height) : null;

  const segments =
    view && path
      ? path.points.slice(1).map((b, i) => {
          const p = view.place(path.points[i]);
          const q = view.place(b);
          const length = Math.hypot(q.x - p.x, q.y - p.y);
          const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
          return { key: `seg-${i}`, length, angle, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, done: i + 1 < (path.doneCount ?? 0) };
        })
      : [];

  return (
    <View style={[styles.wrap, { height }]} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {view?.tiles.map((t) => (
        <Image key={t.key} source={{ uri: t.url, headers: TILE_HEADERS, cacheKey: `${TILE_CACHE}/${t.key}` }} style={[styles.tile, { left: t.x, top: t.y }]} cachePolicy="memory-disk" />
      ))}
      {segments.map((s) => (
        <View
          key={s.key}
          pointerEvents="none"
          style={[
            styles.segment,
            s.done ? styles.segmentDone : styles.segmentAhead,
            { width: s.length, left: s.x - s.length / 2, top: s.y - sizes.mapRouteLine / 2, transform: [{ rotate: `${s.angle}deg` }] },
          ]}
        />
      ))}
      {view &&
        markers.map((m) => {
          const at = view.place(m);
          const ring = m.accuracyM ? Math.max(sizes.mapMarker, (2 * m.accuracyM) / view.metresPerPixel(m.latitude)) : 0;
          const size = m.kind === 'stop' ? sizes.mapStop : m.kind === 'vehicle' ? sizes.mapVehicle : sizes.mapMarker;
          const truck = m.kind === 'vehicle' ? <Icon name="truck" size={sizes.mapVehicleIcon} color={colors.text} /> : null;
          const markerStyle = [styles.marker, markerLook(m), { width: size, height: size, borderRadius: size / 2, left: at.x - size / 2, top: at.y - size / 2 }];
          return (
            <View key={`${m.kind}-${m.label}`} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
              {ring ? <View pointerEvents="none" style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2, left: at.x - ring / 2, top: at.y - ring / 2 }]} /> : null}
              {m.onPress ? (
                <Pressable style={markerStyle} onPress={m.onPress} accessibilityRole="button" accessibilityLabel={m.label} hitSlop={spacing.sm}>
                  {truck}
                  {m.text ? <AppText variant="tab" style={markerText(m)}>{m.text}</AppText> : null}
                </Pressable>
              ) : (
                <View pointerEvents="none" style={markerStyle}>
                  {truck}
                  {m.text ? <AppText variant="tab" style={markerText(m)}>{m.text}</AppText> : null}
                </View>
              )}
            </View>
          );
        })}
      <View style={styles.attribution} pointerEvents="none">
        <AppText variant="mapLabel">© OpenStreetMap contributors</AppText>
      </View>
    </View>
  );
}

const LEGEND_LABEL: Record<'vehicle' | 'home', string> = { vehicle: 'Truck', home: 'Your home' };

/**
 * Key for the map, drawn with the same marker looks as the map itself (a small truck badge, a green dot),
 * so the two cannot drift apart. Each entry says what the marker is in words, so colour is not the only cue.
 */
export function MapLegend({ kinds }: { kinds: ('vehicle' | 'home')[] }) {
  return (
    <View style={styles.legend} accessible accessibilityLabel={`Map key: ${kinds.map((k) => LEGEND_LABEL[k]).join(', ')}`}>
      {kinds.map((kind) => (
        <View key={kind} style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles[kind]]}>
            {kind === 'vehicle' ? <Icon name="truck" size={sizes.legendIcon} color={colors.text} /> : null}
          </View>
          <AppText variant="meta" color={colors.text}>
            {LEGEND_LABEL[kind]}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function markerLook(m: MapMarker) {
  if (m.kind === 'home') return styles.home;
  if (m.kind === 'vehicle') return styles.vehicle;
  return m.state === 'done' ? styles.stopDone : m.state === 'exception' ? styles.stopException : m.state === 'next' ? styles.stopNext : styles.stopPending;
}

function markerText(m: MapMarker) {
  return m.state === 'done' || m.state === 'exception' ? styles.textOnDark : styles.textOnLight;
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radii.card, overflow: 'hidden', backgroundColor: colors.mapLand, borderWidth: 1, borderColor: colors.border },
  tile: { position: 'absolute', width: TILE, height: TILE },
  segment: { position: 'absolute', height: sizes.mapRouteLine, borderRadius: sizes.mapRouteLine / 2 },
  segmentDone: { backgroundColor: colors.mapRouteDone },
  segmentAhead: { backgroundColor: colors.mapRouteAhead },
  ring: { position: 'absolute', backgroundColor: colors.mapAccuracy },
  marker: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.surface },
  home: { backgroundColor: colors.mapHome },
  vehicle: { backgroundColor: colors.mapVehicle },
  stopDone: { backgroundColor: colors.mapRouteDone, borderWidth: 2 },
  stopPending: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.mapRouteDone },
  stopNext: { backgroundColor: colors.surface, borderColor: colors.accent },
  stopException: { backgroundColor: colors.dangerText, borderWidth: 2 },
  textOnDark: { color: colors.onPrimary },
  textOnLight: { color: colors.text },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  legendSwatch: { width: sizes.legendSwatch, height: sizes.legendSwatch, borderRadius: sizes.legendSwatch / 2, alignItems: 'center', justifyContent: 'center' },
  attribution: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: spacing.xs, backgroundColor: colors.mapAttribution },
});
