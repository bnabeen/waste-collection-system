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

  primary: '#176B47',
  primaryDark: '#103E2C',
  onPrimary: '#FFFFFF',
  onPrimaryDark: '#FFFFFF',
  onPrimaryDarkMuted: '#D4F2DE',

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
  tabItemWidth: 83,
  tabItemHeight: 53,
  liveMapHeight: 260,
  routeMapHeight: 360,
  mapMarker: 18,
  mapStop: 24,
  mapRouteLine: 4,
} as const;

export const fontFamily = {
  regular: 'Inter_400Regular',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

type Variant = Pick<TextStyle, 'fontFamily' | 'fontSize' | 'lineHeight' | 'color' | 'letterSpacing'>;

/** Typography variants, named after where they appear in Figma. */
export const typography = {
  brand: { fontFamily: fontFamily.bold, fontSize: 19, lineHeight: 23, color: colors.text },
  tagline: { fontFamily: fontFamily.semibold, fontSize: 9, lineHeight: 11, color: colors.textMuted, letterSpacing: 0.4 },
  title: { fontFamily: fontFamily.bold, fontSize: 26, lineHeight: 32, color: colors.text },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 18, color: colors.textMuted },
  section: { fontFamily: fontFamily.semibold, fontSize: 17, lineHeight: 21, color: colors.text },
  heroEyebrow: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.onPrimaryDarkMuted },
  heroTitle: { fontFamily: fontFamily.bold, fontSize: 28, lineHeight: 34, color: colors.onPrimaryDark },
  heroBody: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 17, color: colors.onPrimaryDarkMuted },
  cardTitle: { fontFamily: fontFamily.semibold, fontSize: 15, lineHeight: 19, color: colors.text },
  detailTitle: { fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 21, color: colors.text },
  body: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 18, color: colors.text },
  meta: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 17, color: colors.textMuted },
  status: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.primary },
  caption: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  label: { fontFamily: fontFamily.semibold, fontSize: 13, lineHeight: 16, color: colors.text },
  input: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 18, color: colors.text },
  button: { fontFamily: fontFamily.semibold, fontSize: 15, lineHeight: 19, color: colors.onPrimary },
  chip: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.successText },
  tab: { fontFamily: fontFamily.semibold, fontSize: 11, lineHeight: 14, color: colors.textMuted },
  cardHeading: { fontFamily: fontFamily.bold, fontSize: 19, lineHeight: 24, color: colors.text },
  link: { fontFamily: fontFamily.semibold, fontSize: 13, lineHeight: 16, color: colors.primary },
  weekday: { fontFamily: fontFamily.semibold, fontSize: 11, lineHeight: 14, color: colors.textMuted },
  day: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 15, color: colors.text },
  mapLabel: { fontFamily: fontFamily.regular, fontSize: 9, lineHeight: 11, color: colors.textMuted },
} satisfies Record<string, Variant>;

export type TypographyVariant = keyof typeof typography;

export const theme = { colors, spacing, radii, sizes, fontFamily, typography } as const;
export type Theme = typeof theme;
