import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Chip, Choices } from '@/components/chip';
import { Message } from '@/components/page';
import { Text } from '@/components/text';
import { compareSizes, STYLE_ONLY, type AreaResult, type Chart, type Comparison, type Measurement, type Preference } from '@/lib/fit';
import { spoken } from '@/lib/outfit';
import { displayFont } from '@/theme';

type Props = {
  /** From the chart of bodies each size is meant for. The only thing a size can be suggested from. */
  result: Comparison;
  /** The finished garment. Shows room and length, and never picks a size. */
  garment: Chart | null;
  wearer: Measurement[];
  /** Whose measurements these are, when they aren't the user's own. */
  person?: string;
  onPreference: (preference: Preference) => void;
  sizes: string[];
  /** The size on the 3D model. */
  selected: string;
  onSize: (size: string) => void;
};

/** Which size the numbers point to, and why. It never changes the 3D view by itself, and nothing here depends on seeing it. */
export function SizeComparison({ result, garment, wearer, person, onPreference, sizes, selected, onSize }: Props) {
  const room = useMemo(() => compareSizes({ chart: garment, wearer }), [garment, wearer]);
  const { why, asked } = result.preference;
  const big = useWindowDimensions().fontScale > 1.3;
  const large = result.sizes.length === 1 && result.sizes[0].length === 1;

  return (
    <>
      {result.areas.length ? (
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${result.headline}${result.sizes.length ? `: ${result.sizes.join(' or ')}` : ''}. ${result.why}`} style={[styles.result, big && styles.stacked]}>
          <Text light maxFontSizeMultiplier={1} style={[styles.size, !large && result.sizes.length > 0 && styles.smaller]}>{result.sizes.join('/') || '?'}</Text>
          <View style={[styles.reason, big && styles.whole]}>
            <Text kind="label" light>{result.headline}</Text>
            <Text light style={[styles.why, result.why.length > 70 && styles.long]}>{result.why}</Text>
          </View>
        </View>
      ) : (
        <Message light title={'Not enough\ndata.'}><Text light>{STYLE_ONLY} {result.why}</Text></Message>
      )}

      {result.areas.length ? <Areas areas={result.areas} sizes={sizes} selected={selected} onSize={onSize} /> : null}

      <View style={styles.tie}>
        <Text kind="label" light>If two sizes tie</Text>
        <View accessibilityRole="toolbar" style={styles.pills}>
          {(['closer', 'roomier'] as const).map((item) => (
            <Chip key={item} light on={asked === item} label={item === 'closer' ? 'Closer' : 'Roomier'} spoken={`Prefer a ${item} fit`} hint={asked === item ? 'Tap again for no preference' : undefined} onPress={() => onPreference(asked === item ? null : item)} />
          ))}
        </View>
      </View>
      {why && !result.why.includes(why) ? <Text kind="label" light>{why}</Text> : null}
      {result.areas.length ? <Text kind="label" light>{person ? `${result.basis} ${person}` : result.basis}</Text> : null}

      {room.areas.length ? (
        <View style={styles.garment}>
          <Text kind="title" light>The shirt itself</Text>
          <Text kind="label" light>{room.basis} They describe the garment, not a body.</Text>
          <Areas areas={room.areas} sizes={sizes} selected={selected} />
        </View>
      ) : null}
    </>
  );
}

/** One line for each measured place: yours, then each size. A size that matches is bold. */
function Areas({ areas, sizes, selected, onSize }: { areas: AreaResult[]; sizes: string[]; selected: string; onSize?: (size: string) => void }) {
  // With large text the name goes on its own line, to leave room for the numbers.
  const stacked = useWindowDimensions().fontScale > 1.3;
  const name = stacked ? styles.wide : styles.name;
  return (
    <View>
      {onSize ? (
        <View style={[styles.row, styles.head]}>
          {stacked ? null : <View style={styles.name} />}
          <Text kind="label" light style={[styles.cell, styles.you]}>You</Text>
          <View style={{ flex: sizes.length }}>
            <Choices label="Size on the mannequin">
              {sizes.map((size) => <Chip key={size} light radio on={size === selected} label={size} spoken={`Size ${size}`} onPress={() => onSize(size)} style={styles.pick} />)}
            </Choices>
          </View>
        </View>
      ) : null}
      {areas.map((area) => (
        <View key={area.label} accessible accessibilityLabel={spoken(area)} style={styles.line}>
          <View style={[styles.row, stacked && styles.wrap]}>
            <Text kind="label" light style={name}>{area.label}</Text>
            <Text kind="value" light style={styles.cell}>{area.user ?? '–'}</Text>
            {area.source.map(({ size, text }) => <Text key={size} kind="value" light style={[styles.cell, area.sizes.includes(size) ? styles.match : styles.other]}>{text}</Text>)}
          </View>
          {area.result === 'fits' ? null : <Text kind="label" light>{area.explanation}</Text>}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  result: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  // Large text needs the whole width.
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  whole: { flex: 0 },
  size: { fontFamily: displayFont, fontSize: 136, lineHeight: 136, color: '#FFFFFF' },
  smaller: { fontSize: 68, lineHeight: 72 },
  reason: { flex: 1, gap: 6 },
  why: { fontSize: 20, lineHeight: 25, fontWeight: '500', color: '#FFFFFF' },
  long: { fontSize: 16, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexWrap: 'wrap' },
  head: { alignItems: 'flex-end', paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#FFFFFF' },
  line: { minHeight: 38, paddingVertical: 9, gap: 4, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: '#333333' },
  name: { flex: 1 },
  wide: { width: '100%' },
  cell: { flex: 1, textAlign: 'center' },
  you: { paddingBottom: 8 },
  pick: { flex: 1 },
  match: { fontWeight: '700' },
  other: { fontWeight: '400', color: 'rgba(255,255,255,0.72)' },
  tie: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  garment: { gap: 6, paddingTop: 12 },
});
