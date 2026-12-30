import { router } from 'expo-router';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { SizeComparison } from '@/components/size-comparison';
import { Text } from '@/components/text';
import { forSizing } from '@/lib/body';
import { bodyChart, OLD_VIEWER, openFiles, pants, shirt, shirtChart, wearer, type Files } from '@/lib/fixture';
import { backNote, fidelity, savedSize } from '@/lib/outfit';
import { useSaved } from '@/lib/saved';
import type { Preference } from '@/lib/fit';
import { colors, margin, radius } from '@/theme';

import { MiruViewer, type CameraView } from '../../modules/miru-viewer';

const OldViewer = lazy(() => import('@/components/model-viewer').then(({ ModelViewer }) => ({ default: ModelViewer })));

const SIZES = shirt.sizes.map(({ label }) => ({ value: label, label }));
const PANTS = pants.sizes[0].label;
const VIEWS: { view: CameraView; label: string }[] = [{ view: 'front', label: 'Front' }, { view: 'side', label: 'Side' }, { view: 'back', label: 'Back' }];

const BACKS = backNote([shirt, pants]);

/** The Prototype gate: one bundled outfit, with no account and no internet. */
export default function Prototype() {
  const { top, bottom } = useSafeAreaInsets();
  const [attempt, setAttempt] = useState(0);
  const [files, setFiles] = useState<Files | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { fontScale } = useWindowDimensions();
  const { profile, outfit, outfitUnsaved, keepOutfit } = useSaved();
  const mine = profile?.kind === 'mine' ? profile : null;
  const person = useMemo(() => (mine ? forSizing(mine.measurements) : wearer), [mine]);
  const size = savedSize(shirt, outfit?.shirt);
  const preference = outfit?.preference ?? null;
  const keep = (change: { size?: string; preference?: Preference }) =>
    keepOutfit({ shirt: { product: shirt.id, link: shirt.link, size: change.size ?? size }, pants: { product: pants.id, link: pants.link, size: PANTS }, preference: change.preference === undefined ? preference : change.preference });
  const [camera, setCamera] = useState<{ view: CameraView; id: number }>();
  const selected = useMemo(() => ({ shirt: size, pants: PANTS }), [size]);

  useEffect(() => {
    let current = true;
    openFiles().then((opened) => current && setFiles(opened), () => current && setProblem('We couldn’t find the 3D files.'));
    return () => {
      current = false;
    };
  }, [attempt]);

  const retry = () => {
    setFiles(null);
    setLoaded(false);
    setProblem(null);
    setCamera(undefined);
    setAttempt(attempt + 1);
  };
  const label = `3D sample avatar wearing the ${shirt.name} in ${size} and the ${pants.name} in ${PANTS}`;

  return (
    <View style={[styles.page, { paddingTop: top }]}>
      <Text kind="title" style={styles.title}>Miru</Text>
      <View style={styles.stage}>
        <View style={styles.notes}>
          {/* The 3D body is the same made-up person for everyone, until bodies can be shaped to measurements. */}
          <Note>{mine ? 'Sample body · Not yours' : 'Sample person · Not you'}</Note>
          {BACKS ? <Note>{BACKS}</Note> : null}
        </View>
        {!files ? null : OLD_VIEWER ? (
          <Suspense>
            <OldViewer
              body={files.avatar}
              layers={[{ slot: 'pants', path: files.pants[PANTS] }, { slot: 'shirt', path: files.shirt[size] }]}
              label={label}
              covered={0}
              feet={false}
              tucked={false}
              open={false}
              standard={false}
            />
          </Suspense>
        ) : (
          <MiruViewer
            key={attempt}
            style={styles.fill}
            accessible
            accessibilityRole="image"
            accessibilityLabel={label}
            avatarAsset={files.avatar}
            shirtAsset={files.shirt}
            pantsAsset={files.pants}
            selectedSize={selected}
            cameraCommand={camera}
            onLoaded={() => {
              setLoaded(true);
              setProblem(null);
            }}
            onError={({ nativeEvent: { part, size: missing } }) => setProblem(`We couldn’t open the ${part}${missing ? ` in size ${missing}` : ''}.`)}
          />
        )}
        {loaded || problem || OLD_VIEWER ? null : <ActivityIndicator accessibilityLabel="Loading" style={StyleSheet.absoluteFill} color={colors.accent} />}
      </View>
      {/* Scrolls, so very large text can't push the 3D view off the screen. */}
      <ScrollView style={styles.panel} contentContainerStyle={[styles.controls, { paddingBottom: bottom + 12 }]}>
        {problem ? (
          <>
            <Text kind="error" accessibilityLiveRegion="polite">{problem}</Text>
            <Button kind="outlined" label="Try again" onPress={retry} />
          </>
        ) : null}
        {OLD_VIEWER ? null : (
          <View style={styles.views}>
            {VIEWS.map(({ view, label: name }) => (
              <View key={view} style={styles.fill}>
                <Button
                  kind="outlined"
                  label={name}
                  spoken={`${name} view`}
                  hint={`Turns the model to show the ${view}`}
                  disabled={!loaded}
                  onPress={() => setCamera({ view, id: (camera?.id ?? 0) + 1 })}
                />
              </View>
            ))}
          </View>
        )}
        <View style={styles.pieces}>
          {[shirt, pants].map((item) => (
            // Side by side, or one above the other when the text is large.
            <View key={item.id} accessible style={[styles.piece, { flexBasis: 140 * fontScale }]}>
              <Text>{item.name}</Text>
              <Text kind="caption">{item.colorway}{item === pants ? ` · ${PANTS}` : ''}</Text>
              {fidelity(item).map((label) => <Text key={label} kind="caption">{label}</Text>)}
            </View>
          ))}
        </View>
        <Choice label="Size" beside options={SIZES} value={size} onChange={(next) => keep({ size: next })} />
        {outfitUnsaved ? <Text kind="error" accessibilityLiveRegion="polite">We couldn’t save this outfit on your iPhone. It will be lost when you close Miru.</Text> : null}
        <SizeComparison
          body={bodyChart}
          garment={shirtChart}
          wearer={person}
          person={mine ? undefined : '“You” is a sample person, not your own measurements.'}
          preference={preference}
          onPreference={(next) => keep({ preference: next })}
          selected={size}
        />
        <Button kind="outlined" label={mine ? 'Edit my measurements' : 'Use my measurements'} onPress={() => router.push('/measurements')} />
      </ScrollView>
    </View>
  );
}

const Note = ({ children }: { children: string }) => <Text kind="caption" maxFontSizeMultiplier={1.6} style={styles.note}>{children}</Text>;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  title: { paddingHorizontal: margin, paddingVertical: 4 },
  // The viewer's own backdrop, so nothing flashes before it starts.
  stage: { flex: 1, backgroundColor: '#E8E9EC' },
  fill: { flex: 1 },
  panel: { flexGrow: 0, maxHeight: '46%' },
  controls: { paddingHorizontal: margin, paddingTop: 12, gap: 12 },
  views: { flexDirection: 'row', gap: 8 },
  // Above the model, so large text can't cover it.
  notes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: margin - 8, paddingTop: 8 },
  note: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.background, color: colors.title },
  pieces: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8 },
  piece: { flexGrow: 1, flexShrink: 1 },
});
