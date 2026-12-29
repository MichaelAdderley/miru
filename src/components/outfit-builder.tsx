import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { ModelViewer } from '@/components/model-viewer';
import { Text } from '@/components/text';
import { isWorking, problem, startJob, type useJobs } from '@/lib/jobs';
import { putOn, sameLook, type Item, type Slot, type useSaved } from '@/lib/saved';
import { colors, margin, radius } from '@/theme';

const SLOTS: { slot: Slot; label: string }[] = [
  { slot: 'jacket', label: 'Jacket' },
  { slot: 'shirt', label: 'Shirt' },
  { slot: 'pants', label: 'Pants' },
  { slot: 'shoes', label: 'Shoes' },
];
const NOUNS: Record<Slot, string> = { jacket: 'a jacket', shirt: 'a T-shirt', pants: 'pants', shoes: 'shoes' };
const NAMES: Record<Slot, string> = { jacket: 'Jacket', shirt: 'T-shirt', pants: 'Pants', shoes: 'Shoes' };
const JACKET = [{ value: 'closed', label: 'Closed' }, { value: 'open', label: 'Open' }] as const;
const SHAPE = [{ value: 'photo', label: 'From photo' }, { value: 'standard', label: 'Standard' }] as const;
const TUCK = [{ value: 'out', label: 'Untucked' }, { value: 'in', label: 'Tucked in' }] as const;

type Props = { user: string; jobs: ReturnType<typeof useJobs>; store: ReturnType<typeof useSaved> };

/** The person's body wearing an outfit, with a slot for each kind of item. */
export function OutfitBuilder({ user, jobs: { jobs, offline, refresh }, store }: Props) {
  const { top, bottom } = useSafeAreaInsets();
  const [panel, setPanel] = useState<Slot | 'outfits' | null>(null);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem('dismissed-job'));
  const [covered, setCovered] = useState(0);
  const { wear, reshape, saveOutfit, deleteOutfit } = store;
  const saved = store.saved!;
  const avatar = saved.avatar!;

  const byId = new Map(saved.items.map((item) => [item.id, item]));
  const find = (ids: string[]) => ids.map((id) => byId.get(id)).filter((item) => item !== undefined);
  const worn = find(saved.wearing);
  const wornIds = worn.map((item) => item.id);
  const fits = (item: Item) => item.layer?.avatar_id === avatar.id;

  const bodyJob = jobs?.find((job) => job.kind === 'avatar');
  const building = bodyJob !== undefined && isWorking(bodyJob);
  const [startRefits, refitMessage] = useRefits(user, refresh);
  const refitJob = (item: Item) => jobs?.find((job) => job.kind === 'refit' && job.garment_id === item.id && job.avatar_id === avatar.id);
  // Items made for an earlier body are reshaped when they're worn.
  const due = jobs && !building ? worn.filter((item) => !fits(item) && !refitJob(item)).map((item) => item.id).join() : '';
  useEffect(() => {
    if (due) void startRefits(due.split(','), avatar.id);
  }, [due, avatar.id, startRefits]);
  const stuck = worn.filter((item) => !fits(item) && (refitJob(item)?.status === 'failed' || refitMessage));

  const making = jobs?.filter((job) => job.kind === 'try_on' && isWorking(job)) ?? [];
  const lastTry = jobs?.find((job) => job.kind === 'try_on');
  const failed = lastTry?.status === 'failed' && lastTry.id !== dismissed ? lastTry : null;
  const busy = (slot: Slot) => making.some((job) => job.slot === slot) || worn.some((item) => item.slot === slot && !fits(item) && !stuck.includes(item));

  const note =
    offline ? "We can't reach Miru. We'll keep trying."
    : building ? 'Building your new body. This takes a few seconds.'
    : making.length ? `Making your ${making.length > 1 ? 'items' : (making[0].slot === 'shirt' ? 'T-shirt' : making[0].slot)}.${making.some((job) => job.slot === 'shoes') ? ' Shoes take a few minutes.' : ''} You can leave, and ${making.length === 1 && (making[0].slot === 'shirt' || making[0].slot === 'jacket') ? 'it' : 'they'} will be saved.`
    : worn.some((item) => busy(item.slot)) ? 'Fitting your outfit to your new body.'
    : null;
  const inPants = worn.some((item) => item.slot === 'pants');
  const shoes = worn.find((item) => item.slot === 'shoes');
  const inJacket = worn.some((item) => item.slot === 'jacket');
  const look = { garments: wornIds, tucked: inPants && saved.tucked, jacket_open: inJacket && saved.jacket_open };
  const known = saved.outfits.some((outfit) => sameLook(outfit, look));
  const tuck = inPants ? (
    <Choice beside label="Shirt" options={TUCK} value={saved.tucked ? 'in' : 'out'} onChange={(value) => void wear({ tucked: value === 'in' })} />
  ) : null;
  const front = inJacket ? (
    <Choice beside label="Jacket" options={JACKET} value={saved.jacket_open ? 'open' : 'closed'} onChange={(value) => void wear({ jacket_open: value === 'open' })} />
  ) : null;

  const shape = shoes?.made_from ? (
    <View style={styles.shape}>
      <Choice beside label="Shoes" options={SHAPE} value={shoes.made_from} onChange={(value) => void reshape(shoes.id, value)} />
      <Text kind="caption">If the photo version looks wrong, use the standard shape.</Text>
    </View>
  ) : null;

  /** Closes the list too, so the new item is seen on a full-size body. */
  function add(slot: Slot) {
    setPanel(null);
    router.push({ pathname: '/add', params: { slot } });
  }
  function dismiss() {
    localStorage.setItem('dismissed-job', failed!.id);
    setDismissed(failed!.id);
  }
  function confirmDelete(id: string) {
    Alert.alert('Delete this outfit?', 'The items in it stay saved.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete outfit', style: 'destructive', onPress: () => void deleteOutfit(id) },
    ]);
  }

  return (
    <View style={[styles.page, { paddingTop: top }]}>
      <View style={styles.top}>
        <Text kind="title">Miru</Text>
        <View style={styles.links}>
          <Button kind="plain" label="Outfits" selected={panel === 'outfits'} onPress={() => setPanel(panel === 'outfits' ? null : 'outfits')} />
          <Button kind="plain" label="Account" onPress={() => router.push('/account')} />
        </View>
      </View>
      <View style={styles.stage}>
        <ModelViewer
          covered={covered}
          body={avatar.model_path}
          tucked={look.tucked}
          open={look.jacket_open}
          standard={shoes?.made_from === 'standard'}
          feet={panel === 'shoes' && shoes !== undefined && fits(shoes)}
          layers={worn.filter(fits).map((item) => ({ slot: item.slot, path: item.layer!.model_path }))}
          label={worn.length ? `Your 3D body wearing ${worn.map(name).join(', ')}${look.jacket_open ? ', jacket open' : ''}${look.tucked ? ', shirt tucked in' : ''}` : 'Your 3D body in a plain T-shirt'}
        />

        <View style={styles.sheet} onLayout={(event) => setCovered(event.nativeEvent.layout.height)}>
          <View style={styles.slots}>
            {SLOTS.map(({ slot, label }) => {
              const item = worn.find((each) => each.slot === slot);
              return (
                <Pressable
                  key={slot}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}: ${item ? name(item) : 'nothing chosen'}`}
                  accessibilityState={{ expanded: panel === slot, busy: busy(slot) }}
                  onPress={() => setPanel(panel === slot ? null : slot)}
                  style={[styles.slot, panel === slot && styles.open]}>
                  <View style={styles.circle}>
                    {busy(slot) ? <ActivityIndicator color={colors.accent} /> : item ? <Photo item={item} style={styles.circlePhoto} /> : <Text style={styles.plus}>+</Text>}
                  </View>
                  <Text kind="caption" maxFontSizeMultiplier={1.4} numberOfLines={1}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView style={styles.panel} contentContainerStyle={[styles.content, { paddingBottom: bottom + 16 }]} alwaysBounceVertical={false}>
            {note ? <Text kind="caption" style={styles.center} accessibilityLiveRegion="polite">{note}</Text> : null}
            {store.message ? <Text kind="error">{store.message}</Text> : null}
            {failed ? (
              <View>
                <Text kind="error" accessibilityLiveRegion="polite">{problem(failed)}</Text>
                <Button kind="plain" label="OK" onPress={dismiss} />
              </View>
            ) : null}
            {bodyJob?.status === 'failed' ? (
              <View>
                <Text kind="error">{problem(bodyJob)} You still have your earlier body.</Text>
                <Button kind="plain" label="Check measurements" onPress={() => router.push('/measurements')} />
              </View>
            ) : null}
            {stuck.length ? (
              <View>
                <Text kind="error">{refitMessage ?? `We couldn't fit ${stuck.map(name).join(', ')} to your new body.`}</Text>
                <Button kind="plain" label="Try again" onPress={() => void startRefits(stuck.map((item) => item.id), avatar.id, true)} />
              </View>
            ) : null}

            {front && (panel === null || panel === 'jacket') ? front : null}
            {tuck && (panel === null || panel === 'pants' || panel === 'shirt') ? tuck : null}
            {panel === 'shoes' ? shape : null}
            {(panel === null || panel === 'outfits') && worn.length ? <Button label={known ? 'Outfit saved' : 'Save outfit'} disabled={known} onPress={() => void saveOutfit(look)} /> : null}
            {panel === null && !worn.length && !making.length ? (
              <Button label={saved.items.some((item) => item.slot === 'shirt') ? 'Choose a T-shirt' : 'Add a T-shirt'} onPress={() => (saved.items.some((item) => item.slot === 'shirt') ? setPanel('shirt') : add('shirt'))} />
            ) : null}

            {panel === 'outfits' ? (
              <>
                {saved.outfits.length ? null : <Text style={styles.center}>No saved outfits yet. Put something on, then save it.</Text>}
                {saved.outfits.map((outfit) => {
                  const items = find(outfit.garments);
                  const title = items.map(name).join(', ');
                  const on = sameLook(outfit, look);
                  const date = new Date(outfit.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' });
                  return (
                    <View key={outfit.id} style={styles.row}>
                      <Row title={title} details={[outfit.jacket_open && 'Jacket open', outfit.tucked && 'Tucked in', date].filter(Boolean).join(' · ')} items={items} on={on} onPress={() => void wear({ wearing: outfit.garments, tucked: outfit.tucked, jacket_open: outfit.jacket_open })} />
                      <Pressable accessibilityRole="button" accessibilityLabel={`Delete outfit ${title}`} onPress={() => confirmDelete(outfit.id)} style={styles.remove}>
                        <Text kind="caption">Delete</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </>
            ) : null}

            {panel !== null && panel !== 'outfits' ? (
              <>
                <Button kind="outlined" label={`Add ${NOUNS[panel]}`} onPress={() => add(panel)} />
                {saved.items.filter((item) => item.slot === panel).map((item) => (
                  <View key={item.id} style={styles.row}>
                    <Row title={name(item)} details={[item.color, item.store].filter(Boolean).join(' · ')} items={[item]} on={wornIds.includes(item.id)} onPress={() => void wear({ wearing: putOn(worn, item) })} />
                    {wornIds.includes(item.id) ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Take off ${name(item)}`} onPress={() => void wear({ wearing: wornIds.filter((id) => id !== item.id) })} style={styles.remove}>
                        <Text kind="caption">Take off</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

/** Asks for each refit once per body. Trying again after a problem is up to the person. */
function useRefits(user: string, refresh: () => Promise<void>) {
  const asked = useRef(new Set<string>());
  const [message, setMessage] = useState<string | null>(null);
  const start = useCallback(async (items: string[], avatar: string, again = false) => {
    setMessage(null);
    for (const garment_id of items) {
      const key = `${garment_id}:${avatar}`;
      if (asked.current.has(key) && !again) continue;
      asked.current.add(key);
      const job = await startJob(user, { kind: 'refit', garment_id });
      if ('message' in job) return setMessage(job.message);
    }
    await refresh();
  }, [user, refresh]);
  return [start, message] as const;
}

const name = (item: Item) => item.title ?? NAMES[item.slot];

function Photo({ item, style }: { item: Item; style: StyleProp<ImageStyle> }) {
  if (!item.image_url) return <View style={[style as StyleProp<ViewStyle>, styles.noPhoto]} />;
  return <Image source={{ uri: `${item.image_url}${item.image_url.includes('?') ? '&' : '?'}width=160` }} style={style} />;
}

function Row({ title, details, items, on, onPress }: { title: string; details: string; items: Item[]; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, details, on && 'wearing now'].filter(Boolean).join(', ')}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, pressed && styles.dim]}>
      <View style={styles.photos}>
        {items.map((item) => <Photo key={item.id} item={item} style={[styles.photo, items.length > 1 && styles.small]} />)}
      </View>
      <View style={styles.words}>
        <Text>{title}</Text>
        <Text kind="caption">{[on && 'Wearing', details].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingLeft: margin, paddingRight: 8 },
  links: { flexDirection: 'row' },
  slots: { flexDirection: 'row', gap: 8, paddingHorizontal: margin, paddingVertical: 12 },
  slot: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 8, borderRadius: radius, borderCurve: 'continuous', borderWidth: 1, borderColor: 'transparent' },
  open: { borderColor: colors.accent },
  circle: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: colors.controlBorder, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  circlePhoto: { width: 52, height: 52 },
  plus: { fontSize: 24, lineHeight: 28, color: colors.accent },
  // The body always keeps most of the screen. Longer lists and very large text scroll.
  stage: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '55%', backgroundColor: colors.background },
  panel: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: margin, gap: 12 },
  shape: { gap: 6 },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.divider },
  choice: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 6 },
  photo: { width: 52, height: 52, borderRadius: radius, backgroundColor: colors.surface },
  // A whole outfit's photos leave room for its name.
  photos: { flexDirection: 'row', gap: 4 },
  small: { width: 36, height: 48 },
  noPhoto: { backgroundColor: colors.controlBorder },
  words: { flex: 1 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  dim: { opacity: 0.6 },
});
