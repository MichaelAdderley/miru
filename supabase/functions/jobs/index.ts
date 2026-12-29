import type { SupabaseClient } from '@supabase/supabase-js';
import { withSupabase } from '@supabase/server';

import { dispatch, type Job } from '../_shared/dispatch.ts';
import { STYLES } from '../_shared/kinds.ts';
import { findProduct, LinkProblem } from '../_shared/products.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITS = ['KIND_UNAVAILABLE', 'DAILY_LIMIT', 'MONTHLY_LIMIT', 'BUDGET_REACHED'];

class Refused extends Error {}

async function currentAvatar(admin: SupabaseClient, user: string) {
  const { data, error } = await admin.from('avatars').select('id').eq('user_id', user).eq('status', 'approved');
  if (error) throw error;
  if (!data.length) throw new Refused('NO_AVATAR');
  return data[0].id as string;
}

/** What a refit needs: one of the person's own items, and their current avatar. */
async function refitInput(admin: SupabaseClient, user: string, body: { garment_id?: unknown }) {
  if (typeof body.garment_id !== 'string' || !UUID.test(body.garment_id)) throw new Refused('BAD_REQUEST');
  const { data, error } = await admin.from('garments').select('id,slot').eq('id', body.garment_id).eq('user_id', user);
  if (error) throw error;
  if (!data.length) throw new Refused('ITEM_MISSING');
  return { avatar_id: await currentAvatar(admin, user), garment_id: body.garment_id, item_slot: data[0].slot };
}

/** One of the choices, or the first when the app sent nothing. */
function pick<T extends string>(value: unknown, ...choices: T[]): T {
  const choice = value === undefined ? choices[0] : choices.find((each) => each === value);
  if (!choice) throw new Refused('BAD_REQUEST');
  return choice;
}

/** Where the person tapped the photo, as shares of its width and height. */
function tapped(value: unknown): [number, number] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 2 || !value.every((n) => typeof n === 'number' && n >= 0 && n <= 1)) throw new Refused('BAD_REQUEST');
  return value as [number, number];
}

type TryOn = Partial<Record<'url' | 'color' | 'photo' | 'slot' | 'length' | 'side' | 'style' | 'spot' | 'view', unknown>>;

/** What a try-on needs: the person's current avatar, and an item from a link or from their own uploaded photo. */
async function tryOnInput(admin: SupabaseClient, user: string, body: TryOn) {
  const slot = pick(body.slot, 'shirt', 'pants', 'jacket', 'shoes');
  // Which side the photo shows, and how long the pants are. A photo alone can't settle either.
  const about = {
    slot,
    ...((slot === 'pants' || slot === 'jacket') && { side: pick(body.side, 'front', 'back') }),
    ...(slot === 'pants' && { length: pick(body.length, 'full', 'cropped') }),
    ...(slot === 'shoes' && { style: pick(body.style, ...STYLES), spot: tapped(body.spot) }),
  };
  const avatar_id = await currentAvatar(admin, user);
  if (typeof body.photo === 'string') {
    // Only a photo in the person's own folder, so nobody can use someone else's.
    const [folder, file, ...rest] = body.photo.split('/');
    if (folder !== user || rest.length || !/^[\w-]+\.jpg$/.test(file ?? '')) throw new Refused('BAD_REQUEST');
    return { avatar_id, garment: { ...about, title: 'Your photo', image_path: body.photo } };
  }
  if (typeof body.url !== 'string' || body.url.length > 2000) throw new Refused('BAD_LINK');
  const product = await findProduct(body.url);
  const color = product.colors.find((item) => item.name === body.color);
  // A photo the person picked has to be one of this item's own, so no other address is ever opened.
  const chosen = [...product.photos, ...product.colors.map((item) => ({ url: item.photo, alt: '' }))].find((photo) => photo.url === body.view);
  if (body.view !== undefined && !chosen) throw new Refused('BAD_REQUEST');
  const lead = chosen ?? (color && { url: color.photo, alt: '' });
  const { source_url, store, title, price } = product;
  return {
    avatar_id,
    garment: {
      ...about, source_url, store, title, price, color: color?.name, image_url: (lead ?? product.photos[0]).url, chosen: chosen && true,
      photos: lead ? [lead, ...product.photos.filter((photo) => photo.url !== lead.url)] : product.photos,
    },
  };
}

/** Starts a job for the signed-in person. Sending the same key again returns the same job. */
export default {
  fetch: withSupabase({ auth: 'user' }, async (req, { supabaseAdmin, userClaims }) => {
    if (req.method !== 'POST') return Response.json({ code: 'METHOD' }, { status: 405 });
    const body = await req.json().catch(() => null);
    if (typeof body?.kind !== 'string' || !UUID.test(body?.key ?? '')) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
    const user = userClaims!.id;

    let input = {};
    try {
      if (body.kind === 'try_on') input = await tryOnInput(supabaseAdmin, user, body);
      if (body.kind === 'refit') input = await refitInput(supabaseAdmin, user, body);
    } catch (error) {
      if (error instanceof Refused) return Response.json({ code: error.message }, { status: 422 });
      if (error instanceof LinkProblem) return Response.json({ code: error.code }, { status: 422 });
      return Response.json({ code: 'STORE_UNREACHABLE' }, { status: 502 });
    }

    const { data, error } = await supabaseAdmin.rpc('create_job', { p_user: user, p_kind: body.kind, p_key: body.key, p_input: input });
    if (error) {
      const code = LIMITS.find((name) => error.message.includes(name));
      if (!code) console.error('create_job failed', error.code);
      return Response.json({ code: code ?? 'SERVER' }, { status: code ? 429 : 500 });
    }
    const job = data as unknown as Job;
    // The job is saved, so if starting it fails here the sweep starts it within a minute or two.
    if (job.status === 'queued') await dispatch(supabaseAdmin, job.id).catch(() => console.error('dispatch failed', job.id));
    return Response.json({ id: job.id });
  }),
};
