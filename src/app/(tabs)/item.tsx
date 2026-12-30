import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, Choices } from '@/components/chip';
import { Row } from '@/components/row';
import { Text } from '@/components/text';
import { bodyChart, pants, shirt } from '@/lib/fixture';
import { fidelity } from '@/lib/outfit';
import { PANTS, useOutfit } from '@/lib/use-outfit';
import { colors, corner, margin } from '@/theme';

const SOURCE = { 'made-up': 'made up', retailer: 'from the store', measured: 'measured' };
const PIECES = {
  shirt: { item: shirt, tab: 'Top', picture: require('../../../assets/fixtures/shirt.webp'), chart: bodyChart && `Body sizes, ${SOURCE[bodyChart.source.kind]}` },
  pants: { item: pants, tab: 'Pants', picture: require('../../../assets/fixtures/pants.webp'), chart: null },
};

/** What is known about each piece, and where it comes from. */
export default function Items() {
  const { top } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { size } = useOutfit();
  const piece = useLocalSearchParams<{ piece?: string }>().piece === 'pants' ? 'pants' : 'shirt';
  const { item, picture, chart } = PIECES[piece];

  return (
    <View style={styles.page}>
      <ScrollView style={styles.card} contentContainerStyle={[styles.content, { paddingTop: top + 8 }]} contentInsetAdjustmentBehavior="never">
        <Choices label="Piece">
          {(['shirt', 'pants'] as const).map((name) => <Chip key={name} radio on={name === piece} label={PIECES[name].tab} onPress={() => router.setParams({ piece: name })} />)}
        </Choices>
        <Image source={picture} contentFit="contain" style={[styles.picture, { height: height * 0.38 }]} accessible accessibilityLabel={`The 3D shape of the ${item.name}, from the front`} />
        <View style={styles.name}>
          <Text kind="title">{item.name}</Text>
          <Text kind="label">Made up, to try Miru with</Text>
        </View>
        <View>
          <Row label="Size" value={piece === 'shirt' ? size : PANTS} />
          <Row label="Color" value={item.colorway} />
          <Row label="Size chart" value={chart ?? `Garment only, ${SOURCE[item.source.kind]}`} />
          <Row label="3D shape" value={fidelity(item).join(' · ')} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  card: { flex: 1, backgroundColor: colors.card, borderBottomLeftRadius: corner, borderBottomRightRadius: corner, borderCurve: 'continuous' },
  content: { flexGrow: 1, paddingHorizontal: margin, paddingBottom: 24, gap: 20, justifyContent: 'space-between' },
  picture: { width: '100%' },
  name: { alignItems: 'center', gap: 4 },
});
