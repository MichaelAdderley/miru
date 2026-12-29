import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { reportError } from './errors';
import { supabase } from './supabase';

const OFFLINE = "We couldn't connect. Check your internet and try again.";

/** Each function returns a message to show, or null when it worked. */
export async function sendCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({ email });
  if (!error) return null;
  if (error.status === 429) return 'Please wait a minute before asking for another code.';
  if (error.code === 'email_address_invalid' || error.code === 'validation_failed') return "That email address doesn't look right.";
  return error.status ? "We couldn't send the code. Try again in a few minutes." : OFFLINE;
}

export async function checkCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (!error) return null;
  return error.status ? "That code is wrong or has expired. Check it, or ask for a new one." : OFFLINE;
}

export async function signInWithApple() {
  try {
    // Apple signs the hashed value and Supabase checks it, so a stolen token cannot be reused.
    const nonce = Crypto.randomUUID();
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce),
    });
    if (!credential.identityToken) throw new Error('No identity token');
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce });
    if (error) throw error;
    return null;
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    void reportError(error);
    return "Apple sign-in didn't work. Try again, or continue with email.";
  }
}
