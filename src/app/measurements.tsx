import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, useWindowDimensions, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, Choices, Circle } from '@/components/chip';
import { HEADER, Page } from '@/components/page';
import { Text } from '@/components/text';
import { EMPTY, read, switchUnits, toForm, update, type BodyArea, type Form, type Units } from '@/lib/body';
import { bodyChart } from '@/lib/fixture';
import { useSaved } from '@/lib/saved';
import { suggest, TAPES, type Average, type Tape } from '@/lib/suggest';
import { colors } from '@/theme';

/**
 * `dot` is the place on the mannequin each line points to, and `line` is how far down its number sits.
 * Both are in points from the top left of the figure, which is always the same size.
 */
const PLACES: { area: BodyArea; label: string; hint?: string; dot: [x: number, y: number]; line: number }[] = [
  { area: 'height', label: 'Height', dot: [102, -1], line: 42 },
  { area: 'chest', label: 'Chest', hint: 'Around the fullest part, under your arms.', dot: [120, 168], line: 142 },
  { area: 'waist', label: 'Waist', hint: 'Around the narrowest part. This is usually bigger than your pants size.', dot: [122, 205], line: 228 },
  { area: 'hips', label: 'Hips', hint: 'Around the widest part of your seat.', dot: [132, 279], line: 314 },
  { area: 'inseam', label: 'Inseam', hint: 'Inside your leg, from the crotch down to where you want pants to end.', dot: [124, 448], line: 448 },
];
const COLUMN = 146;
const FIGURE = 646;
/** How far the numbers grow with large text. */
const BIGGEST = 1.6;
/** What the shirt's size chart lists. The rest is optional. */
const NEEDED = new Set<string>(bodyChart?.rows.map(({ area }) => area));
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
/** Whether what's typed for one place can't be right. */
const wrong = (form: Form, area: BodyArea, units: Units) => typeof read({ ...EMPTY, [area]: form[area], ...(area === 'height' && { feet: form.feet }) }, units) === 'string';

export default function Measurements() {
  const { profile, keepProfile } = useSaved();
  const { width, fontScale } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const scroller = useRef<ScrollViewInstance>(null);
  const [help, setHelp] = useState(0);
  const mine = profile?.kind === 'mine' ? profile : null;
  const before = mine?.measurements ?? [];
  const [units, setUnits] = useState<Units>(mine?.units ?? 'imperial');
  const [form, setForm] = useState<Form>(() => (mine ? toForm(mine.measurements, mine.units) : EMPTY));
  const [average, setAverage] = useState<Average | null>(null);
  /** Filled in by us, and not typed over since. */
  const [estimated, setEstimated] = useState<BodyArea[]>(() => before.filter(({ obtained }) => obtained === 'estimated').map(({ area }) => area));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Nothing is marked as wrong until the person tries to save. */
  const [checked, setChecked] = useState(false);

  const open = TAPES.filter((tape) => !form[tape].trim() || estimated.includes(tape));
  const canEstimate = open.length > 0 && suggest(form, units, 'men') !== null;

  function estimate(now: Form, shown: Units, from: Average, areas: Tape[]): Form {
    const sizes = suggest(now, shown, from);
    return { ...now, ...Object.fromEntries(areas.map((area) => [area, sizes?.[area] ?? ''])) };
  }

  const set = (field: keyof Form) => (text: string) => {
    const left = estimated.filter((area) => area !== field);
    setEstimated(left);
    const next = { ...form, [field]: text };
    // A new height or weight changes the estimates still in use.
    const again = average && (field === 'feet' || field === 'height' || field === 'weight');
    setForm(again ? estimate(next, units, average, TAPES.filter((tape) => left.includes(tape))) : next);
    setMessage(null);
  };

  function choose(next: Average) {
    setAverage(next);
    setEstimated(open);
    setForm(estimate(form, units, next, open));
    setMessage(null);
    scroller.current?.scrollTo({ y: 0 });
  }

  function change(next: Units) {
    setForm(switchUnits(form, units, next));
    setUnits(next);
    setMessage(null);
  }

  async function save() {
    setChecked(true);
    const values = read(form, units);
    if (typeof values === 'string') return setMessage(values);
    if (!Object.keys(values).length) return setMessage('Enter at least one measurement.');
    setBusy(true);
    setMessage(null);
    try {
      await keepProfile({ kind: 'mine', units, measurements: update(before, values, units, estimated, new Date().toISOString()) });
      router.dismissTo('/');
    } catch {
      setMessage('We couldn’t save your measurements on this iPhone. Try again.');
      setBusy(false);
    }
  }

  const imperial = units === 'imperial';
  // With large text, or on a narrow phone, the numbers don't fit beside the mannequin.
  const list = fontScale > 1.3 || width < 370;
  const entry = (area: BodyArea, label: string) => {
    const filled = form[area].trim() !== '' || (area === 'height' && form.feet.trim() !== '');
    const guess = filled && estimated.includes(area);
    const bad = checked && filled && wrong(form, area, units);
    const status = bad ? 'Check this number' : guess ? 'Estimate' : filled ? 'You entered' : NEEDED.has(area) ? 'Needed for sizes' : 'Optional';
    return <Entry area={area} label={label} status={status} strong={guess} bad={bad} form={form} units={units} onChange={set} />;
  };

  return (
    <Page
      typing
      scroller={scroller}
      header={
        <>
          <Circle icon="back" label="Back, without saving" onPress={() => router.back()} />
          <Text kind="title" maxFontSizeMultiplier={1.4}>Measurements</Text>
          <Circle text={imperial ? 'in' : 'cm'} label={imperial ? 'Inches and pounds. Switch to centimeters and kilograms' : 'Centimeters and kilograms. Switch to inches and pounds'} onPress={() => change(imperial ? 'metric' : 'imperial')} />
        </>
      }
      notice={message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
      second={{ label: 'How to measure', onPress: () => scroller.current?.scrollTo({ y: help - top - HEADER }) }}
      main={{ label: 'Save', busy, onPress: () => void save() }}>
      {list ? (
        <View style={styles.list}>{PLACES.map(({ area, label }) => <View key={area}>{entry(area, label)}</View>)}</View>
      ) : (
        <View style={styles.figure}>
          <Image source={require('../../assets/mannequin.webp')} contentFit="contain" style={styles.mannequin} accessible={false} />
          {PLACES.map(({ area, label, dot, line }) => (
            <View key={area} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
              <Leader from={dot} to={[width - 32 - COLUMN, line]} />
              <View style={[styles.beside, { top: line - 44 }]}>{entry(area, label)}</View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.help} onLayout={({ nativeEvent: { layout } }) => setHelp(layout.y)}>
        <Text kind="title">How to measure</Text>
        <Text>Use a soft tape measure over thin clothing. Keep it snug, not tight. Leave out anything you don’t want to add.</Text>
        {PLACES.map(({ area, label, hint }) => {
          const saved = before.find((item) => item.area === area);
          return hint ? (
            <View key={area} accessible style={styles.how}>
              <Text kind="value">{label}</Text>
              <Text kind="label">{hint}{saved ? ` ${saved.obtained === 'estimated' ? 'Estimated' : 'Entered'} ${day(saved.editedAt)}.` : ''}</Text>
            </View>
          ) : null;
        })}
        <Text kind="title" style={styles.space}>No tape measure?</Text>
        <Text kind="label">Add your height and weight to estimate the sizes you left empty. Estimates can be a few {imperial ? 'inches' : 'centimeters'} off, so they stay labeled and are never used to suggest a size.</Text>
        {entry('weight', 'Weight')}
        {canEstimate ? (
          <Choices label="Estimate from">
            {(['men', 'women'] as const).map((item) => <Chip key={item} radio on={average === item && estimated.length > 0} label={item === 'men' ? 'Men’s sizes' : 'Women’s sizes'} onPress={() => choose(item)} />)}
          </Choices>
        ) : null}
      </View>
    </Page>
  );
}

type EntryProps = { area: BodyArea; label: string; status: string; strong: boolean; bad: boolean; form: Form; units: Units; onChange: (field: keyof Form) => (text: string) => void };

/** A name, the number to type, and where the number came from. Tapping anywhere on it starts typing. */
function Entry({ area, label, status, strong, bad, form, units, onChange }: EntryProps) {
  const first = useRef<TextInputInstance>(null);
  const feet = area === 'height' && units === 'imperial';
  const sign = units === 'imperial' ? (area === 'weight' ? ' lb' : '″') : area === 'weight' ? ' kg' : ' cm';
  const spoken = units === 'imperial' ? (area === 'weight' ? 'pounds' : 'inches') : area === 'weight' ? 'kilograms' : 'centimeters';
  const started = feet && (form.feet.trim() !== '' || form.height.trim() !== '');
  const color = bad && styles.bad;
  const tall = { height: 30 * Math.min(useWindowDimensions().fontScale, BIGGEST) };
  const input = { keyboardType: 'decimal-pad', maxLength: 6, selectTextOnFocus: true, selectionColor: colors.ink, placeholderTextColor: colors.ink, maxFontSizeMultiplier: BIGGEST } as const;
  return (
    <Pressable accessible={false} onPress={() => first.current?.focus()}>
      <View style={[styles.entry, bad && styles.badLine]}>
        <Text kind="label">{label}</Text>
        <View style={styles.number}>
          {feet ? (
            <>
              <TextInput ref={first} {...input} accessibilityLabel={`Height, feet. ${status}`} placeholder={started ? '0' : 'Add'} value={form.feet} onChangeText={onChange('feet')} style={[styles.input, tall, color]} />
              {started ? <Text accessible={false} maxFontSizeMultiplier={BIGGEST} style={[styles.sign, color]}>′</Text> : null}
            </>
          ) : null}
          {!feet || started ? (
            <TextInput ref={feet ? undefined : first} {...input} accessibilityLabel={`${label}, ${spoken}. ${status}`} placeholder={feet ? '0' : 'Add'} value={form[area]} onChangeText={onChange(area)} style={[styles.input, tall, color]} />
          ) : null}
          {started || form[area].trim() ? <Text accessible={false} maxFontSizeMultiplier={BIGGEST} style={[styles.sign, color]}>{sign}</Text> : null}
        </View>
      </View>
      <Text accessible={false} maxFontSizeMultiplier={1.6} style={[styles.status, strong && styles.strong, bad && styles.badStatus]}>{status}</Text>
    </Pressable>
  );
}

/** A thin line from a dot on the mannequin to its number. */
function Leader({ from: [x, y], to: [right, bottom] }: { from: [number, number]; to: [number, number] }) {
  const length = Math.hypot(right - x, bottom - y);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.leader, { width: length, left: (x + right - length) / 2, top: (y + bottom) / 2 - 0.5, transform: [{ rotate: `${Math.atan2(bottom - y, right - x)}rad` }] }]} />
      <View style={[styles.dot, { left: x - 3, top: y - 3 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { height: FIGURE },
  // The same size and place as in the design. Its arm runs off the left edge.
  mannequin: { position: 'absolute', left: -76, top: -27, width: 356, height: 673 },
  beside: { position: 'absolute', right: 0, width: COLUMN },
  list: { gap: 20, paddingTop: 12 },
  entry: { minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', columnGap: 8, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.ink },
  number: { flexDirection: 'row', alignItems: 'flex-end', marginLeft: 'auto' },
  input: { padding: 0, minWidth: 14, fontSize: 22, fontWeight: '500', color: colors.ink, textAlign: 'right' },
  sign: { fontSize: 22, lineHeight: 30, fontWeight: '500', color: colors.ink },
  status: { marginTop: 6, fontSize: 13, lineHeight: 17, color: colors.soft, textAlign: 'right' },
  strong: { fontWeight: '600', color: colors.ink },
  bad: { color: colors.error },
  badLine: { borderBottomColor: colors.error },
  badStatus: { fontWeight: '600', color: colors.error },
  leader: { position: 'absolute', height: 1, backgroundColor: colors.ink },
  dot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, borderWidth: 1, borderColor: colors.ink, backgroundColor: colors.white },
  help: { gap: 12, paddingTop: 24 },
  how: { gap: 2 },
  space: { marginTop: 16 },
});
