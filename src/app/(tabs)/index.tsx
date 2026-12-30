import { router } from 'expo-router';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, Choices, Circle, Tag } from '@/components/chip';
import { Message } from '@/components/page';
import { RisingCard, useCardHeight } from '@/components/rising-card';
import { SizeComparison } from '@/components/size-comparison';
import { Text } from '@/components/text';
import { forSizing } from '@/lib/body';
import { compareSizes } from '@/lib/fit';
import { bodyChart, OLD_VIEWER, openFiles, pants, shirt, shirtChart, wearer, type Files } from '@/lib/fixture';
import { backNote, fidelity } from '@/lib/outfit';
import { useSaved } from '@/lib/saved';
import { PANTS, useOutfit } from '@/lib/use-outfit';
import { colors, margin, wordmarkFont } from '@/theme';

import { MiruViewer, type CameraView } from '../../../modules/miru-viewer';

const OldViewer = lazy(() => import('@/components/model-viewer').then(({ ModelViewer }) => ({ default: ModelViewer })));

const VIEWS: { view: CameraView; label: string }[] = [{ view: 'front', label: 'Front' }, { view: 'side', label: 'Side' }, { view: 'back', label: 'Back' }];
/** How far the picture can be trusted. Always on the 3D view. */
const TRUST = [...new Set([shirt, pants].map((item) => fidelity(item)[0])), backNote([shirt, pants])].filter(Boolean).join(' · ');

/** One bundled outfit, with no account and no internet. */
export default function Outfit() {
  const { top } = useSafeAreaInsets();
  const height = useCardHeight();
  const [attempt, setAttempt] = useState(0);
  const [files, setFiles] = useState<Files | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const { profile, outfitUnsaved } = useSaved();
  const { size, preference, keep } = useOutfit();
  const mine = profile?.kind === 'mine' ? profile : null;
  const person = useMemo(() => (mine ? forSizing(mine.measurements) : wearer), [mine]);
  const result = useMemo(() => compareSizes({ chart: bodyChart, wearer: person, preference }), [person, preference]);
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
  const label = `3D mannequin wearing the ${shirt.name} in ${size} and the ${pants.name} in ${PANTS}`;
  const open = (piece: 'shirt' | 'pants') => router.navigate({ pathname: '/item', params: { piece } });

  return (
    <RisingCard
      open={comparing}
      onClose={() => setComparing(false)}
      panel={
        <SizeComparison
          result={result}
          garment={shirtChart}
          wearer={person}
          person={mine ? undefined : '“You” is a sample person, not your own measurements.'}
          onPreference={(next) => keep({ preference: next })}
          sizes={shirt.sizes.map((item) => item.label)}
          selected={size}
          onSize={(next) => keep({ size: next })}
        />
      }>
      {/* Always this size, so comparing or switching sizes can't move the person. */}
      <View style={[styles.stage, { height }]}>
        {!files || (problem && !loaded) ? null : OLD_VIEWER ? (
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
        {loaded || problem || OLD_VIEWER ? null : <ActivityIndicator accessibilityLabel="Loading" style={StyleSheet.absoluteFill} color={colors.ink} />}
      </View>

      <View pointerEvents="box-none" style={[styles.top, { top: top + 8 }]}>
        <View pointerEvents="box-none" style={styles.bar}>
          {comparing ? <Circle icon="close" label="Close size comparison" onPress={() => setComparing(false)} /> : <View />}
          {!mine && !comparing ? <Chip label="Use mine" spoken="Use my measurements" onPress={() => router.push('/before')} /> : null}
        </View>
        {comparing ? null : (
          <View pointerEvents="none" style={styles.names}>
            <Text maxFontSizeMultiplier={1.2} accessibilityRole="header" style={styles.wordmark}>Miru</Text>
            {/* The 3D body is the same mannequin for everyone, until bodies can be shaped to measurements. */}
            <Text maxFontSizeMultiplier={1.3} style={styles.note}>{mine ? 'Sample body, not yours' : 'Sample, not you'}</Text>
            <Text maxFontSizeMultiplier={1.3} style={styles.note}>{TRUST}</Text>
          </View>
        )}
      </View>

      {problem && !loaded ? (
        <View style={[styles.problem, { top: height * 0.54 }]}>
          <Message title={'3D didn’t\nopen.'}>
            <Text accessibilityLiveRegion="polite">{problem} You can still compare sizes.</Text>
          </Message>
          <Chip label="Try again" onPress={retry} style={styles.start} />
        </View>
      ) : (
        <>
          <Tag label={shirt.name} on hint="Shows its details" onPress={() => open('shirt')} style={[styles.tag, { top: height * 0.368 }]} />
          {comparing ? null : <Tag label={pants.name} hint="Shows its details" onPress={() => open('pants')} style={[styles.tag, { top: height * 0.679 }]} />}
          {comparing || OLD_VIEWER ? null : (
            <View accessibilityRole="toolbar" style={[styles.views, { top: height * 0.45 }]}>
              {VIEWS.map(({ view, label: name }) => (
                <Pressable
                  key={view}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} view`}
                  accessibilityHint={`Turns the mannequin to show the ${view}`}
                  accessibilityState={{ disabled: !loaded }}
                  disabled={!loaded}
                  onPress={() => setCamera({ view, id: (camera?.id ?? 0) + 1 })}
                  style={({ pressed }) => [styles.view, (pressed || !loaded) && styles.dim]}>
                  <Text maxFontSizeMultiplier={1.4} style={styles.viewText}>{name}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}

      {comparing ? null : (
        <View style={styles.bottom}>
          {problem && loaded ? <Text kind="error" accessibilityLiveRegion="polite">{problem}</Text> : null}
          {outfitUnsaved ? <Text kind="error" accessibilityLiveRegion="polite">We couldn’t save this outfit on your iPhone. It will be lost when you close Miru.</Text> : null}
          <View style={styles.sizes}>
            <Choices label="Size">
              {shirt.sizes.map((item) => <Chip key={item.label} radio on={item.label === size} label={item.label} spoken={`Size ${item.label}`} onPress={() => keep({ size: item.label })} />)}
            </Choices>
            <Chip label={result.overall === 'suggested' ? `Why ${result.sizes[0]}?` : 'Which size?'} hint="Compares the sizes" onPress={() => setComparing(true)} />
          </View>
        </View>
      )}
    </RisingCard>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // The viewer's own backdrop, so nothing flashes before it starts.
  stage: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.card },
  top: { position: 'absolute', left: margin, right: margin },
  bar: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  names: { position: 'absolute', left: 0, right: 0, top: -4, alignItems: 'center' },
  wordmark: { fontFamily: wordmarkFont, fontWeight: '600', fontSize: 21, lineHeight: 26, color: colors.white, marginBottom: 6 },
  note: { fontSize: 13, lineHeight: 17, color: colors.soft },
  tag: { position: 'absolute', alignSelf: 'center' },
  views: { position: 'absolute', right: 0 },
  view: { minHeight: 44, minWidth: 64, paddingRight: margin, alignItems: 'flex-end', justifyContent: 'center' },
  viewText: { fontSize: 15, lineHeight: 20, fontWeight: '500', color: colors.ink },
  dim: { opacity: 0.4 },
  problem: { position: 'absolute', left: margin, right: margin, gap: 16 },
  start: { alignSelf: 'flex-start' },
  bottom: { position: 'absolute', left: margin, right: margin, bottom: 16, gap: 10 },
  sizes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
