import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';

import { colors, fontFamily, radii } from '@/theme/theme';

type Props = { accessibilityLabel?: string };

/**
 * Illustrative route map from the Figma exports (map-base, map-areas, map-roads, map-route),
 * redrawn on a 350×196 canvas. A real map (react-native-maps) replaces this in Stage 4.
 */
export function RouteMap({ accessibilityLabel = 'Route map. Next stop is highlighted in orange.' }: Props) {
  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Svg width="100%" height="100%" viewBox="0 0 350 196" preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={350} height={196} fill={colors.mapLand} />
        <Rect x={8} y={8} width={88} height={60} rx={8} fill={colors.mapArea} />
        <Rect x={232} y={110} width={110} height={74} rx={10} fill={colors.mapArea} />
        <SvgText x={15} y={37} fontSize={9} fontFamily={fontFamily.regular} fill={colors.textMuted}>
          Ward A
        </SvgText>
        <SvgText x={259} y={151} fontSize={9} fontFamily={fontFamily.regular} fill={colors.textMuted}>
          Ward B
        </SvgText>
        {[
          'M-5 69L120 74L200 119L355 84',
          'M88 -11L115 74L150 154L145 199',
          'M245 -11L200 119L260 199',
          'M0 159L150 154L350 169',
        ].map((d) => (
          <Path key={d} d={d} stroke={colors.mapRoad} strokeWidth={12} strokeLinecap="round" fill="none" />
        ))}
        <Path d="M40 71L115 75L200 119L290 99" stroke={colors.primary} strokeWidth={4} strokeLinejoin="round" fill="none" />
        <Circle cx={40} cy={71} r={10} fill={colors.primary} stroke={colors.mapRoad} strokeWidth={3} />
        <Circle cx={200} cy={119} r={10} fill={colors.accent} stroke={colors.mapRoad} strokeWidth={3} />
        <Circle cx={290} cy={99} r={10} fill={colors.primary} stroke={colors.mapRoad} strokeWidth={3} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', aspectRatio: 350 / 196, borderRadius: radii.listCard, overflow: 'hidden' },
});
