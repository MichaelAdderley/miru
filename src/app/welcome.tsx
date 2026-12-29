import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { signInWithApple } from '@/lib/sign-in';
import { displayFont } from '@/theme';

export default function Welcome() {
  const insets = useSafeAreaInsets();
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void AppleAuthentication.isAvailableAsync().then(setApple);
  }, []);

  async function continueWithApple() {
    if (busy) return;
    setBusy(true);
    setMessage(await signInWithApple());
    setBusy(false);
  }

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <Image source={require('../../assets/welcome.jpg')} contentFit="cover" contentPosition="top" style={StyleSheet.absoluteFill} accessible={false} />
      <Image source={require('../../assets/logo.svg')} style={[styles.logo, { top: insets.top + 12.5 }]} accessibilityLabel="Miru" accessible />
      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 14) + 10 }]}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.2} style={styles.title}>SEE IT ON YOU.{'\n'}KNOW IT’S REAL.</Text>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        <Button kind="black" label="Continue with Email" disabled={busy} onPress={() => router.push('/email')} />
        {apple && !busy ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
            cornerRadius={14}
            style={styles.apple}
            onPress={continueWithApple}
          />
        ) : null}
        {busy ? <ActivityIndicator color="#000000" style={[styles.apple, styles.waiting]} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000000' },
  logo: { position: 'absolute', alignSelf: 'center', width: 45.617, height: 35.2176 },
  bottom: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 16, gap: 8 },
  // In the design the words sit 9 points right of the middle.
  title: { left: 9, marginBottom: 7, fontFamily: displayFont, fontSize: 34, lineHeight: 34, color: '#FFFFFF', textAlign: 'center' },
  message: { padding: 12, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#FFFFFF', color: '#000000', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  apple: { height: 54, width: '100%' },
  waiting: { backgroundColor: '#FFFFFF', borderRadius: 14, borderCurve: 'continuous' },
});
