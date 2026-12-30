import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { useSaved } from '@/lib/saved';
import { displayFont } from '@/theme';

/** First launch, and after deleting the body data. */
export default function Welcome() {
  const { top } = useSafeAreaInsets();
  const { deleted, outfit, keepProfile } = useSaved();
  const [failed, setFailed] = useState(false);
  const kept = outfit ? ' Your saved products were kept.' : '';
  const message = failed
    ? { title: 'That didn’t work', text: 'We couldn’t save your choice on this iPhone. Try again.' }
    : deleted
      ? { title: '✓ Avatar and body data deleted', text: `They’re no longer in Miru on this iPhone.${kept}` }
      : null;
  const spoken = message && `${message.title.replace('✓ ', '')}. ${message.text}`;
  // iPhones don't read new text on their own.
  useEffect(() => {
    if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  return (
    <View style={styles.page}>
      <Image source={require('../../assets/welcome.jpg')} contentFit="cover" contentPosition="top" style={StyleSheet.absoluteFill} accessible={false} />
      <Image source={require('../../assets/logo.svg')} style={[styles.logo, { top: top + 12.5 }]} accessibilityLabel="Miru" accessible />
      <View style={styles.bottom}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.2} style={styles.title}>SEE IT ON YOU.{'\n'}KNOW IT’S REAL.</Text>
        {message ? (
          <View accessible accessibilityLabel={spoken!} style={styles.message}>
            <Text style={styles.messageTitle}>{message.title}</Text>
            <Text style={styles.messageText}>{message.text}</Text>
          </View>
        ) : null}
        <Button kind="black" label="Enter my measurements" onPress={() => router.push('/measurements')} />
        <Button kind="white" label="Try a sample" detail="A made-up person, not you" onPress={() => keepProfile({ kind: 'sample' }).catch(() => setFailed(true))} />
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
  message: { padding: 14, gap: 2, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#FFFFFF' },
  messageTitle: { color: '#000000', fontSize: 17, lineHeight: 23, fontWeight: '700', textAlign: 'center' },
  messageText: { color: '#000000', fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
