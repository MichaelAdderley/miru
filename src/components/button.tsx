import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, headingFont, radius } from '@/theme';

type Kind = 'filled' | 'outlined' | 'plain' | 'danger' | 'black' | 'white';

type Props = { label: string; /** A second, smaller line inside the button. Screen readers say it too. */ detail?: string; onPress: () => void; kind?: Kind; busy?: boolean; disabled?: boolean; selected?: boolean; /** What VoiceOver says instead of the label. */ spoken?: string; hint?: string };

const ink: Record<Kind, string> = { filled: '#FFFFFF', outlined: colors.accent, plain: colors.accent, danger: colors.error, black: '#FFFFFF', white: '#000000' };

export function Button({ label, detail, onPress, kind = 'filled', busy = false, disabled = false, selected, spoken = detail ? `${label}. ${detail}` : label, hint }: Props) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={hint}
      accessibilityState={{ disabled: off, busy, selected }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.base, styles[kind], (pressed || disabled) && styles.dim]}>
      {busy ? <ActivityIndicator color={ink[kind]} /> : <Text maxFontSizeMultiplier={2} style={[styles.label, (kind === 'black' || kind === 'white') && styles.system, { color: ink[kind] }]}>{label}</Text>}
      {detail && !busy ? <Text maxFontSizeMultiplier={2} style={[styles.detail, { color: ink[kind] }]}>{detail}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: radius, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: colors.accent },
  outlined: { borderWidth: 1, borderColor: colors.accent },
  // The start screen's two buttons.
  black: { backgroundColor: '#000000', minHeight: 54, borderRadius: 14 },
  white: { backgroundColor: '#FFFFFF', minHeight: 54, borderRadius: 14 },
  plain: {},
  danger: {},
  dim: { opacity: 0.6 },
  label: { fontFamily: headingFont, fontSize: 18, letterSpacing: 0.4, textTransform: 'uppercase', textAlign: 'center' },
  detail: { fontSize: 14, lineHeight: 19, textAlign: 'center' },
  system: { fontFamily: undefined, fontWeight: '600', fontSize: 19, lineHeight: 24, letterSpacing: 0.5, textTransform: 'none' },
});
