import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { startJob } from '@/lib/jobs';
import { useSession } from '@/lib/session';
import { fill, suggest, TAPES, type Average, type Tape } from '@/lib/suggest';
import { supabase } from '@/lib/supabase';
import { convert, EMPTY, toBody, toEntry, type Body, type Entry, type Units } from '@/lib/units';
import { colors, radius } from '@/theme';

const TAPE: { field: Tape; label: string; hint: string }[] = [
  { field: 'chest', label: 'Chest', hint: 'Around the fullest part, under your arms.' },
  { field: 'waist', label: 'Waist', hint: 'Around the narrowest part. This is usually bigger than your pants size.' },
  { field: 'hips', label: 'Hips', hint: 'Around the widest part of your seat.' },
];

export default function Measurements() {
  const { session } = useSession();
  const user = session!.user.id;
  const [units, setUnits] = useState<Units>('imperial');
  const [entry, setEntry] = useState<Entry>(EMPTY);
  const [average, setAverage] = useState<Average | null>(null);
  const [suggested, setSuggested] = useState<Tape[]>([]); // filled in by us, and not changed since
  const [agreed, setAgreed] = useState(false);
  const [asked, setAsked] = useState(false); // agreed on an earlier visit
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [profile, saved] = await Promise.all([
        supabase.from('profiles').select('units,consented_at'),
        supabase.from('measurements').select('height_cm,weight_kg,chest_cm,waist_cm,hips_cm'),
      ]);
      const mine = (profile.data?.[0]?.units as Units | undefined) ?? 'imperial';
      setUnits(mine);
      setAsked(Boolean(profile.data?.[0]?.consented_at));
      const row = saved.data?.[0] as Record<keyof Body, number | string> | undefined;
      if (row) setEntry(toEntry(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)])) as Body, mine));
      setLoading(false);
    })();
  }, []);

  const set = (field: keyof Entry) => (text: string) => {
    const left = suggested.filter((tape) => tape !== field);
    setSuggested(left);
    // A new height or weight changes the suggestions still in use.
    setEntry((now) => (average ? fill({ ...now, [field]: text }, units, average, left) : { ...now, [field]: text }));
  };

  function choose(next: Average) {
    const fields = TAPES.filter((tape) => !entry[tape].trim() || suggested.includes(tape));
    setAverage(next);
    setSuggested(fields);
    setEntry(fill(entry, units, next, fields));
    setMessage(null);
  }

  function change(next: Units) {
    if (next === units) return;
    const now = convert(entry, units, next);
    setEntry(average ? fill(now, next, average, suggested) : now);
    setUnits(next);
  }

  async function save() {
    const body = toBody(entry, units);
    if (typeof body === 'string') return setMessage(body);
    if (!asked && !agreed) return setMessage('Turn on the switch to agree before we save your measurements.');
    setBusy(true);
    setMessage(null);
    const profile = await supabase.from('profiles').update({ units, ...(!asked && { consented_at: new Date().toISOString() }) }).eq('user_id', user);
    const saved = profile.error ? profile : await supabase.from('measurements').upsert({ user_id: user, ...body, updated_at: new Date().toISOString() });
    if (saved.error) {
      setBusy(false);
      return setMessage("We couldn't save your measurements. Check your internet and try again.");
    }
    const job = await startJob(user, { kind: 'avatar' });
    setBusy(false);
    if ('message' in job) return setMessage(job.message);
    router.dismissTo('/');
  }

  if (loading) return <Screen><ActivityIndicator color={colors.accent} /></Screen>;

  const small = units === 'imperial' ? 'in' : 'cm';
  const canSuggest = suggest(entry, units, 'men') !== null && TAPES.some((tape) => !entry[tape].trim() || suggested.includes(tape));
  return (
    <Screen typing>
      <Text kind="title">Your measurements</Text>
      <Text>Use a soft tape measure over thin clothing. Keep it snug, not tight.</Text>
      <View style={styles.pair}>
        {(['imperial', 'metric'] as const).map((item) => (
          <View key={item} style={styles.half}>
            <Button kind={units === item ? 'filled' : 'outlined'} selected={units === item} label={item === 'imperial' ? 'Inches, pounds' : 'cm, kg'} onPress={() => change(item)} />
          </View>
        ))}
      </View>

      <Text kind="heading">Height</Text>
      <View style={styles.pair}>
        {units === 'imperial' ? <Amount label="Height, feet" unit="ft" value={entry.feet} onChange={set('feet')} /> : null}
        <Amount label={units === 'imperial' ? 'Height, inches' : 'Height, centimeters'} unit={small} value={entry.height} onChange={set('height')} />
      </View>
      <Text kind="heading">Weight</Text>
      <View style={styles.pair}><Amount label="Weight" unit={units === 'imperial' ? 'lb' : 'kg'} value={entry.weight} onChange={set('weight')} /></View>
      {canSuggest ? (
        <View style={styles.suggest}>
          <Text kind="heading">No tape measure?</Text>
          <Text kind="caption">Fill in typical sizes for your height and weight. Yours may be a few {units === 'imperial' ? 'inches' : 'centimeters'} different, so measure when you can.</Text>
          <View style={styles.pair}>
            {(['men', 'women'] as const).map((item) => {
              const chosen = average === item && suggested.length > 0;
              return (
                <View key={item} style={styles.half}>
                  <Button kind={chosen ? 'filled' : 'outlined'} selected={chosen} label={item === 'men' ? "Men's sizes" : "Women's sizes"} onPress={() => choose(item)} />
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
      {TAPE.map(({ field, label, hint }) => (
        <View key={field} style={styles.group}>
          <View style={styles.title}>
            <Text kind="heading">{label}</Text>
            {suggested.includes(field) && entry[field] ? <Text kind="caption">Suggested</Text> : null}
          </View>
          <Text kind="caption">{hint}</Text>
          <View style={styles.pair}><Amount label={suggested.includes(field) && entry[field] ? `${label}, suggested` : label} unit={small} value={entry[field]} onChange={set(field)} /></View>
        </View>
      ))}

      {asked ? null : (
        <View style={styles.pair}>
          <Switch accessibilityLabel="I'm 18 or older and agree" trackColor={{ true: colors.accent }} value={agreed} onValueChange={setAgreed} />
          <Text kind="caption" style={styles.half}>I&apos;m 18 or older, and Miru can store my measurements and 3D body to show clothes on me. I can delete them at any time in Account.</Text>
        </View>
      )}
      {message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button label="Build my body" busy={busy} onPress={save} />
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
  title: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between' },
  suggest: { gap: 12, padding: 16, borderRadius: radius, borderCurve: 'continuous', backgroundColor: colors.surface },
});
