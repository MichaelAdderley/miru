import { useState } from 'react';
import { Image, Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { colors } from '@/theme';

export type Spot = [number, number];
type Size = { width: number; height: number };
type Props = { uri: string; label: string; spot: Spot | undefined; onSpot: (spot: Spot | undefined) => void };

/** The photo, where the person can tap the shoe to use. Tapping the mark again takes it away. */
export function ShoePhoto({ uri, label, spot, onSpot }: Props) {
  const [box, setBox] = useState<Size | null>(null);
  const [photo, setPhoto] = useState<Size | null>(null);

  // The photo is fitted inside its box, so there can be empty space beside it or above it.
  const scale = box && photo ? Math.min(box.width / photo.width, box.height / photo.height) : 0;
  const shown = { width: (photo?.width ?? 0) * scale, height: (photo?.height ?? 0) * scale };
  const left = ((box?.width ?? 0) - shown.width) / 2;
  const top = ((box?.height ?? 0) - shown.height) / 2;

  function tap({ nativeEvent: { locationX, locationY } }: GestureResponderEvent) {
    if (!scale) return;
    const at: Spot = [(locationX - left) / shown.width, (locationY - top) / shown.height];
    if (at.some((n) => n < 0 || n > 1)) return;
    const again = spot && Math.hypot((at[0] - spot[0]) * shown.width, (at[1] - spot[1]) * shown.height) < 22;
    onSpot(again ? undefined : at);
  }

  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={spot ? `${label}, one shoe marked` : label}
      accessibilityHint="Tap a shoe to use that one"
      onPress={tap}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setBox(nativeEvent.layout)}
      style={styles.box}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" onLoad={({ nativeEvent }) => setPhoto(nativeEvent.source)} />
      {spot && scale ? (
        <View pointerEvents="none" style={[styles.mark, { left: left + spot[0] * shown.width - 14, top: top + spot[1] * shown.height - 14 }]}>
          <View style={styles.dot} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { height: 320, marginHorizontal: -24, backgroundColor: colors.surface },
  mark: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
});
