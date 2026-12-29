import type { SupabaseClient } from '@supabase/supabase-js';

import { env } from './env.ts';

export type Job = { id: string; user_id: string; kind: string; status: string; attempt: number; input: Record<string, any> };

const EXTENSION: Record<string, string> = { test: 'txt' };
const PHOTO_SECONDS = 1800;

/** What the worker needs for this job. Returns a code when the job can't be done. */
async function workerInput(admin: SupabaseClient, job: Job): Promise<object | string> {
  if (job.kind === 'avatar') {
    const { data, error } = await admin.from('measurements').select('height_cm,weight_kg,chest_cm,waist_cm,hips_cm').eq('user_id', job.user_id);
    if (error) throw error;
    const m = data[0];
    if (!m) return 'NO_MEASUREMENTS';
    return { body: { height: Number(m.height_cm), weight: Number(m.weight_kg), chest: Number(m.chest_cm), waist: Number(m.waist_cm), hips: Number(m.hips_cm) } };
  }
  if (job.kind === 'try_on') {
    const { data, error } = await admin.from('avatars').select('shape').eq('id', job.input.avatar_id).eq('user_id', job.user_id);
    if (error) throw error;
    if (!data[0]?.shape) return 'NO_AVATAR';
    const { photos, image_path, color, slot = 'shirt', length, side, style, spot } = job.input.garment;
    const item = { shape: data[0].shape, slot, length, side, style, spot };
    if (!image_path) return { ...item, photos, first_leads: Boolean(color ?? job.input.garment.chosen) };
    const link = await admin.storage.from('garments').createSignedUrl(image_path, PHOTO_SECONDS);
    if (link.error) return 'PHOTO_MISSING';
    return { ...item, photos: [{ url: link.data.signedUrl, alt: '' }], first_leads: false };
  }
  if (job.kind === 'refit') {
    const [body, item] = await Promise.all([
      admin.from('avatars').select('shape').eq('id', job.input.avatar_id).eq('user_id', job.user_id),
      admin.from('try_ons').select('model_path').eq('garment_id', job.input.garment_id).eq('user_id', job.user_id),
    ]);
    if (body.error ?? item.error) throw body.error ?? item.error;
    if (!body.data![0]?.shape) return 'NO_AVATAR';
    if (!item.data![0]) return 'ITEM_MISSING';
    const link = await admin.storage.from('models').createSignedUrl(item.data![0].model_path, PHOTO_SECONDS);
    if (link.error) return 'ITEM_MISSING';
    return { shape: body.data![0].shape, slot: job.input.item_slot ?? 'shirt', layer: link.data.signedUrl };
  }
  return {};
}

/** Starts a waiting job on Modal. Does nothing if another request already started it. */
export async function dispatch(admin: SupabaseClient, jobId: string) {
  const { data, error } = await admin.rpc('begin_attempt', { p_job: jobId });
  if (error) throw error;
  const job = (data as Job[])[0];
  if (!job) return;

  const fail = (code: string, cost: number | null, retry: boolean) =>
    admin.rpc('finish_attempt', {
      p_job: job.id, p_attempt: job.attempt, p_ok: false, p_error: code, p_cost_cents: cost, p_retry: retry,
    });

  const url = env('WORKER_URL');
  if (!url) return void (await fail('NOT_CONFIGURED', 0, false));

  let input: object | string;
  try {
    input = await workerInput(admin, job);
  } catch {
    return void (await fail('SERVER', 0, true));
  }
  if (typeof input === 'string') return void (await fail(input, 0, false));

  // The worker gets a link to upload one file, so it never holds a database key.
  const path = `${job.user_id}/${job.id}-${job.attempt}.${EXTENSION[job.kind] ?? 'glb'}`;
  const upload = await admin.storage.from('models').createSignedUploadUrl(path);
  if (upload.error) return void (await fail('STORAGE', 0, true));

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Modal-Key': env('WORKER_TOKEN_ID') ?? '',
        'Modal-Secret': env('WORKER_TOKEN_SECRET') ?? '',
      },
      body: JSON.stringify({ job_id: job.id, attempt: job.attempt, kind: job.kind, input, path, upload_url: upload.data.signedUrl }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return; // It may have started, so wait for its report. The sweep steps in if none comes.
  }
  // A refusal (4xx) cost nothing. After a server error it may have run, so keep the cost reserved.
  if (!response.ok) await fail('WORKER_REFUSED', response.status < 500 ? 0 : null, true);
}
