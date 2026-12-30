import { StyleSheet, Text as NativeText, type TextProps } from 'react-native';

import { colors, displayFont } from '@/theme';

type Kind = 'headline' | 'title' | 'body' | 'label' | 'value' | 'error';

/** `light` is for text on black. */
export function Text({ kind = 'body', light = false, style, ...props }: TextProps & { kind?: Kind; light?: boolean }) {
  const header = kind === 'headline' || kind === 'title';
  return (
    <NativeText
      maxFontSizeMultiplier={kind === 'headline' ? 1.2 : undefined}
      accessibilityRole={header ? 'header' : undefined}
      // Without this, VoiceOver runs the words on both sides of a line break together.
      accessibilityLabel={typeof props.children === 'string' && props.children.includes('\n') ? props.children.replace(/\n/g, ' ') : undefined}
      {...props}
      style={[styles[kind], light && (kind === 'label' || kind === 'body' ? styles.dim : kind === 'error' ? styles.lightError : styles.light), style]}
    />
  );
}

const styles = StyleSheet.create({
  headline: { fontFamily: displayFont, fontSize: 52, lineHeight: 52, color: colors.ink, textTransform: 'uppercase' },
  title: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.ink },
  body: { fontSize: 16, lineHeight: 22, color: colors.soft },
  label: { fontSize: 14, lineHeight: 18, color: colors.soft },
  value: { fontSize: 15, lineHeight: 20, fontWeight: '500', color: colors.ink },
  error: { fontSize: 15, lineHeight: 21, fontWeight: '500', color: colors.error },
  light: { color: colors.white },
  dim: { color: colors.dim },
  lightError: { color: colors.errorOnBlack },
});
