import { Image } from 'expo-image';
import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/theme';

type ChipProps = {
  label: string;
  onPress: () => void;
  /** Filled in. Leave it out for a button that isn't a choice. */
  on?: boolean;
  /** One of a group, of which exactly one is on. */
  radio?: boolean;
  /** On the black part of a screen. */
  light?: boolean;
  disabled?: boolean;
  spoken?: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
};

/** A pill, for a size, a choice or a small action. */
export function Chip({ label, onPress, on, radio = false, light = false, disabled = false, spoken = label, hint, style }: ChipProps) {
  const filled = light ? styles.white : styles.black;
  return (
    <Pressable
      accessibilityRole={radio ? 'radio' : 'button'}
      accessibilityLabel={spoken}
      accessibilityHint={hint}
      accessibilityState={radio ? { checked: on, disabled } : { selected: on, disabled }}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, light ? styles.outline : styles.glass, on && filled, (pressed || disabled) && styles.dim, style]}>
      <Text maxFontSizeMultiplier={1.6} style={[styles.label, { color: Boolean(on) !== light ? colors.white : colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

const ICONS = { back: require('../../assets/icons/back.svg'), close: require('../../assets/icons/close.svg') };

/** The round glass buttons at the top of a screen. */
export function Circle({ icon, text, label, onPress, disabled = false }: { icon?: keyof typeof ICONS; text?: string; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.circle, styles.glass, (pressed || disabled) && styles.dim]}>
      {icon ? <Image source={ICONS[icon]} style={styles.icon} /> : <Text maxFontSizeMultiplier={1.3} style={styles.label}>{text}</Text>}
    </Pressable>
  );
}

/** Names a piece of clothing on the 3D view. `on` marks the one the sizes belong to. */
export function Tag({ label, on = false, onPress, hint, style }: { label: string; on?: boolean; onPress: () => void; hint?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} hitSlop={8} onPress={onPress} style={({ pressed }) => [styles.tag, on && styles.black, pressed && styles.dim, style]}>
      <Text maxFontSizeMultiplier={1.6} style={styles.tagText}>{label}</Text>
    </Pressable>
  );
}

/** Choices side by side. Screen readers say `label` with them. */
export const Choices = ({ label, children }: PropsWithChildren<{ label: string }>) => <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>{children}</View>;

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, minWidth: 51, borderRadius: 99, borderWidth: 1, paddingHorizontal: 18, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  glass: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassEdge },
  outline: { borderColor: 'rgba(255,255,255,0.5)' },
  black: { backgroundColor: colors.ink, borderColor: colors.ink },
  white: { backgroundColor: colors.white, borderColor: colors.white },
  dim: { opacity: 0.5 },
  label: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.ink },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 24, height: 24 },
  tag: { minHeight: 28, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: colors.tag, justifyContent: 'center' },
  tagText: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: colors.white },
});
