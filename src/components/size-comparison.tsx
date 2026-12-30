import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Choice } from '@/components/choice';
import { Text } from '@/components/text';
import { compareSizes, type AreaResult, type Chart, type Measurement, type Preference } from '@/lib/fit';
import { outcome, spoken } from '@/lib/outfit';
import { colors } from '@/theme';

const PREFERENCES = [{ value: 'none', label: 'None' }, { value: 'closer', label: 'Closer' }, { value: 'roomier', label: 'Roomier' }] as const;

type Props = {
  /** The body each size is meant for. The only thing a size can be suggested from. */
  body: Chart | null;
  /** The finished garment. Shows room and length, and never picks a size. */
  garment: Chart | null;
  wearer: Measurement[];
  /** Whose measurements these are, when they aren't the user's own. */
  person?: string;
  preference: Preference;
  onPreference: (preference: Preference) => void;
  /** The size on the 3D model, shown in bold. */
  selected: string;
};

/** Which size the numbers point to, and why. It never changes the 3D view, and nothing here depends on seeing it. */
export function SizeComparison({ body, garment, wearer, person, preference, onPreference, selected }: Props) {
  const result = useMemo(() => compareSizes({ chart: body, wearer, preference }), [body, wearer, preference]);
  const room = useMemo(() => compareSizes({ chart: garment, wearer }), [garment, wearer]);
  const { why } = result.preference;

  return (
    <View style={styles.panel}>
      <View accessible accessibilityLiveRegion="polite" style={styles.result}>
        <Text kind="heading">{result.headline}{result.sizes.length ? `: ${result.sizes.join(' or ')}` : ''}</Text>
        <Text style={styles.why}>{result.why}</Text>
        {why && !result.why.includes(why) ? <Text kind="caption">{why}</Text> : null}
        <Text kind="caption">{person ? `${result.basis} ${person}` : result.basis}</Text>
      </View>
      <Choice label="Preferred fit" beside options={PREFERENCES} value={preference ?? 'none'} onChange={(value) => onPreference(value === 'none' ? null : value)} />
      {result.areas.length ? <Areas title="Size chart (body)" areas={result.areas} selected={selected} /> : null}
      {room.areas.length ? <Areas title="Garment measurements" note={`${room.basis} They describe the garment, not a body.`} areas={room.areas} selected={selected} /> : null}
    </View>
  );
}

function Areas({ title, note, areas, selected }: { title: string; note?: string; areas: AreaResult[]; selected: string }) {
  return (
    <View style={styles.areas}>
      <View>
        <Text accessibilityRole="header" style={styles.strong}>{title}</Text>
        {note ? <Text kind="caption">{note}</Text> : null}
      </View>
      {areas.map((area) => (
        <View key={area.label} accessible accessibilityLabel={spoken(area)} style={styles.area}>
          <View style={styles.row}>
            <Text>{area.label}</Text>
            {outcome(area) ? <Text style={styles.strong}>{outcome(area)}</Text> : null}
          </View>
          <View style={styles.row}>
            {area.user ? <Text kind="caption">You: {area.user}</Text> : null}
            {area.source.map(({ size, text }) => <Text key={size} kind="caption" style={size === selected && styles.strong}>{size}: {text}</Text>)}
          </View>
          <Text kind="caption">{area.explanation}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 16 },
  result: { gap: 4 },
  why: { color: colors.title },
  areas: { gap: 8 },
  area: { gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  strong: { color: colors.title, fontWeight: '700' },
});
