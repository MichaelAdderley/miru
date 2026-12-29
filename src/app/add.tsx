import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { Field } from '@/components/field';
import { Screen } from '@/components/screen';
import { ShoePhoto, type Spot } from '@/components/shoe-photo';
import { Text } from '@/components/text';
import { reportError } from '@/lib/errors';
import { startJob, type About, type ShoeStyle } from '@/lib/jobs';
import { findProduct, forgetPhoto, pickPhoto, uploadPhoto, type Product } from '@/lib/products';
import { useSession } from '@/lib/session';
import { colors, radius } from '@/theme';

type Slot = About['slot'];
const WORDS = {
  shirt: { title: 'Add a T-shirt', tip: 'Best photo: one T-shirt, seen from the front, with the whole shirt showing.' },
  jacket: { title: 'Add a jacket', tip: 'Best photo: one jacket or coat with long sleeves, all of it showing from collar to hem.' },
  pants: { title: 'Add pants', tip: 'Best photo: one pair, both legs showing from waist to hem, with a gap between them.' },
  shoes: { title: 'Add shoes', tip: 'Best photo: one shoe from the side or at an angle, all of it showing.' },
};
const SLOTS = [{ value: 'jacket', label: 'Jacket' }, { value: 'shirt', label: 'T-shirt' }, { value: 'pants', label: 'Pants' }, { value: 'shoes', label: 'Shoes' }] as const;
const STYLES: { value: ShoeStyle; label: string }[] = [
  { value: 'sneaker', label: 'Sneaker' }, { value: 'hightop', label: 'High-top' }, { value: 'laceup', label: 'Lace-up' }, { value: 'loafer', label: 'Loafer' }, { value: 'flat', label: 'Flat' },
  { value: 'heel', label: 'Heel' }, { value: 'boot', label: 'Ankle boot' }, { value: 'tallboot', label: 'Tall boot' }, { value: 'slide', label: 'Slide' }, { value: 'sandal', label: 'Sandal' },
];
const LENGTHS = [{ value: 'full', label: 'Full length' }, { value: 'cropped', label: 'Cropped' }] as const;
const SIDES = [{ value: 'front', label: 'Front' }, { value: 'back', label: 'Back' }] as const;

// Made-up products from Shopify's sample stores, to try the app without hunting for a link.
const SAMPLES: Record<Slot, [string, string][]> = {
  shirt: [
    ['Robot Feelings', 'https://graphic-t-shirts-birdy.liquid.mock.shop/products/robot-feelings'],
    ['Tomato Vine', 'https://gardening-tees-gathered.liquid.mock.shop/products/tomato-vine'],
    ['Souvenir Beam', 'https://glow-t-shirts-plain.liquid.mock.shop/products/souvenir-beam'],
    ["Men's T-shirt, several colors", 'https://demostore.mock.shop/products/men-t-shirt'],
  ],
  jacket: [
    ['Leather trucker jacket', 'https://latch-yoke-17e7f596-feed-feel-good-fuel-e35eff31.liquid.mock.shop/products/rivet-line'],
    ['Trench coat', 'https://vintage-clothing-feelgood.liquid.mock.shop/products/rain-check'],
    ['Leather blazer', 'https://latch-yoke-17e7f596.liquid.mock.shop/products/ledger'],
    ['Puffer jacket, several colors', 'https://demostore.mock.shop/products/puffer-jacket'],
    ['Painted denim jacket, photo of the back', 'https://painted-jackets-plain.liquid.mock.shop/products/after-the-crossing'],
  ],
  pants: [
    ['Straight-leg jeans', 'https://everyday-clothing-culture.liquid.mock.shop/products/baseline'],
    ['Cargo trousers', 'https://open-routine-9a66c12e-feed-common-iron-c99e3f8d.liquid.mock.shop/products/field-notes'],
    ['Cropped culottes', 'https://painted-denim-trousers-lightart.liquid.mock.shop/products/half-block'],
    ['Flare jeans, photo of the back', 'https://flare-pants-detail.liquid.mock.shop/products/record-shop'],
  ],
  shoes: [
    ['Low sneaker', 'https://futuristic-footwear-stillness.liquid.mock.shop/products/datum'],
    ['Penny loafer', 'https://comfort-shoes-radiant.liquid.mock.shop/products/library-hour'],
    ['Block-heel pumps', 'https://alternative-footwear-luminous.liquid.mock.shop/products/main-floor'],
    ['Ankle boots, photo of a pair', 'https://strap-seam-4ac5655e-feed-lace-c6c3cf61.liquid.mock.shop/products/side-entry'],
    ['Riding boots, photo of a pair', 'https://strap-seam-4ac5655e-feed-lace-c6c3cf61.liquid.mock.shop/products/rein-line'],
    ['Loafers, photo from the front', 'https://leather-shoes-murmure.liquid.mock.shop/products/keepsake'],
  ],
};

export default function Add() {
  const { session } = useSession();
  const user = session!.user.id;
  const { slot: asked } = useLocalSearchParams<{ slot?: string }>();
  const wanted: Slot = asked === 'pants' || asked === 'jacket' || asked === 'shoes' ? asked : 'shirt';
  const page = WORDS[wanted];
  const [link, setLink] = useState('');
  const [product, setProduct] = useState<Product | null>(null);
  const [own, setOwn] = useState<string | null>(null); // the person's own photo, still only on the phone
  const [color, setColor] = useState<string | undefined>();
  const [slot, setSlot] = useState<Slot | null>(wanted);
  const [length, setLength] = useState<'full' | 'cropped'>('full');
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [style, setStyle] = useState<ShoeStyle | null>(null);
  const [view, setView] = useState<string | undefined>(); // a photo the person picked. Without one, the clearest is used.
  const [spot, setSpot] = useState<Spot | undefined>();
  const [busy, setBusy] = useState<'find' | 'photo' | 'start' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Trying again after a lost connection sends the same upload, so it can't start the same item twice.
  const uploaded = useRef<{ uri: string; path: string } | null>(null);
  useEffect(() => () => { if (own) forgetPhoto(own); }, [own]);

  async function find(address: string) {
    // Store apps often share a sentence with the link inside it.
    const url = address.match(/https:\/\/\S+/)?.[0];
    if (!url) return setMessage('Paste the full link to an item. It starts with https://');
    setBusy('find');
    setMessage(null);
    const found = await findProduct(url);
    setBusy(null);
    if (typeof found === 'string') return setMessage(found);
    setProduct(found);
    setColor(found.colors[0]?.name);
    setSlot(found.kind === null ? wanted : found.kind === 'other' ? null : found.kind);
    setLength(found.length);
    setStyle(found.style);
    look(undefined);
    setSide('front');
  }

  async function pick() {
    setBusy('photo');
    setMessage(null);
    try {
      const photo = await pickPhoto();
      if (photo) {
        setOwn(photo);
        setSlot(wanted);
        setLength('full');
        setSide('front');
        setStyle(null); // no name to go by
        look(undefined);
      }
    } catch (error) {
      void reportError(error);
      setMessage("We couldn't open that photo. Try another one.");
    }
    setBusy(null);
  }

  /** Shows another photo. A mark only means something on the photo it was made on. */
  function look(at: string | undefined) {
    setView(at);
    setSpot(undefined);
  }

  async function start() {
    if (!slot || (slot === 'shoes' && !style)) return;
    setBusy('start');
    setMessage(null);
    const about: About = slot === 'pants' ? { slot, length, side } : slot === 'jacket' ? { slot, side } : slot === 'shoes' ? { slot, style: style!, spot } : { slot };
    // A mark belongs to the photo it's on, so that photo has to be the one used.
    const chosen = slot === 'shoes' ? (view ?? (spot && photo)) : undefined;
    let problem: string | null = null;
    try {
      if (own && uploaded.current?.uri !== own) uploaded.current = { uri: own, path: await uploadPhoto(user, own) };
      const job = await startJob(user, { kind: 'try_on', ...about, ...(own ? { photo: uploaded.current!.path } : { url: product!.source_url, color, view: chosen }) });
      if ('message' in job) problem = job.message;
    } catch (error) {
      void reportError(error);
      problem = "We couldn't upload that photo. Check your internet and try again.";
    }
    setBusy(null);
    if (problem) return setMessage(problem);
    router.dismissTo('/'); // it goes on the body there when it's ready
  }

  function reset() {
    setProduct(null);
    setOwn(null);
    setLink('');
    setMessage(null);
  }

  const photo = own ?? view ?? product?.colors.find((item) => item.name === color)?.photo ?? product?.photos[0]?.url;
  const error = message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null;
  const label = product ? `${product.title}${color ? ` in ${color}` : ''}` : 'Your photo';
  if (product || own) {
    return (
      <Screen>
        {slot === 'shoes' ? (
          <View style={styles.pick}>
            <ShoePhoto uri={photo!} label={label} spot={spot} onSpot={setSpot} />
            {product && product.photos.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.thumbs}>
                {product.photos.map(({ url }, i) => (
                  <Pressable key={url} accessibilityRole="button" accessibilityLabel={`Photo ${i + 1}`} accessibilityState={{ selected: url === photo }} onPress={() => look(url)}>
                    <Image source={{ uri: `${url}${url.includes('?') ? '&' : '?'}width=160` }} style={[styles.thumb, url === photo && styles.on]} />
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <Text kind="caption">{spot ? "We'll use the shoe you marked. Tap the mark to take it away." : 'A side view works best. If the photo shows more than one shoe, tap the one to use.'}</Text>
          </View>
        ) : (
          <Image source={{ uri: photo }} style={styles.photo} resizeMode="contain" accessibilityLabel={label} />
        )}
        <View>
          <Text kind="heading">{product?.title ?? 'Your photo'}</Text>
          {product ? <Text kind="caption">{[product.store, product.price].filter(Boolean).join(' · ')}</Text> : null}
        </View>
        {product && product.colors.length > 1 ? (
          <Choice label="Color" options={product.colors.map(({ name }) => ({ value: name, label: name }))} value={color} onChange={(name) => { setColor(name); look(undefined); }} />
        ) : null}
        {product?.kind === 'other' ? (
          <Text>This looks like something we can&apos;t put on yet. We can put on jackets with sleeves, T-shirts, pants and shoes for now. If we got it wrong, choose what it is.</Text>
        ) : null}
        <Choice label="What it is" options={SLOTS} value={slot} onChange={setSlot} />
        {slot === 'pants' ? <Choice label="Length" options={LENGTHS} value={length} onChange={setLength} /> : null}
        {slot === 'pants' || slot === 'jacket' ? <Choice label="This photo shows the" options={SIDES} value={side} onChange={setSide} /> : null}
        {slot === 'shoes' ? <Choice label={style ? 'Kind of shoe' : 'Choose the kind of shoe'} options={STYLES} value={style} onChange={setStyle} /> : null}
        {error}
        <Button label={slot === 'shoes' ? 'Try them on' : 'Try it on'} busy={busy === 'start'} disabled={busy !== null || !slot || (slot === 'shoes' && !style)} onPress={start} />
        <Button kind="plain" label="Choose something else" disabled={busy !== null} onPress={reset} />
      </Screen>
    );
  }
  return (
    <Screen typing>
      <Text kind="title">{page.title}</Text>
      <Field
        accessibilityLabel="Link to an item"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        keyboardType="url"
        onChangeText={setLink}
        onSubmitEditing={(event) => find(event.nativeEvent.text)}
        placeholder="Paste a link"
        returnKeyType="search"
        value={link}
      />
      {error}
      <Button label="Find it" busy={busy === 'find'} disabled={busy !== null} onPress={() => find(link)} />
      <Button kind="outlined" label="Use a photo" busy={busy === 'photo'} disabled={busy !== null} onPress={pick} />
      <Text kind="caption">{page.tip}</Text>
      <Text kind="heading" style={styles.section}>Try a sample</Text>
      {SAMPLES[wanted].map(([name, url]) => (
        <Pressable key={url} accessibilityRole="button" disabled={busy !== null} onPress={() => { setLink(url); void find(url); }} style={styles.sample}>
          <Text>{name}</Text>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pick: { gap: 12 },
  strip: { marginHorizontal: -24 },
  thumbs: { paddingHorizontal: 24, gap: 8 },
  thumb: { width: 64, height: 64, borderRadius: radius, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.surface },
  on: { borderColor: colors.accent },
  photo: { height: 320, marginHorizontal: -24, backgroundColor: colors.surface },
  section: { marginTop: 16 },
  sample: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.divider },
});
