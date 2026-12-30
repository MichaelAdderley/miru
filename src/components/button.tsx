import { Pressable, StyleSheet, Text } from 'react-native';

type Props = { label: string; onPress: () => void; kind?: 'black' | 'white'; /** What VoiceOver says instead of the label. */ spoken?: string };

/** The start screen's wide buttons. Other screens use a Dock or a Chip. */
export function Button({ label, onPress, kind = 'black', spoken = label }: Props) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={({ pressed }) => [styles.base, styles[kind], pressed && styles.dim]}>
      <Text maxFontSizeMultiplier={2} style={[styles.label, { color: kind === 'black' ? '#FFFFFF' : '#000000' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 54, borderRadius: 14, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  black: { backgroundColor: '#000000' },
  white: { backgroundColor: '#FFFFFF' },
  dim: { opacity: 0.6 },
  label: { fontWeight: '600', fontSize: 19, lineHeight: 24, letterSpacing: 0.5, textAlign: 'center' },
});
