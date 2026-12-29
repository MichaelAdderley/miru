import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors, radius } from '@/theme';

type Props<Value extends string> = {
  /** Shown above the options. Screen readers say it with each option. */
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value | null | undefined;
  onChange: (value: Value) => void;
  /** Puts the label beside the options, to save height. */
  beside?: boolean;
};

/** One choice out of a few. */
export function Choice<Value extends string>({ label, options, value, onChange, beside = false }: Props<Value>) {
  return (
    <View accessibilityRole="radiogroup" style={beside ? styles.beside : styles.group}>
      <Text kind="caption" style={beside && styles.side}>{label}</Text>
      <View style={styles.options}>
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ checked: on }}
              onPress={() => onChange(option.value)}
              style={[styles.option, on && styles.on]}>
              <Text style={on && styles.onText}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  beside: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 },
  side: { minWidth: 52 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: radius, borderCurve: 'continuous', borderWidth: 1, borderColor: colors.controlBorder },
  on: { backgroundColor: colors.accent, borderColor: colors.accent },
  onText: { color: '#FFFFFF' },
});
