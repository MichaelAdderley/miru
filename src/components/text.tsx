import { StyleSheet, Text as NativeText, type TextProps } from 'react-native';

import { colors, headingFont } from '@/theme';

type Kind = 'title' | 'heading' | 'body' | 'caption' | 'error';

export function Text({ kind = 'body', style, ...props }: TextProps & { kind?: Kind }) {
  const header = kind === 'title' || kind === 'heading';
  return <NativeText maxFontSizeMultiplier={kind === 'title' ? 1.5 : undefined} accessibilityRole={header ? 'header' : undefined} {...props} style={[styles[kind], style]} />;
}

const styles = StyleSheet.create({
  title: { fontFamily: headingFont, fontSize: 34, color: colors.title, textTransform: 'uppercase' },
  heading: { fontFamily: headingFont, fontSize: 20, color: colors.title, textTransform: 'uppercase' },
  body: { fontSize: 17, lineHeight: 24, color: colors.body },
  caption: { fontSize: 14, lineHeight: 20, color: colors.caption },
  error: { fontSize: 15, lineHeight: 21, color: colors.error },
});
