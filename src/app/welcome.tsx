import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { signInWithApple } from '@/lib/sign-in';
import { colors, margin, radius } from '@/theme';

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
      <Image source={require('../../assets/welcome.jpg')} style={styles.image} accessible={false} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]} alwaysBounceVertical={false}>
        <View style={styles.panel}>
          <Text kind="title" style={styles.light}>See it on you first</Text>
          <Text style={styles.light}>Try outfits on a 3D version of you.</Text>
          {message ? <Text accessibilityLiveRegion="polite" style={styles.light}>{message}</Text> : null}
          <View style={styles.buttons}>
            {apple && !busy ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                cornerRadius={radius}
                style={styles.apple}
                onPress={continueWithApple}
              />
            ) : null}
            {busy ? <ActivityIndicator color="#FFFFFF" style={styles.apple} /> : null}
            <Button kind="light" label="Continue with email" disabled={busy} onPress={() => router.push('/email')} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.dark },
  image: { position: 'absolute', width: '100%', height: '100%', resizeMode: 'cover' },
  content: { flexGrow: 1, justifyContent: 'flex-end' },
  // Large text grows upwards over the picture, so the words bring their own dark background.
  panel: { padding: margin, paddingTop: 72, gap: 8, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(31, 27, 24, 0) 0px, #1F1B18 72px)' },
  light: { color: '#FFFFFF' },
  buttons: { gap: 12, marginTop: 16 },
  apple: { height: 50, width: '100%' },
});
