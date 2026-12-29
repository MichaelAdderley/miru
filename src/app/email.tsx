import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { sendCode } from '@/lib/sign-in';

export default function Email() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function next() {
    const address = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(address)) return setMessage('Enter your full email address, such as name@example.com.');
    setBusy(true);
    const problem = await sendCode(address);
    setBusy(false);
    setMessage(problem);
    if (!problem) router.push({ pathname: '/code', params: { email: address } });
  }

  return (
    <Screen typing>
      <Text kind="title">What&apos;s your email?</Text>
      <Text>We&apos;ll send you a 6-digit code. There&apos;s no password.</Text>
      <Field
        accessibilityLabel="Email address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        autoFocus
        editable={!busy}
        keyboardType="email-address"
        onChangeText={setEmail}
        onSubmitEditing={next}
        placeholder="name@example.com"
        returnKeyType="send"
        textContentType="emailAddress"
        value={email}
      />
      {message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button label="Send code" busy={busy} onPress={next} />
    </Screen>
  );
}
