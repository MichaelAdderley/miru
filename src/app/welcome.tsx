import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text as NativeText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Message, Page } from '@/components/page';
import { Text } from '@/components/text';
import { useSaved } from '@/lib/saved';
import { displayFont } from '@/theme';

const FAILED = 'We couldn’t save your choice on this iPhone. Try again.';

/** First launch, and after deleting the body data. */
export default function Welcome() {
  const { top } = useSafeAreaInsets();
  const { deleted, outfit, keepProfile } = useSaved();
  const [failed, setFailed] = useState(false);
  const [seen, setSeen] = useState(false);
  const gone = deleted && !seen ? `Your avatar and body data are no longer in Miru on this iPhone.${outfit ? ' Your saved product links are still here.' : ''}` : null;
  // iPhones don't read new text on their own.
  const spoken = gone ?? (failed ? FAILED : null);
  useEffect(() => {
    if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  if (gone)
    return (
      <Page low second={{ label: 'Done', onPress: () => setSeen(true) }} main={{ label: 'Create my avatar', onPress: () => router.push('/before') }}>
        <Message title={'All\ngone.'}><Text>{gone}</Text></Message>
      </Page>
    );
  return (
    <View style={styles.page}>
      <Image source={require('../../assets/welcome.jpg')} contentFit="cover" contentPosition="top" style={StyleSheet.absoluteFill} accessible={false} />
      <Image source={require('../../assets/logo.svg')} style={[styles.logo, { top: top + 12.5 }]} accessibilityLabel="Miru" accessible />
      <View style={styles.bottom}>
        <NativeText accessibilityRole="header" maxFontSizeMultiplier={1.2} style={styles.title}>SEE IT ON YOU.{'\n'}KNOW IT’S REAL.</NativeText>
        {failed ? <View style={styles.message}><Text kind="error">{FAILED}</Text></View> : null}
        <Button kind="black" label="Create my avatar" onPress={() => router.push('/before')} />
        <Button kind="white" label="Try a sample" spoken="Try a sample. A made-up person, not you." onPress={() => keepProfile({ kind: 'sample' }).catch(() => setFailed(true))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000000' },
  logo: { position: 'absolute', alignSelf: 'center', width: 45.617, height: 35.2176 },
  bottom: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 16, paddingBottom: 72, gap: 8 },
  // In the design the words sit 9 points right of the middle.
  title: { left: 9, marginBottom: 7, fontFamily: displayFont, fontSize: 34, lineHeight: 34, color: '#FFFFFF', textAlign: 'center' },
  message: { padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#FFFFFF', alignItems: 'center' },
});
