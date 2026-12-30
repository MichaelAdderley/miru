import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dock, Message } from '@/components/page';
import { RisingCard } from '@/components/rising-card';
import { Row } from '@/components/row';
import { Text } from '@/components/text';
import type { Preference } from '@/lib/fit';
import { useSaved } from '@/lib/saved';
import { useOutfit } from '@/lib/use-outfit';
import { colors, corner, margin } from '@/theme';

/** The ones on the measurements screen's mannequin. */
const PLACES = new Set(['height', 'chest', 'waist', 'hips', 'inseam']);
const FIT = { none: 'No preference', closer: 'Closer', roomier: 'Roomier' };
const NEXT: Record<keyof typeof FIT, Preference> = { none: 'closer', closer: 'roomier', roomier: null };

export default function You() {
  const { top } = useSafeAreaInsets();
  const { profile, outfitUnsaved, keepProfile, forgetBody } = useSaved();
  const { preference, keep } = useOutfit();
  const mine = profile?.kind === 'mine' ? profile : null;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function changeUnits() {
    if (!mine) return;
    setProblem(null);
    await keepProfile({ ...mine, units: mine.units === 'imperial' ? 'metric' : 'imperial' }).catch(() => setProblem('We couldn’t save your units on this iPhone. Try again.'));
  }

  async function erase() {
    setBusy(true);
    setProblem(null);
    try {
      // The start screen takes over from here.
      await forgetBody();
    } catch {
      setProblem('We couldn’t delete everything, so some of your data is still on this iPhone. Try again.');
      setBusy(false);
    }
  }

  const ask = (next: boolean) => {
    setProblem(null);
    setAsking(next);
  };

  return (
    <RisingCard
      open={asking}
      onClose={() => ask(false)}
      panel={
        <Message light title={'Delete\nyour data?'}>
          <Text light>This deletes your avatar, measurements, size choices and fit results from this iPhone. It can’t be undone. Older iPhone backups may still have a copy.</Text>
          <Text kind="title" light accessibilityRole="text">Your saved product links stay.</Text>
          {problem ? <Text kind="error" light accessibilityLiveRegion="polite">{problem}</Text> : null}
        </Message>
      }
      dock={<Dock second={{ label: 'Delete', danger: true, disabled: busy, onPress: () => void erase() }} main={{ label: 'Keep it', disabled: busy, onPress: () => ask(false) }} />}>
      {/* While asking, only the question can be used or read aloud. */}
      <ScrollView pointerEvents={asking ? 'none' : 'auto'} accessibilityElementsHidden={asking} contentContainerStyle={[styles.content, { paddingTop: top + 8 }]} contentInsetAdjustmentBehavior="never">
        <View style={styles.frame}>
          <Image source={require('../../../assets/mannequin.webp')} contentFit="cover" contentPosition="top" style={styles.bust} accessible={false} />
          {/* The mannequin is the same for everyone, until bodies can be shaped to measurements. */}
          <View style={styles.tag}><Text maxFontSizeMultiplier={1.6} style={styles.tagText}>{mine ? 'Sample body, not yours' : 'Sample, not you'}</Text></View>
        </View>
        <View>
          <Row label="Measurements" value={mine ? `${mine.measurements.filter(({ area }) => PLACES.has(area)).length} of ${PLACES.size}` : 'Add yours'} onPress={() => router.push(mine ? '/measurements' : '/before')} />
          <Row label="Preferred fit" value={FIT[preference ?? 'none']} hint="Used when two sizes tie. Tap to change." onPress={() => keep({ preference: NEXT[preference ?? 'none'] })} />
          {mine ? <Row label="Units" value={mine.units === 'imperial' ? 'Inches' : 'Centimeters'} hint="Tap to change" onPress={() => void changeUnits()} /> : null}
          <Row label="Privacy" value="Read" onPress={() => router.push('/before')} />
        </View>
        {problem ? <Text kind="error" accessibilityLiveRegion="polite">{problem}</Text> : null}
        {outfitUnsaved ? <Text kind="error" accessibilityLiveRegion="polite">We couldn’t save this on your iPhone. It will be lost when you close Miru.</Text> : null}
        {mine ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete avatar and body data" accessibilityHint="Asks you to confirm first" onPress={() => ask(true)} style={({ pressed }) => [styles.delete, pressed && styles.dim]}>
            <Text style={styles.deleteText}>Delete avatar and body data</Text>
            <Text kind="label">Your saved product links stay.</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </RisingCard>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: margin, paddingBottom: 24, gap: 20 },
  frame: { height: 304, borderRadius: corner, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.frame, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 12 },
  bust: { position: 'absolute', top: -10, width: 504, height: 952 },
  tag: { minHeight: 28, borderRadius: 99, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: colors.tag },
  tagText: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: colors.white },
  delete: { minHeight: 44, gap: 4, justifyContent: 'center', alignSelf: 'flex-start' },
  deleteText: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.error },
  dim: { opacity: 0.5 },
});
