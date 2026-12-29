import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { CALLBACK_SECRET, PUBLISHABLE, SECRET, startBackend } from './local-backend.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let ann: SupabaseClient, bob: SupabaseClient, annId: string, bobId: string;

async function person(email: string) {
  const client = createClient(backend.url, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } });
  await client.auth.signInWithOtp({ email });
  const { data, error } = await client.auth.verifyOtp({ email, token: backend.codes.get(email)!, type: 'email' });
  assert.equal(error, null);
  return { client, id: data.user!.id };
}
const start = (client: SupabaseClient, key = randomUUID()) => client.functions.invoke('jobs', { body: { kind: 'test', key } });
const status = async (client: SupabaseClient, id: string) => (await client.from('jobs').select('status,attempt,error_code,result').eq('id', id)).data?.[0];
async function settled(client: SupabaseClient, id: string) {
  for (let i = 0; i < 100; i++) {
    const job = await status(client, id);
    if (job && ['succeeded', 'failed'].includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job never finished');
}
const sweep = (key = SECRET) => fetch(`${backend.url}/functions/v1/job-sweep`, { method: 'POST', headers: { apikey: key } });
function callback(report: object, { secret = CALLBACK_SECRET, age = 0 } = {}) {
  const body = JSON.stringify(report);
  const stamp = String(Math.floor(Date.now() / 1000) - age);
  return fetch(`${backend.url}/functions/v1/job-callback`, {
    method: 'POST', body,
    headers: { 'X-Timestamp': stamp, 'X-Signature': createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex') },
  });
}

before(async () => {
  backend = await startBackend();
  await backend.pool.query('update public.job_kinds set enabled = true');
});
after(() => backend.stop());
beforeEach(async () => {
  await backend.pool.query('truncate auth.users, public.spend, storage.objects cascade');
  await backend.worker({ mode: 'ok', delay: 0.1 });
  const first = await person('ann@example.com');
  [ann, annId] = [first.client, first.id];
  ({ client: bob, id: bobId } = await person('bob@example.com'));
});

test('a job runs, and only its owner can open the file', async () => {
  const { data } = await start(ann);
  const job = await settled(ann, data.id);
  assert.equal(job.status, 'succeeded');
  const link = await ann.storage.from('models').createSignedUrl(job.result.path, 60);
  assert.match(await (await fetch(link.data!.signedUrl)).text(), /finished/);
  assert.notEqual((await fetch(link.data!.signedUrl.replace(/token=\d/, 'token=9'))).status, 200);
  assert.equal(await status(bob, data.id), undefined);
  assert.notEqual((await bob.storage.from('models').createSignedUrl(job.result.path, 60)).error, null);
});

const ask = (client: SupabaseClient, body: object) => client.functions.invoke('jobs', { body: { key: randomUUID(), ...body } });
const refusal = async (reply: { error: any }) => (await reply.error.context.json()).code;
const BODY = { height_cm: 170, weight_kg: 70, chest_cm: 95, waist_cm: 80, hips_cm: 97 };

test('measurements become an avatar, and an uploaded photo becomes a try-on', async () => {
  assert.equal(await refusal(await ask(ann, { kind: 'try_on', photo: `${annId}/a.jpg` })), 'NO_AVATAR');
  const empty = await settled(ann, (await ask(ann, { kind: 'avatar' })).data.id);
  assert.deepEqual([empty.status, empty.attempt, empty.error_code], ['failed', 1, 'NO_MEASUREMENTS']);

  assert.equal((await ann.from('measurements').upsert({ user_id: annId, ...BODY, chest_cm: 90 })).error, null);
  assert.equal((await ann.from('measurements').upsert({ user_id: annId, ...BODY })).error, null);
  const avatar = await settled(ann, (await ask(ann, { kind: 'avatar' })).data.id);
  assert.deepEqual(Object.keys(avatar.result), ['path']);

  const photo = `${annId}/a.jpg`;
  assert.equal((await ann.storage.from('garments').upload(photo, Buffer.from('jpeg'), { contentType: 'image/jpeg' })).error, null);
  const { data } = await ask(ann, { kind: 'try_on', photo });
  assert.equal((await settled(ann, data.id)).status, 'succeeded');
  const { seen } = await backend.worker({});
  assert.deepEqual(seen.avatar, { body: { height: 170, weight: 70, chest: 95, waist: 80, hips: 97 } });
  assert.equal(seen.try_on.shape.length, 55);
  assert.equal(await (await fetch(seen.try_on.photos[0].url)).text(), 'jpeg');
  assert.equal((await ann.from('try_ons').select('job_id')).data![0].job_id, data.id);
  assert.deepEqual((await bob.from('try_ons').select('job_id')).data, []);
});

test('a saved item is refitted to a new body without its photo, and only by its owner', async () => {
  await ann.from('measurements').upsert({ user_id: annId, ...BODY });
  await settled(ann, (await ask(ann, { kind: 'avatar' })).data.id);
  const photo = `${annId}/a.jpg`;
  await ann.storage.from('garments').upload(photo, Buffer.from('jpeg'), { contentType: 'image/jpeg' });
  const first = await settled(ann, (await ask(ann, { kind: 'try_on', photo })).data.id);
  const item = (await ann.from('garments').select('id,slot')).data![0];
  assert.equal(item.slot, 'shirt');
  assert.deepEqual((await ann.from('profiles').select('wearing')).data, [{ wearing: [item.id] }]);

  assert.equal(await refusal(await ask(bob, { kind: 'refit', garment_id: item.id })), 'ITEM_MISSING');
  assert.equal(await refusal(await ask(ann, { kind: 'refit', garment_id: 'x' })), 'BAD_REQUEST');
  await settled(ann, (await ask(ann, { kind: 'avatar' })).data.id);
  const { data } = await ask(ann, { kind: 'refit', garment_id: item.id });
  const second = await settled(ann, data.id);
  const { seen } = await backend.worker({});
  assert.deepEqual(Object.keys(seen.refit).sort(), ['layer', 'shape', 'slot']);
  assert.ok(seen.refit.layer.includes(first.result.path));
  const avatar = (await ann.from('avatars').select('id').eq('status', 'approved')).data![0].id;
  assert.deepEqual((await ann.from('try_ons').select('avatar_id,model_path')).data, [{ avatar_id: avatar, model_path: second.result.path }]);
  assert.deepEqual((await ann.from('jobs').select('garment_id,avatar_id').eq('id', data.id)).data, [{ garment_id: item.id, avatar_id: avatar }]);

  assert.equal((await ann.from('outfits').insert({ garments: [item.id] })).error, null);
  const outfit = (await ann.from('outfits').select('id,garments')).data![0];
  assert.deepEqual(outfit.garments, [item.id]);
  assert.equal((await ann.from('profiles').update({ wearing: [] }).eq('user_id', annId)).error, null);
  assert.equal((await ann.from('outfits').delete().eq('id', outfit.id)).error, null);
  assert.deepEqual((await ann.from('outfits').select('id')).data, []);
});

test('pants keep their length and side, and are refitted as pants', async () => {
  await backend.pool.query(`insert into public.avatars (user_id, version, status, model_path, shape) values ($1, 1, 'approved', 'x', '[1]')`, [annId]);
  const photo = `${annId}/a.jpg`;
  await ann.storage.from('garments').upload(photo, Buffer.from('jpeg'), { contentType: 'image/jpeg' });
  await settled(ann, (await ask(ann, { kind: 'try_on', photo, slot: 'pants', length: 'cropped', side: 'back' })).data.id);
  const item = (await ann.from('garments').select('id,slot')).data![0];
  assert.equal(item.slot, 'pants');
  await settled(ann, (await ask(ann, { kind: 'refit', garment_id: item.id })).data.id);
  const { seen } = await backend.worker({});
  assert.deepEqual([seen.try_on.slot, seen.try_on.length, seen.try_on.side, seen.refit.slot], ['pants', 'cropped', 'back', 'pants']);
  for (const wrong of [{ slot: 'hat' }, { slot: 'pants', length: 'long' }, { slot: 'pants', side: 1 }]) {
    assert.equal(await refusal(await ask(ann, { kind: 'try_on', photo, ...wrong })), 'BAD_REQUEST');
  }
  assert.equal((await ann.from('outfits').insert({ garments: [item.id], tucked: true })).error, null);
  assert.equal((await ann.from('profiles').update({ tucked: true }).eq('user_id', annId)).error, null);
  assert.deepEqual((await ann.from('outfits').select('tucked')).data, [{ tucked: true }]);
  assert.deepEqual((await ann.from('profiles').select('tucked')).data, [{ tucked: true }]);
});

test('jackets keep their side, and can be saved open', async () => {
  await backend.pool.query(`insert into public.avatars (user_id, version, status, model_path, shape) values ($1, 1, 'approved', 'x', '[1]')`, [annId]);
  const photo = `${annId}/a.jpg`;
  await ann.storage.from('garments').upload(photo, Buffer.from('jpeg'), { contentType: 'image/jpeg' });
  await settled(ann, (await ask(ann, { kind: 'try_on', photo, slot: 'jacket', side: 'back' })).data.id);
  const item = (await ann.from('garments').select('id,slot')).data![0];
  await settled(ann, (await ask(ann, { kind: 'refit', garment_id: item.id })).data.id);
  const { seen } = await backend.worker({});
  assert.deepEqual([item.slot, seen.try_on.slot, seen.try_on.side, seen.try_on.length, seen.refit.slot], ['jacket', 'jacket', 'back', undefined, 'jacket']);
  assert.equal(await refusal(await ask(ann, { kind: 'try_on', photo, slot: 'jacket', side: 'left' })), 'BAD_REQUEST');
  assert.deepEqual((await ann.from('profiles').select('jacket_open')).data, [{ jacket_open: false }]);
  assert.equal((await ann.from('profiles').update({ jacket_open: true }).eq('user_id', annId)).error, null);
  assert.equal((await ann.from('outfits').insert({ garments: [item.id], tucked: false, jacket_open: true })).error, null);
  assert.deepEqual((await ann.from('profiles').select('jacket_open')).data, [{ jacket_open: true }]);
  assert.deepEqual((await ann.from('outfits').select('jacket_open')).data, [{ jacket_open: true }]);
});

test('shoes keep their kind and the tapped spot, and their owner can switch the shape', async () => {
  await backend.pool.query(`insert into public.avatars (user_id, version, status, model_path, shape) values ($1, 1, 'approved', 'x', '[1]')`, [annId]);
  const photo = `${annId}/a.jpg`;
  await ann.storage.from('garments').upload(photo, Buffer.from('jpeg'), { contentType: 'image/jpeg' });
  const job = await settled(ann, (await ask(ann, { kind: 'try_on', photo, slot: 'shoes', style: 'boot', spot: [0.25, 0.75] })).data.id);
  assert.deepEqual(Object.keys(job.result), ['path']);
  const item = (await ann.from('garments').select('id,slot,made_from')).data![0];
  assert.deepEqual([item.slot, item.made_from], ['shoes', 'photo']);
  await settled(ann, (await ask(ann, { kind: 'refit', garment_id: item.id })).data.id);
  const { seen } = await backend.worker({});
  assert.deepEqual([seen.try_on.slot, seen.try_on.style, seen.try_on.spot, seen.try_on.side, seen.refit.slot], ['shoes', 'boot', [0.25, 0.75], undefined, 'shoes']);
  for (const wrong of [{ style: 'skate' }, { spot: [0.5] }, { spot: [0.5, 1.2] }, { spot: ['0.5', 0.5] }, { spot: 'here' }]) {
    assert.equal(await refusal(await ask(ann, { kind: 'try_on', photo, slot: 'shoes', ...wrong })), 'BAD_REQUEST', JSON.stringify(wrong));
  }

  const shown = async () => (await ann.from('garments').select('made_from').eq('id', item.id)).data![0].made_from;
  await bob.from('garments').update({ made_from: 'standard' }).eq('id', item.id);
  assert.equal(await shown(), 'photo');
  assert.equal((await ann.from('garments').update({ made_from: 'standard' }).eq('id', item.id)).error, null);
  assert.equal(await shown(), 'standard'); // and a refit keeps the choice
  await settled(ann, (await ask(ann, { kind: 'refit', garment_id: item.id })).data.id);
  assert.equal(await shown(), 'standard');
  assert.notEqual((await ann.from('garments').update({ made_from: 'clay' }).eq('id', item.id)).error, null);
  assert.notEqual((await ann.from('garments').update({ title: 'Mine' }).eq('id', item.id)).error, null);
});

test("a picked photo has to be one of the item's own", async (t) => {
  await backend.pool.query(`insert into public.avatars (user_id, version, status, model_path, shape) values ($1, 1, 'approved', 'x', '[1]')`, [annId]);
  const cdn = (name: string) => `https://cdn.shopify.com/s/${name}.jpg`;
  const real = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: any, init: any) => (String(input?.url ?? input).includes('.mock.shop') ? Response.json({
    data: { product: { title: 'Boot', vendor: 'Shop', images: { nodes: [{ url: cdn('front'), altText: null }, { url: cdn('side'), altText: null }] }, variants: { nodes: [] } } },
  }) : real(input, init)));
  const url = 'https://boots.mock.shop/products/boot';
  assert.equal(await refusal(await ask(ann, { kind: 'try_on', url, slot: 'shoes', style: 'boot', view: 'https://evil.com/side.jpg' })), 'BAD_REQUEST');
  await settled(ann, (await ask(ann, { kind: 'try_on', url, slot: 'shoes', style: 'boot', view: cdn('side') })).data.id);
  let { seen } = await backend.worker({});
  assert.deepEqual([seen.try_on.first_leads, seen.try_on.photos.map((photo: { url: string }) => photo.url)], [true, [cdn('side'), cdn('front')]]);
  assert.equal((await ann.from('garments').select('image_url')).data![0].image_url, cdn('side'));
  await settled(ann, (await ask(ann, { kind: 'try_on', url, slot: 'shoes', style: 'boot' })).data.id);
  ({ seen } = await backend.worker({}));
  assert.deepEqual([seen.try_on.first_leads, seen.try_on.photos[0].url], [false, cdn('front')]); // the worker picks the clearest
});

test("nobody can try on another person's photo, or send a store we don't use", async () => {
  await backend.pool.query(`insert into public.avatars (user_id, version, status, model_path, shape) values ($1, 1, 'approved', 'x', '[1]')`, [annId]);
  for (const photo of [`${bobId}/a.jpg`, `${annId}/../${bobId}/a.jpg`, `${annId}/a.png`, 'a.jpg']) {
    assert.equal(await refusal(await ask(ann, { kind: 'try_on', photo })), 'BAD_REQUEST', photo);
  }
  assert.notEqual((await ann.storage.from('garments').upload(`${bobId}/b.jpg`, Buffer.from('x'), { contentType: 'image/jpeg' })).error, null);
  assert.equal(await refusal(await ask(ann, { kind: 'try_on', url: 'https://www.nike.com/t/a' })), 'STORE_NOT_SUPPORTED');
  assert.equal(await refusal(await ann.functions.invoke('product', { body: { url: 'https://www.nike.com/t/a' } })), 'STORE_NOT_SUPPORTED');
  assert.equal((await backend.pool.query('select 1 from public.jobs')).rowCount, 0);
});

test('a photo without a shirt fails once, with a reason', async () => {
  await backend.worker({ mode: 'reject' });
  const job = await settled(ann, (await start(ann)).data.id);
  assert.deepEqual([job.status, job.attempt, job.error_code], ['failed', 1, 'NO_SHIRT_PHOTO']);
});

test('tapping twice starts the work once', async () => {
  const key = randomUUID();
  const replies = await Promise.all([start(ann, key), start(ann, key), start(ann, key)]);
  assert.equal(new Set(replies.map((reply) => reply.data.id)).size, 1);
  assert.equal((await settled(ann, replies[0].data.id)).attempt, 1);
  assert.equal((await backend.pool.query('select 1 from public.spend')).rowCount, 1);
});

test('a crash is retried once and never leaks the error message', async () => {
  await backend.worker({ mode: 'crash' });
  const job = await settled(ann, (await start(ann)).data.id);
  assert.deepEqual([job.status, job.attempt, job.error_code], ['failed', 2, 'ValueError']);
});

test('a job that goes silent is restarted by the sweep', async () => {
  await backend.worker({ mode: 'silent' });
  const { data } = await start(ann);
  await backend.pool.query(`update public.jobs set deadline_at = now() - interval '1 second'`);
  await backend.worker({ mode: 'ok' });
  assert.equal((await sweep()).status, 200);
  assert.deepEqual([(await settled(ann, data.id)).status, (await status(ann, data.id))!.attempt], ['succeeded', 2]);
});

test('a refused job costs nothing', async () => {
  await backend.worker({ mode: 'refuse' });
  const { data } = await start(ann);
  await sweep();
  assert.equal((await settled(ann, data.id)).error_code, 'WORKER_REFUSED');
  const { rows } = await backend.pool.query('select actual_cents::float as cents from public.spend');
  assert.deepEqual(rows, [{ cents: 0 }, { cents: 0 }]);
});

test('forged, altered and old reports are rejected', async () => {
  await backend.worker({ mode: 'silent' });
  const { data } = await start(ann);
  const report = { job_id: data.id, attempt: 1, ok: true, path: 'x', cost_cents: 0 };
  assert.equal((await callback(report, { secret: 'wrong' })).status, 401);
  assert.equal((await callback(report, { age: 600 })).status, 401);
  assert.equal((await fetch(`${backend.url}/functions/v1/job-callback`, { method: 'POST', body: JSON.stringify(report) })).status, 401);
  assert.equal((await status(ann, data.id))!.status, 'running');
  assert.equal((await callback(report)).status, 200);
});

test('strangers cannot start jobs, run the sweep or delete accounts', async () => {
  const stranger = createClient(backend.url, PUBLISHABLE, { auth: { persistSession: false } });
  assert.notEqual((await start(stranger)).error, null);
  assert.notEqual((await stranger.functions.invoke('delete-account')).error, null);
  assert.notEqual((await stranger.functions.invoke('product', { body: { url: 'https://tees.mock.shop/products/a' } })).error, null);
  assert.equal((await sweep(PUBLISHABLE)).status, 401);
});

test('limits come back as a clear code', async () => {
  await backend.pool.query(`update public.job_kinds set daily_limit = 1 where kind = 'test'`);
  await start(ann);
  const { error } = await start(ann);
  assert.deepEqual(await error.context.json(), { code: 'DAILY_LIMIT' });
  await backend.pool.query(`update public.job_kinds set daily_limit = 20 where kind = 'test'`);
});

test('deleting an account removes files, rows and work still running', async () => {
  await settled(ann, (await start(ann)).data.id);
  const kept = await settled(bob, (await start(bob)).data.id);
  await backend.worker({ delay: 0.6 });
  await start(ann);
  assert.equal((await ann.functions.invoke('delete-account')).error, null);
  await new Promise((resolve) => setTimeout(resolve, 1200)); // the running job reports after the account is gone
  const { rows } = await backend.pool.query('select name from storage.objects');
  assert.deepEqual(rows, [{ name: kept.result.path }]);
  assert.equal((await backend.pool.query('select 1 from auth.users where id = $1', [annId])).rowCount, 0);
});
