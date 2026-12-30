import { TiltWarp_400Regular } from '@expo-google-fonts/tilt-warp/400Regular';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Message, Page } from '@/components/page';
import { Text } from '@/components/text';
import { SavedProvider, useOpenStore, useSaved } from '@/lib/saved';
import { displayFont } from '@/theme';

void SplashScreen.preventAutoHideAsync();

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <Page low main={{ label: 'Try again', onPress: retry }}>
      <Message title={'Something\nbroke.'}><Text>Try opening this screen again.</Text></Message>
    </Page>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ [displayFont]: TiltWarp_400Regular });
  const { store, retry } = useOpenStore();
  const done = (fontsLoaded || fontError !== null) && store !== null;
  useEffect(() => {
    if (done) void SplashScreen.hideAsync();
  }, [done]);
  if (!done) return null;
  if (store === 'failed')
    return (
      <Page low main={{ label: 'Try again', onPress: retry }}>
        <Message title={'Couldn’t\nopen it.'}><Text>We couldn’t open your saved data. Nothing was changed or deleted. Try again, or close and reopen Miru.</Text></Message>
      </Page>
    );
  return (
    <SavedProvider db={store.db} found={store.found}>
      <StatusBar style="dark" />
      <Screens />
    </SavedProvider>
  );
}

/** The start screen shows until there is a sample or a person to show clothes on. */
function Screens() {
  const started = useSaved().profile !== null;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={started} redirectTo="welcome"><Stack.Screen name="(tabs)" /></Stack.Protected>
      <Stack.Protected guard={!started} redirectTo="(tabs)"><Stack.Screen name="welcome" /></Stack.Protected>
      <Stack.Screen name="before" />
      <Stack.Screen name="measurements" />
    </Stack>
  );
}
