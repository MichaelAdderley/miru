import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, margin } from '@/theme';

/**
 * A scrolling page that stays usable with large text. Set `typing` on pages with text fields, to make room for the keyboard.
 * The clock's space is outside the scrolling part, because making room for the keyboard would otherwise take it away.
 */
export function Screen({ children, typing = false }: PropsWithChildren<{ typing?: boolean }>) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: top }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: margin + bottom }]}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustKeyboardInsets={typing}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: margin, gap: 16 },
});
