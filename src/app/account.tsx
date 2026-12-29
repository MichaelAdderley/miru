import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Account() {
  const { session } = useSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Forgets the sign-in on this phone. Works without internet too.
  const signOut = () => supabase.auth.signOut({ scope: 'local' });

  async function remove() {
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) {
      setBusy(false);
      return setMessage("We couldn't delete your account. Check your internet and try again.");
    }
    await signOut();
  }

  function confirm() {
    Alert.alert('Delete your account?', "This deletes your account, photos, avatar and saved items. It can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => void remove() },
    ]);
  }

  return (
    <Screen>
      <View>
        <Text kind="heading">Signed in as</Text>
        <Text selectable>{session?.user.email ?? 'Your Apple account'}</Text>
      </View>
      <Button label="Change measurements" disabled={busy} onPress={() => router.push('/measurements')} />
      <Button kind="outlined" label="Sign out" disabled={busy} onPress={signOut} />
      <Button kind="danger" label="Delete account" busy={busy} onPress={confirm} />
      {message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
    </Screen>
  );
}
