import { useNavigation } from 'expo-router';
import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR } from '@/components/tab-bar';
import { colors, corner, DOCK, margin } from '@/theme';

type Props = PropsWithChildren<{
  /** Pulls the card up, to show what is under it. The tabs hide meanwhile. */
  open: boolean;
  onClose: () => void;
  panel: ReactNode;
  /** The buttons under the panel. */
  dock?: ReactNode;
}>;

/** How tall a tab's card is while it's down. What's inside never changes size, so nothing in it moves or loads again. */
export function useCardHeight() {
  return useWindowDimensions().height - DOCK;
}

/** A tab's gray card. It can slide up from the black base, and whatever is on it stays exactly where it was. */
export function RisingCard({ open, onClose, panel, dock, children }: Props) {
  const navigation = useNavigation();
  const { bottom } = useSafeAreaInsets();
  const full = useCardHeight();
  const raised = Math.round((full + DOCK) * 0.49);
  const [height] = useState(() => new Animated.Value(full));

  useEffect(() => {
    navigation.setOptions({ tabBarStyle: open ? { display: 'none' } : TAB_BAR });
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (current) Animated.timing(height, { toValue: open ? raised : full, duration: still ? 0 : 280, useNativeDriver: false }).start();
    });
    return () => {
      current = false;
    };
  }, [open, full, raised, height, navigation]);

  return (
    <View style={styles.page} onAccessibilityEscape={open ? onClose : undefined}>
      {open ? (
        <View style={[styles.under, { top: raised }]}>
          <ScrollView style={styles.fill} contentContainerStyle={[styles.panel, dock ? null : { paddingBottom: bottom + 16 }]} indicatorStyle="white">{panel}</ScrollView>
          {dock}
        </View>
      ) : null}
      <Animated.View style={[styles.card, { height }]}>
        <View style={{ height: full }}>{children}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  fill: { flex: 1 },
  card: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.card, borderBottomLeftRadius: corner, borderBottomRightRadius: corner, borderCurve: 'continuous', overflow: 'hidden' },
  under: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  panel: { paddingHorizontal: margin, paddingTop: 28, paddingBottom: 16, gap: 16 },
});
