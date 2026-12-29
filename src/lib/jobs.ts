import { FunctionsHttpError } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { reportError } from './errors';
import { supabase } from './supabase';

export type Job = {
  id: string;
  kind: 'test' | 'avatar' | 'try_on' | 'refit';
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  attempt: number;
  request_key: string;
  result: { path: string } | null;
  error_code: string | null;
  slot: string | null;
  garment_id: string | null;
  avatar_id: string | null;
  created_at: string;
};

type Side = 'front' | 'back';
export type ShoeStyle = 'sneaker' | 'hightop' | 'laceup' | 'loafer' | 'flat' | 'heel' | 'boot' | 'tallboot' | 'slide' | 'sandal';
/** What to make. A photo can't settle which side it shows, or how long pants are, so the person says. `spot` is the shoe they tapped, as shares of the photo's width and height. */
export type About = { slot: 'shirt' } | { slot: 'shoes'; style: ShoeStyle; spot?: [number, number] } | { slot: 'jacket'; side: Side } | { slot: 'pants'; length: 'full' | 'cropped'; side: Side };
export type JobRequest = { kind: 'avatar' } | ({ kind: 'try_on' } & About & ({ url: string; color?: string; view?: string } | { photo: string })) | { kind: 'refit'; garment_id: string };

/** What to say for each code from the server. */
export const MESSAGES: Record<string, string> = {
  DAILY_LIMIT: "You've reached today's limit. Try again tomorrow.",
  MONTHLY_LIMIT: "You've reached this month's limit.",
  BUDGET_REACHED: "Miru has reached this month's limit. Your saved items still work.",
  KIND_UNAVAILABLE: "This isn't available yet.",
  BAD_LINK: "That doesn't look like a product link. Open the item's own page and copy its address.",
  STORE_NOT_SUPPORTED: "We can't read links from this store yet. Upload a photo instead.",
  PRODUCT_NOT_FOUND: "We couldn't find that item. Check the link, or upload a photo instead.",
  STORE_UNREACHABLE: "The store isn't answering. Try again in a minute, or upload a photo instead.",
  NO_AVATAR: 'Add your measurements first.',
  NO_MEASUREMENTS: 'Add your measurements first.',
  BODY_MISMATCH: "Those measurements don't fit together. Check each one and try again.",
  NO_SHIRT_PHOTO: "We couldn't find a clear front view of a T-shirt. Try another shirt or a photo that shows the whole front.",
  NO_PANTS_PHOTO: "We couldn't find a clear view of one pair of pants. Try a photo that shows both legs from waist to hem, with a gap between them.",
  NO_JACKET_PHOTO: "We couldn't find a clear view of one jacket with long sleeves. Try a photo that shows all of it, from collar to hem.",
  NO_SHOE_PHOTO: "We couldn't find a clear shoe. Try a photo that shows one whole shoe from the side.",
  ITEM_MISSING: "We couldn't find that item any more.",
  PHOTO_MISSING: "That photo isn't available any more. Choose it again.",
};

export const problem = (job: Job) => MESSAGES[job.error_code ?? ''] ?? "That didn't work. Try again.";
export const isWorking = (job: Job) => job.status === 'queued' || job.status === 'running';

const COLUMNS = 'id,kind,status,attempt,request_key,result,error_code,slot,garment_id,avatar_id,created_at';
const LINK_SECONDS = 300;
const pendingKey = (userId: string) => `pending-job:${userId}`;

/** The person's recent jobs, kept up to date from the server. Nothing depends on the app staying open. */
export function useJobs(userId: string) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from('jobs')
      .select(COLUMNS)
      .order('created_at', { ascending: false })
      .limit(30);
    setOffline(Boolean(error));
    if (error) return;
    const rows = data as Job[];
    if (rows.some((job) => job.request_key === readPending(userId)?.key)) localStorage.removeItem(pendingKey(userId));
    setJobs(rows);
  }, [userId]);

  const working = jobs?.some(isWorking) ?? false;

  useEffect(() => {
    const timer = working || offline ? setInterval(refresh, 2000) : undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh, working, offline]);
  useFocusEffect(useCallback(() => void refresh(), [refresh]));

  return { jobs, offline, refresh };
}

type Pending = { key: string; request: string };
function readPending(userId: string): Pending | null {
  try {
    return JSON.parse(localStorage.getItem(pendingKey(userId)) ?? 'null') as Pending | null;
  } catch {
    return null;
  }
}

/** Asks the server to start a job. Returns its ID, or a message to show. */
export async function startJob(userId: string, body: JobRequest): Promise<{ id: string } | { message: string }> {
  // The key is saved before asking. If the reply is lost, asking for the same thing again finds the same job instead of paying twice.
  const request = JSON.stringify(body);
  const pending = readPending(userId);
  const key = pending?.request === request ? pending.key : Crypto.randomUUID();
  localStorage.setItem(pendingKey(userId), JSON.stringify({ key, request } satisfies Pending));
  const { data, error } = await supabase.functions.invoke('jobs', { body: { ...body, key }, timeout: 40_000 });
  if (error instanceof FunctionsHttpError) {
    const { code } = await error.context.json().catch(() => ({ code: '' }));
    if (MESSAGES[code]) {
      localStorage.removeItem(pendingKey(userId));
      return { message: MESSAGES[code] };
    }
    void reportError(error);
    return { message: 'Something went wrong. Try again.' };
  }
  if (error) return { message: "We couldn't connect. Try again, and we'll carry on from here." };
  localStorage.removeItem(pendingKey(userId));
  return { id: (data as { id: string }).id };
}

/** A private link to one of the person's own files. It stops working after five minutes. */
export async function fileLink(path: string) {
  const { data, error } = await supabase.storage.from('models').createSignedUrl(path, LINK_SECONDS);
  if (error) throw error;
  return data.signedUrl;
}
