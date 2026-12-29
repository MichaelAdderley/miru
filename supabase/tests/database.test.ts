import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';

import { startBackend } from './local-backend.ts';

let db: Awaited<ReturnType<typeof startBackend>>;
let ann: string, bob: string;
let avatars: Record<string, string>;
const server = { role: 'service_role' };
const rpc = async (sql: string, values: unknown[] = []) => (await db.as(server, sql, values)).rows;
const create = async (user: string, kind = 'try_on', key = randomUUID()) =>
  (await rpc('select * from public.create_job($1, $2, $3, $4)', [user, kind, key, { avatar_id: avatars[user], garment: { title: 'Tee' } }]))[0];
const begin = async (job: string) => (await rpc('select * from public.begin_attempt($1)', [job]))[0];
const finish = async (job: string, attempt: number, ok: boolean, cost: number | null = null, retry = true) =>
  (await rpc('select public.finish_attempt($1, $2, $3, $4, $5, $6, $7) as r', [job, attempt, ok, '{}', ok ? null : 'TEST', cost, retry]))[0].r;
const owed = async () => Number((await db.pool.query('select coalesce(sum(coalesce(actual_cents, reserved_cents)), 0) as n from public.spend')).rows[0].n);

before(async () => { db = await startBackend(); });
after(() => db.stop());
beforeEach(async () => {
  await db.pool.query(`truncate auth.users, public.spend cascade; update public.job_kinds set enabled = true; update public.settings set monthly_cap_cents = 4500`);
  [ann, bob] = (await db.pool.query(`insert into auth.users (email) values ('ann@example.com'), ('bob@example.com') returning id`)).rows.map((row) => row.id);
  const { rows } = await db.pool.query(`insert into public.avatars (user_id, version, status, model_path) select id, 1, 'approved', 'x' from auth.users returning id, user_id`);
  avatars = Object.fromEntries(rows.map((row) => [row.user_id, row.id]));
});

test('asking for the same job 20 times at once makes and charges one job', async () => {
  const key = randomUUID();
  const jobs = await Promise.all(Array.from({ length: 20 }, () => create(ann, 'try_on', key)));
  assert.equal(new Set(jobs.map((job) => job.id)).size, 1);
  assert.equal(await owed(), 50); // two attempts reserved, once
});

test('only one of 20 callers can start a job', async () => {
  const job = await create(ann);
  const started = await Promise.all(Array.from({ length: 20 }, () => begin(job.id)));
  assert.equal(started.filter(Boolean).length, 1);
});

test('20 different requests at once cannot pass the daily limit', async () => {
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => create(ann)));
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 5);
  await create(bob); // someone else still can
});

test('requests at once cannot pass the monthly money cap', async () => {
  await db.pool.query('update public.settings set monthly_cap_cents = 170');
  const results = await Promise.allSettled([ann, bob].flatMap((user) => Array.from({ length: 4 }, () => create(user))));
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 3);
  assert.ok((await owed()) <= 170);
  assert.match(String((results.find((result) => result.status === 'rejected') as PromiseRejectedResult).reason), /BUDGET_REACHED/);
});

test('the monthly limit holds across days, and last month does not count', async () => {
  for (let i = 0; i < 25; i++) {
    await db.pool.query(`insert into public.jobs (user_id, kind, request_key, status, created_at) values ($1, 'try_on', gen_random_uuid(), 'succeeded', date_trunc('month', now()) + $2 * interval '1 second')`, [ann, i]);
  }
  await db.pool.query('update public.job_kinds set daily_limit = 1000');
  await assert.rejects(create(ann), /MONTHLY_LIMIT/);
  // One second before the month began: never part of this month, even on the 1st.
  await db.pool.query(`update public.jobs set created_at = date_trunc('month', now()) - interval '1 second'`);
  await create(ann);
  await db.pool.query('update public.job_kinds set daily_limit = 5');
});

test('a success is charged once, however often it is reported', async () => {
  const job = await create(ann);
  await begin(job.id);
  const outcomes = await Promise.all(Array.from({ length: 10 }, () => finish(job.id, 1, true, 18)));
  assert.equal(outcomes.filter((outcome) => outcome === 'succeeded').length, 1);
  assert.equal(await finish(job.id, 1, false, 99), 'ignored');
  assert.equal(await owed(), 18); // the unused second attempt is released
});

test('finishing an avatar replaces the old one, and a try-on is saved once', async () => {
  const body = await create(ann, 'avatar');
  await begin(body.id);
  const report = `select public.finish_attempt($1, 1, true, '{"path": "p.glb", "shape": [1, 2]}')`;
  await Promise.all([1, 2, 3].map(() => rpc(report, [body.id])));
  const saved = await db.pool.query('select version, status, model_path, shape from public.avatars where user_id = $1 order by version', [ann]);
  assert.deepEqual(saved.rows.map((row) => [row.version, row.status, row.model_path, row.shape]), [[1, 'replaced', 'x', null], [2, 'approved', 'p.glb', [1, 2]]]);
  assert.deepEqual((await db.pool.query('select result from public.jobs where id = $1', [body.id])).rows[0].result, { path: 'p.glb' });

  const shirt = await create(ann);
  await begin(shirt.id);
  await Promise.all([1, 2, 3].map(() => rpc(report, [shirt.id])));
  const { rows } = await db.pool.query('select t.model_path, t.avatar_id, g.title from public.try_ons t join public.garments g on g.id = t.garment_id');
  assert.deepEqual(rows, [{ model_path: 'p.glb', avatar_id: avatars[ann], title: 'Tee' }]);
});

test('a new item is worn in place of the old one in its slot, and other slots stay', async () => {
  const make = async (slot: string, title: string) => {
    const job = (await rpc('select * from public.create_job($1, $2, gen_random_uuid(), $3)', [ann, 'try_on', { avatar_id: avatars[ann], garment: { slot, title } }]))[0];
    await begin(job.id);
    await rpc(`select public.finish_attempt($1, 1, true, '{"path": "p.glb"}')`, [job.id]);
  };
  const worn = async () => (await db.pool.query('select g.title from public.profiles p join public.garments g on g.id = any (p.wearing) where p.user_id = $1 order by 1', [ann])).rows.map((row) => row.title);
  await make('shirt', 'Old tee');
  await make('pants', 'Jeans');
  await make('shirt', 'New tee');
  assert.deepEqual(await worn(), ['Jeans', 'New tee']);
  assert.deepEqual((await db.pool.query('select wearing from public.profiles where user_id = $1', [bob])).rows, [{ wearing: [] }]);
});

test('a refit replaces the layer, unless the body changed again meanwhile', async () => {
  const shirt = await create(ann);
  await begin(shirt.id);
  await finish(shirt.id, 1, true);
  const item = (await db.pool.query('select garment_id from public.try_ons')).rows[0].garment_id;
  const change = async (version: number) => {
    await db.pool.query(`update public.avatars set status = 'replaced' where user_id = $1`, [ann]);
    return (await db.pool.query(`insert into public.avatars (user_id, version, status, model_path) values ($1, $2, 'approved', 'x') returning id`, [ann, version])).rows[0].id;
  };
  const refit = async (avatar_id: string) => (await rpc('select * from public.create_job($1, $2, gen_random_uuid(), $3)', [ann, 'refit', { avatar_id, garment_id: item }]))[0].id;
  const done = async (job: string, path: string) => {
    await begin(job);
    await rpc('select public.finish_attempt($1, 1, true, $2)', [job, { path }]);
  };
  const second = await change(2);
  const late = await refit(second);
  const third = await change(3);
  await done(await refit(third), 'third.glb');
  await done(late, 'second.glb');
  const { rows } = await db.pool.query('select avatar_id, model_path from public.try_ons');
  assert.deepEqual(rows, [{ avatar_id: third, model_path: 'third.glb' }]);
});

test('a failed job is retried once, then stops, and does not use the allowance', async () => {
  const job = await create(ann);
  await begin(job.id);
  assert.equal(await finish(job.id, 1, false, 3), 'queued');
  assert.equal((await begin(job.id)).attempt, 2);
  assert.equal(await finish(job.id, 2, false, 4), 'failed');
  assert.equal(await begin(job.id), undefined);
  assert.equal(await owed(), 7);
  for (let i = 0; i < 5; i++) await create(ann);
});

test('an error that a retry cannot fix fails straight away', async () => {
  const job = await create(ann);
  await begin(job.id);
  assert.equal(await finish(job.id, 1, false, 2, false), 'failed');
  assert.equal(await owed(), 2);
});

test('a stuck job is picked up once, and its late report cannot overwrite the retry', async () => {
  const job = await create(ann);
  await begin(job.id);
  assert.deepEqual(await rpc('select * from public.sweep_jobs()'), []);
  await db.pool.query(`update public.jobs set deadline_at = now() - interval '1 second'`);
  const sweeps = await Promise.all([1, 2, 3].map(() => rpc('select * from public.sweep_jobs() as id')));
  assert.ok(sweeps.flat().every((row) => row.id === job.id));
  const starts = await Promise.all([1, 2, 3].map(() => begin(job.id)));
  assert.equal(starts.filter(Boolean).length, 1);
  assert.equal(await finish(job.id, 1, true, 20), 'ignored');
  assert.equal(await finish(job.id, 2, true, 10), 'succeeded');
  assert.equal(await owed(), 30); // both really ran, so both are counted
});

test('deleting an account removes every row but keeps the anonymous cost', async () => {
  const job = await create(ann);
  await begin(job.id);
  await finish(job.id, 1, true, 18);
  await db.as({ role: 'authenticated', sub: ann }, `select public.report_error('x')`);
  await db.pool.query('delete from auth.users where id = $1', [ann]);
  const tables = (await db.pool.query(`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'`)).rows;
  assert.ok(tables.length >= 8);
  for (const { table_name } of tables) {
    assert.equal((await db.pool.query(`select 1 from public.${table_name} where user_id = $1`, [ann])).rowCount, 0, table_name);
  }
  assert.equal(await owed(), 18);
  assert.equal(await finish(job.id, 1, true), 'gone');
});

test('nobody can read or change another person\'s data', async () => {
  for (const user of [ann, bob]) {
    await create(user);
    const g = (await db.pool.query('insert into public.garments (user_id) values ($1) returning id', [user])).rows[0].id;
    await db.pool.query('insert into public.try_ons (user_id, avatar_id, garment_id) values ($1, $2, $3)', [user, avatars[user], g]);
    await db.pool.query('insert into public.outfits (user_id, garments) values ($1, array[$2]::uuid[])', [user, g]);
    await db.pool.query('insert into public.captures (user_id) values ($1)', [user]);
    await db.pool.query('insert into public.measurements values ($1, 170, 70, 95, 80, 97)', [user]);
    await db.pool.query(`insert into storage.objects values ('models', $1), ('captures', $1)`, [`${user}/file`]);
  }
  const asAnn = { role: 'authenticated', sub: ann };
  for (const table of ['profiles', 'measurements', 'jobs', 'captures', 'avatars', 'garments', 'try_ons', 'outfits']) {
    const { rows } = await db.as(asAnn, `select user_id from public.${table}`);
    assert.deepEqual(rows, [{ user_id: ann }], table);
    await assert.rejects(db.as({ role: 'anon' }, `select user_id from public.${table}`), /permission denied/, `${table} signed out`);
  }
  assert.deepEqual((await db.as(asAnn, 'select distinct name from storage.objects')).rows, [{ name: `${ann}/file` }]);
  assert.equal((await db.as(asAnn, 'update public.measurements set weight_kg = 60 where user_id = $1', [bob])).rowCount, 0);
  assert.equal((await db.as(asAnn, 'delete from storage.objects where name = $1', [`${bob}/file`])).rowCount, 0);
  await assert.rejects(db.as(asAnn, `insert into storage.objects values ('captures', $1)`, [`${bob}/planted`]), /row-level security/);
  await assert.rejects(db.as(asAnn, `insert into storage.objects values ('models', $1)`, [`${ann}/mine`]), /row-level security/);
  assert.equal((await db.as(asAnn, 'delete from public.outfits where user_id = $1', [bob])).rowCount, 0);
  assert.equal((await db.as(asAnn, `update public.profiles set wearing = '{}', tucked = true where user_id = $1`, [bob])).rowCount, 0);
  await assert.rejects(db.as(asAnn, 'insert into public.outfits (user_id, garments) values ($1, array[gen_random_uuid()])', [bob]), /permission denied/);
  await assert.rejects(db.as(asAnn, 'update public.measurements set user_id = $1', [bob]), /row-level security/);
  // The link between a try-on and an avatar cannot cross people either.
  const other = (await db.pool.query('select id from public.avatars where user_id = $1', [bob])).rows[0].id;
  await assert.rejects(db.pool.query('update public.try_ons set avatar_id = $1 where user_id = $2', [other, ann]), /foreign key/);
});

test('the app cannot touch money, limits or job state', async () => {
  const asAnn = { role: 'authenticated', sub: ann };
  await create(ann);
  for (const sql of [
    'select * from public.spend', 'select * from public.settings', 'select * from public.job_kinds', 'select * from public.app_errors',
    'select input from public.jobs', `update public.jobs set status = 'failed'`, 'delete from public.jobs',
    `insert into public.jobs (user_id, kind, request_key) values ('${ann}', 'test', gen_random_uuid())`,
    'update public.profiles set created_at = now()', `update public.garments set title = 'x'`, 'delete from public.garments',
  ]) await assert.rejects(db.as(asAnn, sql), /permission denied/, sql);

  const { rows } = await db.pool.query(`
    select p.oid::regprocedure::text as name, r.role from pg_proc p cross join (values ('anon'), ('authenticated')) r(role)
    where pronamespace = 'public'::regnamespace and has_function_privilege(r.role, p.oid, 'execute')`);
  assert.deepEqual(rows, [{ name: 'report_error(text,text,text)', role: 'authenticated' }]);
  const open = await db.pool.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
  assert.deepEqual(open.rows, []);
  const buckets = await db.pool.query('select id from storage.buckets where public');
  assert.deepEqual(buckets.rows, []);
});
