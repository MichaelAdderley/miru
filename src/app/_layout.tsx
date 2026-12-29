import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { TiltWarp_400Regular } from '@expo-google-fonts/tilt-warp/400Regular';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { reportError } from '@/lib/errors';
import { SessionProvider, useSession } from '@/lib/session';
import { isConfigured } from '@/lib/supabase';
import { colors, displayFont, headingFont } from '@/theme';

void SplashScreen.preventAutoHideAsync();

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    void SplashScreen.hideAsync();
    void reportError(error);
  }, [error]);
  return (
    <Screen>
      <Text kind="title">Something went wrong</Text>
      <Text>Your saved items are safe. Try opening this screen again.</Text>
      <Button label="Try again" onPress={retry} />
    </Screen>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ [headingFont]: BarlowCondensed_600SemiBold, [displayFont]: TiltWarp_400Regular });
  if (!fontsLoaded && !fontError) return null;
  if (!isConfigured) return <NotConfigured />;
  return (
    <SessionProvider>
      <StatusBar style="auto" />
      <Navigator />
    </SessionProvider>
  );
}

function Navigator() {
  const { ready, session } = useSession();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.accent,
        headerTitleStyle: { fontFamily: headingFont, color: colors.title },
        headerBackButtonDisplayMode: 'minimal',
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Protected guard={session !== null} redirectTo="welcome">
        <Stack.Screen name="index" options={{ title: 'Home', headerShown: false }} />
        <Stack.Screen name="account" options={{ title: 'Account' }} />
        <Stack.Screen name="measurements" options={{ title: '' }} />
        <Stack.Screen name="add" options={{ title: '' }} />
      </Stack.Protected>
      <Stack.Protected guard={session === null} redirectTo="index">
        <Stack.Screen name="welcome" options={{ title: 'Welcome', headerShown: false }} />
        <Stack.Screen name="email" options={{ title: '' }} />
        <Stack.Screen name="code" options={{ title: '' }} />
      </Stack.Protected>
    </Stack>
  );
}

function NotConfigured() {
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <Screen>
      <Text kind="title" style={{ marginTop: 80 }}>Not connected yet</Text>
      <Text>Add the Supabase address and publishable key to .env.local, then restart. SETUP.md has the steps.</Text>
    </Screen>
  );
}
