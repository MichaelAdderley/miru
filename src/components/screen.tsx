import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { colors, margin } from '@/theme';

/**
 * A scrolling page that stays usable with large text. Set `typing` on pages with text fields, to make room for the keyboard.
 * Without fields it must stay off: a page underneath also reacts to the keyboard, and its title ends up under the clock.
 */
export function Screen({ children, typing = false }: PropsWithChildren<{ typing?: boolean }>) {
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets={typing}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: margin, gap: 16 },
});
