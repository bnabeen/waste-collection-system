import { View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors, sizes } from '@/theme/theme';

/**
 * Icon paths copied from the Figma icon components (Icon / Home, Schedule, Report, Profile,
 * Today, Route, History, Brand). Active and default variants in Figma differ only in stroke
 * colour, so one path set is kept and coloured at render time.
 * Original SVG exports are in assets/figma/.
 */
const paths = {
  brand: [
    'M14 6L11 2L8 6M11 2V8M17 15L22 14L20 9M22 14L16 11M4 17L3 22H8M3 22L7 16',
    'M8 7L5 12M16 6L19 10M10 20H15',
  ],
  home: [
    'M3 10L12 3L21 10V20C21 20.2652 20.8946 20.5196 20.7071 20.7071C20.5196 20.8946 20.2652 21 20 21H15V14H9V21H4C3.73478 21 3.48043 20.8946 3.29289 20.7071C3.10536 20.5196 3 20.2652 3 20V10Z',
  ],
  schedule: [
    'M5 4H19C20.1046 4 21 4.89543 21 6V20C21 21.1046 20.1046 22 19 22H5C3.89543 22 3 21.1046 3 20V6C3 4.89543 3.89543 4 5 4Z',
    'M16 2V6M8 2V6M3 10H21',
  ],
  report: [
    'M21 11.5C21.0034 12.8199 20.6951 14.1219 20.1 15.3C19.3944 16.7117 18.3098 17.8992 16.9674 18.7293C15.6251 19.5594 14.0782 19.9994 12.5 20C11.1801 20.0034 9.87812 19.6951 8.7 19.1L3 21L4.9 15.3C4.30493 14.1219 3.99656 12.8199 4 11.5C4.00061 9.92176 4.44061 8.37485 5.27072 7.03255C6.10083 5.69025 7.28825 4.60557 8.7 3.9C9.87812 3.30493 11.1801 2.99656 12.5 3H13C15.0843 3.11499 17.053 3.99476 18.5291 5.47086C20.0052 6.94696 20.885 8.91565 21 11V11.5Z',
  ],
  profile: [
    'M16 8C16 10.2091 14.2091 12 12 12C9.79086 12 8 10.2091 8 8C8 5.79086 9.79086 4 12 4C14.2091 4 16 5.79086 16 8Z',
    'M20 21V19C20 17.4087 19.3679 15.8826 18.2426 14.7574C17.1174 13.6321 15.5913 13 14 13H10C8.4087 13 6.88258 13.6321 5.75736 14.7574C4.63214 15.8826 4 17.4087 4 19V21',
  ],
  today: [
    'M7 4H17C18.1046 4 19 4.89543 19 6V20C19 21.1046 18.1046 22 17 22H7C5.89543 22 5 21.1046 5 20V6C5 4.89543 5.89543 4 7 4Z',
    'M10 2H14C14.5523 2 15 2.44772 15 3V5C15 5.55228 14.5523 6 14 6H10C9.44772 6 9 5.55228 9 5V3C9 2.44772 9.44772 2 10 2Z',
    'M9 14L11 16L15 12',
  ],
  route: [
    'M8 18C8 19.1046 7.10457 20 6 20C4.89543 20 4 19.1046 4 18C4 16.8954 4.89543 16 6 16C7.10457 16 8 16.8954 8 18Z',
    'M9 18H15.5C16.6935 18 17.8381 17.5259 18.682 16.682C19.5259 15.8381 20 14.6935 20 13.5C20 12.3065 19.5259 11.1619 18.682 10.318C17.8381 9.47411 16.6935 9 15.5 9H10C9.46957 9 8.96086 8.78929 8.58579 8.41421C8.21071 8.03914 8 7.53043 8 7C8 6.46957 8.21071 5.96086 8.58579 5.58579C8.96086 5.21071 9.46957 5 10 5H15',
    'M20 5C20 6.10457 19.1046 7 18 7C16.8954 7 16 6.10457 16 5C16 3.89543 16.8954 3 18 3C19.1046 3 20 3.89543 20 5Z',
  ],
  history: [
    'M6 18.7C7.53622 20.074 9.4975 20.8792 11.556 20.9808C13.6146 21.0825 15.6457 20.4745 17.3098 19.2586C18.9739 18.0426 20.1703 16.2923 20.6989 14.3002C21.2276 12.3081 21.0564 10.1949 20.2142 8.31381C19.3719 6.43272 17.9095 4.89771 16.0714 3.96534C14.2333 3.03298 12.1308 2.75974 10.1155 3.1913C8.10012 3.62287 6.29394 4.73308 4.99882 6.33639C3.70715 7.93544 3.00187 9.92833 3 11.9836C2.99999 11.989 2.99999 11.9945 3 12H12M3 11.9836V3M12 12V7M12 12L15 14',
  ],
  // Not in Figma — simple line icons in the same 24px / 1.8 stroke style for UI states.
  camera: [
    'M4 8H7L9 5H15L17 8H20C20.5523 8 21 8.44772 21 9V19C21 19.5523 20.5523 20 20 20H4C3.44772 20 3 19.5523 3 19V9C3 8.44772 3.44772 8 4 8Z',
    'M15.5 13.5C15.5 15.433 13.933 17 12 17C10.067 17 8.5 15.433 8.5 13.5C8.5 11.567 10.067 10 12 10C13.933 10 15.5 11.567 15.5 13.5Z',
  ],
  alert: ['M12 8V13M12 16.5V16.6', 'M10.3 3.9L2.4 17.6C1.6 19 2.6 20.7 4.2 20.7H19.8C21.4 20.7 22.4 19 21.6 17.6L13.7 3.9C12.9 2.5 11.1 2.5 10.3 3.9Z'],
  inbox: ['M3 13L5.5 5.5C5.8 4.6 6.6 4 7.5 4H16.5C17.4 4 18.2 4.6 18.5 5.5L21 13V19C21 19.5523 20.5523 20 20 20H4C3.44772 20 3 19.5523 3 19V13Z', 'M3 13H8L9.5 15.5H14.5L16 13H21'],
  chevronRight: ['M9 5L16 12L9 19'],
  truck: ['M3 6H14V16H3V6Z', 'M14 9H18L21 12V16H14', 'M8.5 17.5C8.5 18.6046 7.60457 19.5 6.5 19.5C5.39543 19.5 4.5 18.6046 4.5 17.5C4.5 16.3954 5.39543 15.5 6.5 15.5C7.60457 15.5 8.5 16.3954 8.5 17.5Z', 'M19.5 17.5C19.5 18.6046 18.6046 19.5 17.5 19.5C16.3954 19.5 15.5 18.6046 15.5 17.5C15.5 16.3954 16.3954 15.5 17.5 15.5C18.6046 15.5 19.5 16.3954 19.5 17.5Z'],
} as const;

export type IconName = keyof typeof paths;

type Props = {
  name: IconName;
  size?: number;
  color?: ColorValue;
  /** Accessibility label; omit for decorative icons. */
  label?: string;
};

export function Icon({ name, size = sizes.icon, color = colors.textMuted, label }: Props) {
  // Accessibility props live on the wrapping View: react-native-svg forwards unknown props to the DOM on web.
  return (
    <View
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        {paths[name].map((d) => (
          <Path key={d} d={d} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
    </View>
  );
}
