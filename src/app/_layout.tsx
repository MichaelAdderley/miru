import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { TiltWarp_400Regular } from '@expo-google-fonts/tilt-warp/400Regular';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { SavedProvider, useOpenStore, useSaved } from '@/lib/saved';
import { displayFont, headingFont } from '@/theme';

void SplashScreen.preventAutoHideAsync();

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <Screen>
      <Text kind="title">Something went wrong</Text>
      <Text>Try opening this screen again.</Text>
      <Button label="Try again" onPress={retry} />
    </Screen>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ [headingFont]: BarlowCondensed_600SemiBold, [displayFont]: TiltWarp_400Regular });
  const { store, retry } = useOpenStore();
  const done = (fontsLoaded || fontError !== null) && store !== null;
  useEffect(() => {
    if (done) void SplashScreen.hideAsync();
  }, [done]);
  if (!done) return null;
  if (store === 'failed')
    return (
      <Screen>
        <Text kind="title">We couldn’t open your saved data</Text>
        <Text>Nothing was changed or deleted. Try again, or close and reopen Miru.</Text>
        <Button label="Try again" onPress={retry} />
      </Screen>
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
      <Stack.Protected guard={started}><Stack.Screen name="index" /></Stack.Protected>
      <Stack.Protected guard={!started}><Stack.Screen name="welcome" /></Stack.Protected>
      <Stack.Screen name="measurements" />
    </Stack>
  );
}
