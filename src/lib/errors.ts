import Constants from 'expo-constants';

import { cleanError } from './clean-error';
import { isConfigured, supabase } from './supabase';

/** Saves a cleaned error report to our own database. Only works while signed in, and never throws. */
export async function reportError(error: unknown) {
  if (!isConfigured) return;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const { summary, stack } = cleanError(error);
    await supabase.rpc('report_error', { p_summary: summary, p_stack: stack, p_version: Constants.expoConfig?.version ?? null });
  } catch {
    // Reporting must never cause a second problem.
  }
}

type Handler = (error: unknown, isFatal?: boolean) => void;
const tools = (globalThis as { ErrorUtils?: { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void } }).ErrorUtils;
const previous = tools?.getGlobalHandler();
tools?.setGlobalHandler((error, isFatal) => {
  void reportError(error);
  previous?.(error, isFatal);
});
