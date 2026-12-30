import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors } from '@/theme';

/** One fact: its name on the left, and what it is on the right. With `onPress`, the whole row is a button. */
export function Row({ label, value, onPress, hint }: { label: string; value: string; onPress?: () => void; hint?: string }) {
  const inside = (
    <>
      <Text kind="label">{label}</Text>
      <Text kind="value" style={styles.value}>{value}</Text>
    </>
  );
  if (!onPress) return <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row}>{inside}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={hint} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {inside}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  value: { flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
  pressed: { opacity: 0.5 },
});
