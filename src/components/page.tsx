import type { PropsWithChildren, ReactNode, Ref } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text as NativeText, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { colors, corner, DOCK, margin } from '@/theme';

type Action = { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; danger?: boolean };

/** The black strip with a screen's buttons: the next step in white on the right, and another way as plain text on the left. */
export function Dock({ main, second }: { main?: Action; second?: Action }) {
  return (
    <View style={styles.dock}>
      {second ? (
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: second.disabled }} disabled={second.disabled} onPress={second.onPress} style={({ pressed }) => [styles.second, (pressed || second.disabled) && styles.dim]}>
          <NativeText maxFontSizeMultiplier={1.4} style={[styles.secondText, second.danger && styles.danger]}>{second.label}</NativeText>
        </Pressable>
      ) : <View />}
      {main ? (
        <Pressable accessibilityRole="button" accessibilityLabel={main.label} accessibilityState={{ busy: main.busy, disabled: main.busy || main.disabled }} disabled={main.busy || main.disabled} onPress={main.onPress} style={({ pressed }) => [styles.main, (pressed || main.disabled) && styles.dim]}>
          {main.busy ? <ActivityIndicator color={colors.ink} /> : <NativeText maxFontSizeMultiplier={1.4} style={styles.mainText}>{main.label}</NativeText>}
        </Pressable>
      ) : null}
    </View>
  );
}

type PageProps = PropsWithChildren<{
  /** Stays at the top while the rest scrolls. */
  header?: ReactNode;
  /** Stays just above the dock, such as an error. */
  notice?: ReactNode;
  main?: Action;
  second?: Action;
  /** On pages with text fields, to make room for the keyboard. */
  typing?: boolean;
  /** Puts the words at the bottom of the card, as most of the design's pages do. */
  low?: boolean;
  scroller?: Ref<ScrollViewInstance>;
}>;

/** How far below the clock a page with a `header` starts. */
export const HEADER = 60;

/** A gray card on a black base. It scrolls when large text needs more room. */
export function Page({ children, header, notice, main, second, typing = false, low = false, scroller }: PageProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <ScrollView
          ref={scroller}
          contentContainerStyle={[styles.content, low && styles.low, { paddingTop: top + (header ? HEADER : 8) }]}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustKeyboardInsets={typing}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {header ? <View style={[styles.header, { paddingTop: top + 8 }]}>{header}</View> : null}
        {notice ? <View style={styles.notice}>{notice}</View> : null}
      </View>
      <Dock main={main} second={second} />
    </View>
  );
}

/** A big headline with a sentence or two under it. */
export const Message = ({ title, light, children }: PropsWithChildren<{ title: string; light?: boolean }>) => (
  <View style={styles.message}>
    <Text kind="headline" light={light}>{title}</Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  card: { flex: 1, backgroundColor: colors.card, borderBottomLeftRadius: corner, borderBottomRightRadius: corner, borderCurve: 'continuous', overflow: 'hidden' },
  content: { flexGrow: 1, paddingHorizontal: margin, paddingBottom: 24 },
  low: { justifyContent: 'flex-end' },
  header: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: margin, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4, backgroundColor: colors.card },
  notice: { paddingHorizontal: margin, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  message: { gap: 14 },
  dock: { minHeight: DOCK, paddingLeft: 24, paddingRight: margin, paddingTop: 14, paddingBottom: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, backgroundColor: colors.ink },
  second: { minHeight: 44, flexShrink: 1, justifyContent: 'center' },
  secondText: { fontSize: 16, lineHeight: 20, fontWeight: '500', color: colors.dim },
  danger: { color: colors.errorOnBlack, fontWeight: '600' },
  main: { minHeight: 44, minWidth: 96, borderRadius: 99, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  mainText: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.ink },
  dim: { opacity: 0.45 },
});
