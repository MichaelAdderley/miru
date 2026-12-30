import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { EMPTY, read, switchUnits, toForm, update, type BodyArea, type Form, type Units } from '@/lib/body';
import { bodyChart, shirt } from '@/lib/fixture';
import { useSaved } from '@/lib/saved';
import { suggest, TAPES, type Average, type Tape } from '@/lib/suggest';
import { colors, radius } from '@/theme';

const TAPE: { area: Tape | 'inseam'; label: string; hint: string }[] = [
  { area: 'chest', label: 'Chest', hint: 'Around the fullest part, under your arms.' },
  { area: 'waist', label: 'Waist', hint: 'Around the narrowest part. This is usually bigger than your pants size.' },
  { area: 'hips', label: 'Hips', hint: 'Around the widest part of your seat.' },
  { area: 'inseam', label: 'Inseam', hint: 'Inside your leg, from the crotch down to where you want pants to end.' },
];
/** What the shirt's size chart lists. The rest is optional. */
const NEEDED = new Set<string>(bodyChart?.rows.map(({ area }) => area));
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

export default function Measurements() {
  const { profile, keepProfile, forgetBody } = useSaved();
  const mine = profile?.kind === 'mine' ? profile : null;
  const before = mine?.measurements ?? [];
  const [units, setUnits] = useState<Units>(mine?.units ?? 'imperial');
  const [form, setForm] = useState<Form>(() => (mine ? toForm(mine.measurements, mine.units) : EMPTY));
  const [average, setAverage] = useState<Average | null>(null);
  /** Filled in by us, and not typed over since. */
  const [estimated, setEstimated] = useState<BodyArea[]>(() => before.filter(({ obtained }) => obtained === 'estimated').map(({ area }) => area));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const isEstimate = (area: BodyArea) => estimated.includes(area) && form[area].trim() !== '';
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
  };

  function choose(next: Average) {
    setAverage(next);
    setEstimated(open);
    setForm(estimate(form, units, next, open));
    setMessage(null);
  }

  function change(next: Units) {
    setForm(switchUnits(form, units, next));
    setUnits(next);
  }

  async function save() {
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

  async function erase() {
    setBusy(true);
    setMessage(null);
    try {
      await forgetBody();
      router.dismissTo('/welcome');
    } catch {
      setMessage('We couldn’t delete everything, so some of your data is still on this iPhone. Try again.');
      setBusy(false);
    }
  }

  const askToDelete = () =>
    Alert.alert('Delete your avatar and body data?', 'This deletes your avatar, measurements, size choices and fit results from this iPhone. It can’t be undone. Your saved product links stay. Older iPhone backups may still have a copy.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void erase() },
    ]);

  const small = units === 'imperial' ? 'in' : 'cm';
  return (
    <Screen typing>
      <Text kind="title">Your measurements</Text>
      <Text>Use a soft tape measure over thin clothing. Keep it snug, not tight. Leave out anything you don’t want to add.</Text>
      <Text kind="caption">Miru saves these in the app on your iPhone and doesn’t send them anywhere. You don’t need an account or internet. Your iPhone backups may include them.</Text>
      <View style={styles.pair}>
        {(['imperial', 'metric'] as const).map((item) => (
          <View key={item} style={styles.half}>
            <Button kind={units === item ? 'filled' : 'outlined'} selected={units === item} label={item === 'imperial' ? 'Inches, pounds' : 'cm, kg'} onPress={() => change(item)} />
          </View>
        ))}
      </View>

      {TAPE.map(({ area, label, hint }) => {
        const saved = before.find((item) => item.area === area);
        const guess = isEstimate(area);
        return (
          <View key={area} style={styles.group}>
            <View style={styles.title}>
              <Text kind="heading">{label}</Text>
              {guess ? <Text kind="caption" style={styles.estimate}>Estimate</Text> : NEEDED.has(area) ? <Text kind="caption">Needed for the {shirt.name}</Text> : <Text kind="caption">Optional</Text>}
            </View>
            <Text kind="caption">{hint}</Text>
            <View style={styles.pair}><Amount label={guess ? `${label}, estimate` : label} unit={small} value={form[area]} onChange={set(area)} /></View>
            {saved ? <Text kind="caption">{saved.obtained === 'estimated' ? 'Estimated' : 'Entered'} {day(saved.editedAt)}</Text> : null}
          </View>
        );
      })}

      <View style={styles.box}>
        <Text kind="heading">No tape measure?</Text>
        <Text kind="caption">Add your height and weight to estimate the sizes you left empty. Estimates can be a few {units === 'imperial' ? 'inches' : 'centimeters'} off, so they stay labeled and are never used to suggest a size.</Text>
        <View style={styles.pair}>
          {units === 'imperial' ? <Amount label="Height, feet" unit="ft" value={form.feet} onChange={set('feet')} /> : null}
          <Amount label={units === 'imperial' ? 'Height, inches' : 'Height, centimeters'} unit={small} value={form.height} onChange={set('height')} />
        </View>
        <View style={styles.pair}><Amount label="Weight" unit={units === 'imperial' ? 'lb' : 'kg'} value={form.weight} onChange={set('weight')} /></View>
        {canEstimate ? (
          <View style={styles.pair}>
            {(['men', 'women'] as const).map((item) => (
              <View key={item} style={styles.half}>
                <Button kind={average === item && estimated.length ? 'filled' : 'outlined'} selected={average === item && estimated.length > 0} label={item === 'men' ? 'Men’s sizes' : 'Women’s sizes'} onPress={() => choose(item)} />
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button label="Save" busy={busy} onPress={save} />
      <Button kind="plain" label="Cancel" disabled={busy} onPress={() => router.back()} />
      {mine ? <Button kind="danger" label="Delete avatar and body data" disabled={busy} onPress={askToDelete} /> : null}
    </Screen>
  );
}

function Amount({ label, unit, value, onChange }: { label: string; unit: string; value: string; onChange: (text: string) => void }) {
  return (
    <View style={[styles.half, styles.pair]}>
      <Field accessibilityLabel={label} keyboardType="decimal-pad" maxLength={6} clearButtonMode="while-editing" value={value} onChangeText={onChange} style={styles.half} />
      <Text>{unit}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  half: { flex: 1 },
  group: { gap: 8 },
  title: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  estimate: { color: colors.title, fontWeight: '700' },
  box: { gap: 12, padding: 16, borderRadius: radius, borderCurve: 'continuous', backgroundColor: colors.surface },
});
