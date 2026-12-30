import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, DOCK } from '@/theme';

const ICONS = { fit: require('../../assets/icons/fit.svg'), item: require('../../assets/icons/item.svg'), you: require('../../assets/icons/you.svg') };

export const TAB_BAR = { height: DOCK, paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, backgroundColor: colors.ink } as const;

/** One tab: an icon, with a dot under it when it's open. */
export const TabIcon = ({ name, on }: { name: keyof typeof ICONS; on: boolean }) => (
  <View style={styles.tab}>
    <Image source={ICONS[name]} style={[styles.icon, !on && styles.off]} />
    <View style={[styles.dot, on && styles.on]} />
  </View>
);

const styles = StyleSheet.create({
  tab: { width: 64, height: DOCK, paddingTop: 24, alignItems: 'center', gap: 4 },
  icon: { width: 24, height: 24 },
  off: { opacity: 0.6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  on: { backgroundColor: colors.white },
});
