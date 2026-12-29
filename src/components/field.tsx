import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { colors, radius } from '@/theme';

export function Field(props: TextInputProps & { accessibilityLabel: string }) {
  return <TextInput placeholderTextColor={colors.caption} selectionColor={colors.accent} {...props} style={[styles.field, props.style]} />;
}

const styles = StyleSheet.create({
  field: { minHeight: 52, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: radius, borderCurve: 'continuous', paddingHorizontal: 16, fontSize: 17, color: colors.title },
});
