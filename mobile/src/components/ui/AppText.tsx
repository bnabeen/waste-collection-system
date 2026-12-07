import { Text, type TextProps } from 'react-native';

import { typography, type TypographyVariant } from '@/theme/theme';

type Props = TextProps & {
  variant?: TypographyVariant;
  color?: string;
};

/** All text in the app goes through this component so Figma typography stays consistent. */
export function AppText({ variant = 'body', color, style, ...rest }: Props) {
  return <Text {...rest} style={[typography[variant], color ? { color } : null, style]} />;
}
