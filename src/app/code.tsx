import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { checkCode, sendCode } from '@/lib/sign-in';

const WAIT_SECONDS = 60;

export default function Code() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [wait, setWait] = useState(WAIT_SECONDS);

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function check(value: string) {
    if (value.length !== 6) return setMessage('Enter all 6 digits.');
    setBusy(true);
    // When this works, the app moves on by itself.
    const problem = await checkCode(email, value);
    setBusy(false);
    setMessage(problem);
    if (problem) setCode('');
  }

  function change(text: string) {
    if (busy) return; // The box stays active so the keyboard doesn't close after a wrong code.
    const digits = text.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) void check(digits);
  }

  async function resend() {
    setWait(WAIT_SECONDS);
    setMessage(await sendCode(email));
  }

  if (!email) return <Redirect href="/email" />;

  return (
    <Screen typing>
      <Text kind="title">Check your email</Text>
      <Text>Enter the 6-digit code we sent to {email}. It can take a minute to arrive.</Text>
      <Field
        accessibilityLabel="6-digit code"
        autoComplete="one-time-code"
        autoFocus
        keyboardType="number-pad"
        onChangeText={change}
        style={{ fontSize: 28, letterSpacing: 8, textAlign: 'center' }}
        textContentType="oneTimeCode"
        value={code}
      />
      {message ? <Text kind="error" accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button label="Sign in" busy={busy} onPress={() => check(code)} />
      <Button kind="plain" label={wait ? `Send a new code in ${wait}s` : 'Send a new code'} disabled={wait > 0} onPress={resend} />
    </Screen>
  );
}
