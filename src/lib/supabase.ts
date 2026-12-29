import 'expo-sqlite/localStorage/install';

import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

let renewing = false;
/** The server refused this sign-in. Renew it, or if that is refused too, go back to the welcome screen. */
async function renew() {
  if (renewing) return;
  renewing = true;
  try {
    const { error } = await supabase.auth.refreshSession();
    if (error && !isAuthRetryableFetchError(error)) await supabase.auth.signOut({ scope: 'local' });
  } finally {
    renewing = false;
  }
}

const fetchAndRenew: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (response.status === 401 && !address.includes('/auth/v1/')) void renew();
  return response;
};

export const supabase = createClient(url || 'http://not-configured.invalid', key || 'none', {
  auth: { storage: localStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  global: { fetch: fetchAndRenew },
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
