import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, sizes } from '@/theme/theme';

type Props = {
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
};

/**
 * Screen container: background #F4F7F3, 20px padding, 16px vertical gap between blocks
 * (Figma "Screen content"). Content fills the phone width and is capped and centred on tablets/web.
 * The tab bar is outside this view, so only the top edge needs a safe-area inset.
 */
export function Screen({ children, scroll = true, refreshing, onRefresh }: Props) {
  const body = <View style={styles.content}>{children}</View>;
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined
          }>
          {body}
        </ScrollView>
      ) : (
        <View style={styles.scroll}>{body}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, padding: sizes.screenPadding, alignItems: 'center' },
  content: { width: '100%', maxWidth: sizes.maxContentWidth, gap: sizes.sectionGap },
});
