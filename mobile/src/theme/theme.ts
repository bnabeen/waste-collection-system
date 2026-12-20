/**
 * SafaiRoute design tokens.
 * Values are taken from the Figma file "Smart Waste Collection System — UI/UX"
 * (frames Resident / Home 1:122, Collector / Today 1:461, Resident / Report issue 1:233,
 * Collector / Stop details 1:572 and symbols 1:2, 1:4, 1:6, 1:10).
 * Screens must use these tokens only — no hard-coded colours or sizes.
 */
import type { TextStyle } from 'react-native';

export const colors = {
  background: '#F4F7F3',
  surface: '#FFFFFF',
  border: '#DCE6DE',
  /** Edges of text boxes and pickers: 3:1 against white, so a field's outline is visible (WCAG 1.4.11). */
  fieldBorder: '#738A7F',

  primary: '#176B47',
  primaryDark: '#103E2C',
  onPrimary: '#FFFFFF',
  onPrimaryDark: '#FFFFFF',
  onPrimaryDarkMuted: '#D4F2DE',
  heroTrack: 'rgba(255, 255, 255, 0.22)',
  pressedSurface: '#EEF5EF',

  text: '#142D23',
  textMuted: '#50675C',

  successBg: '#E2F1E5',
  successText: '#176B47',
  warningBg: '#FFF0D3',
  warningText: '#76500C',
  accent: '#E6A23C', // current-stop marker, "stops remaining"
  infoBg: '#E5EFFA',
  infoText: '#205680',

  // Not present in Figma — added for error/exception states (contrast ≥ 4.5:1).
  dangerBg: '#FCE8E6',
  dangerText: '#A3271B',

  skeleton: '#E6EDE7',
  overlay: 'rgba(20, 45, 35, 0.4)',
  shadow: 'rgba(20, 45, 35, 0.25)',

  // Illustrative route map (Figma map-base / map-areas / map-roads).
  mapLand: '#E3EBDD',
  mapArea: '#D4E2CF',
  mapRoad: '#FFFFFF',
  // Live vehicle map (OpenStreetMap tiles): vehicle marker, its GPS accuracy circle, home marker.
  mapVehicle: '#E6A23C',
  mapAccuracy: 'rgba(230, 162, 60, 0.18)',
  mapHome: '#176B47',
  mapAttribution: 'rgba(255, 255, 255, 0.85)',
  // Collector route on the live map: driven part, part still to drive.
  mapRouteDone: '#176B47',
  mapRouteAhead: 'rgba(23, 107, 71, 0.45)',
  // Calendar day cell (Resident / Schedule).
  dayCell: '#EEF2EE',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20, // screen padding
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  chip: 8,
  input: 10,
  button: 12,
  listCard: 12,
  logo: 12,
  card: 16,
  pill: 999,
} as const;

export const sizes = {
  frameWidth: 390,
  contentWidth: 350,
  maxContentWidth: 480,
  screenPadding: 20,
  sectionGap: 16,
  buttonHeight: 52,
  inputHeight: 50,
  logoTile: 44,
  icon: 24,
  minTouch: 44,
  /** Filter chip: visibly 36 tall, with hitSlop making the touch area 48 (Material minimum). */
  chipHeight: 36,
  chipHitSlop: 6,
  tabItemWidth: 83,
  tabItemHeight: 53,
  liveMapHeight: 260,
  routeMapHeight: 360,
  /** Route screen: the map under the next-stop card, shorter so the card and list stay in view. */
  routeMapCompactHeight: 220,
  /** Next-stop card: a thicker green outline marks the one stop to act on. */
  nextStopBorder: 2,
  mapMarker: 18,
  mapStop: 24,
  /** Vehicle marker: a round badge with a truck icon, larger than stops so it stands out. */
  mapVehicle: 34,
  mapVehicleIcon: 20,
  /** Map key (legend) below the map: marker swatch and the truck inside it. */
  legendSwatch: 24,
  legendIcon: 14,
  mapRouteLine: 4,
  /** In-app notification banner: lift above the screen (Android elevation, iOS shadow radius). */
  bannerElevation: 8,
  bannerShadowRadius: 12,
  /** Subtle lift for HeroCard on light backgrounds. */
  heroElevation: 3,
  heroShadowRadius: 8,
  progressBarHeight: 6,
} as const;

/** Pressed and disabled looks shared by every tappable element (feedback within 100 ms, no layout shift). */
export const states = {
  pressedOpacity: 0.85,
  disabledOpacity: 0.5,
} as const;

export const fontFamily = {
  regular: 'Inter_400Regular',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

type Variant = Pick<TextStyle, 'fontFamily' | 'fontSize' | 'lineHeight' | 'color' | 'letterSpacing'>;

/**
 * Typography variants, named after where they appear in Figma. Reading text is at least 16 (body, input)
 * and nothing is below 11, so text stays readable for older residents and in bright sunlight.
 */
export const typography = {
  brand: { fontFamily: fontFamily.bold, fontSize: 19, lineHeight: 23, color: colors.text },
  tagline: { fontFamily: fontFamily.semibold, fontSize: 11, lineHeight: 14, color: colors.textMuted, letterSpacing: 0.4 },
  title: { fontFamily: fontFamily.bold, fontSize: 26, lineHeight: 32, color: colors.text },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  section: { fontFamily: fontFamily.semibold, fontSize: 17, lineHeight: 21, color: colors.text },
  heroEyebrow: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.onPrimaryDarkMuted },
  heroTitle: { fontFamily: fontFamily.bold, fontSize: 28, lineHeight: 34, color: colors.onPrimaryDark },
  heroBody: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20, color: colors.onPrimaryDarkMuted },
  cardTitle: { fontFamily: fontFamily.semibold, fontSize: 15, lineHeight: 19, color: colors.text },
  detailTitle: { fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 21, color: colors.text },
  body: { fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 24, color: colors.text },
  meta: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  status: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.primary },
  caption: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  label: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 18, color: colors.text },
  input: { fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 22, color: colors.text },
  button: { fontFamily: fontFamily.semibold, fontSize: 16, lineHeight: 20, color: colors.onPrimary },
  chip: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.successText },
  tab: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.textMuted },
  cardHeading: { fontFamily: fontFamily.bold, fontSize: 19, lineHeight: 24, color: colors.text },
  link: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 18, color: colors.primary },
  weekday: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.textMuted },
  day: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.text },
  mapLabel: { fontFamily: fontFamily.regular, fontSize: 11, lineHeight: 14, color: colors.textMuted },
} satisfies Record<string, Variant>;

export type TypographyVariant = keyof typeof typography;

export const theme = { colors, spacing, radii, sizes, fontFamily, typography } as const;
export type Theme = typeof theme;
