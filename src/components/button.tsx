import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, headingFont, radius } from '@/theme';

type Kind = 'filled' | 'outlined' | 'plain' | 'danger' | 'black';

type Props = { label: string; onPress: () => void; kind?: Kind; busy?: boolean; disabled?: boolean; selected?: boolean };

const ink: Record<Kind, string> = { filled: '#FFFFFF', outlined: colors.accent, plain: colors.accent, danger: colors.error, black: '#FFFFFF' };

export function Button({ label, onPress, kind = 'filled', busy = false, disabled = false, selected }: Props) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy, selected }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.base, styles[kind], (pressed || disabled) && styles.dim]}>
      {busy ? <ActivityIndicator color={ink[kind]} /> : <Text maxFontSizeMultiplier={2} style={[styles.label, kind === 'black' && styles.system, { color: ink[kind] }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: radius, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: colors.accent },
  outlined: { borderWidth: 1, borderColor: colors.accent },
  // The start screen's button. It matches Apple's sign-in button next to it.
  black: { backgroundColor: '#000000', minHeight: 54, borderRadius: 14 },
  plain: {},
  danger: {},
  dim: { opacity: 0.6 },
  label: { fontFamily: headingFont, fontSize: 18, letterSpacing: 0.4, textTransform: 'uppercase', textAlign: 'center' },
  system: { fontFamily: undefined, fontWeight: '600', fontSize: 19, lineHeight: 24, letterSpacing: 0.5, textTransform: 'none' },
});
