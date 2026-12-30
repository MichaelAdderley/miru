import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Circle } from '@/components/chip';
import { Page } from '@/components/page';
import { Row } from '@/components/row';
import { Text } from '@/components/text';
import { useSaved } from '@/lib/saved';

/** What happens to body data, before anyone adds any. Also the privacy page in settings. */
export default function Before() {
  const mine = useSaved().profile?.kind === 'mine';
  return (
    <Page
      header={<Circle icon="back" label="Back" onPress={() => router.back()} />}
      main={mine ? { label: 'Done', onPress: () => router.back() } : { label: 'Use a tape measure', onPress: () => router.push('/measurements') }}>
      <View style={styles.page}>
        <Text kind="headline" adjustsFontSizeToFit numberOfLines={2} style={styles.title}>{'Your body.\nYour phone.'}</Text>
        <View>
          <Row label="Measurements" value="Saved on this iPhone" />
          <Row label="iPhone backups" value="May include them" />
          <Row label="Account" value="Not needed" />
          <Row label="Internet" value="Not needed" />
          <Row label="Training AI on you" value="Never" />
        </View>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'space-between', gap: 32 },
  title: { marginTop: 24 },
});
