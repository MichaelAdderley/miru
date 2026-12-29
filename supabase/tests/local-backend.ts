/** A local stand-in for Supabase: real Postgres and our real functions behind a small copy of its web API. Tests only. */
import { spawn } from 'node:child_process';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import EmbeddedPostgres from 'embedded-postgres';
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import pg from 'pg';

const here = import.meta.dirname;
export const PUBLISHABLE = 'sb_publishable_local';
export const SECRET = 'sb_secret_local';
export const CALLBACK_SECRET = 'local-callback-secret';

const freePort = () => new Promise<number>((resolve) => {
  const socket = createSocket().listen(0, '127.0.0.1', () => {
    const { port } = socket.address() as { port: number };
    socket.close(() => resolve(port));
  });
});

type Claims = { sub?: string; role: string };
type Reply = { status?: number; body?: unknown; raw?: Buffer };

export async function startBackend({ port, delay = 0.2, code, python = 'python3', real3d = false }: { port?: number; delay?: number; code?: string; python?: string; real3d?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'miru-pg-'));
  const [pgPort, httpPort, workerPort] = [await freePort(), port ?? (await freePort()), await freePort()];
  const url = `http://127.0.0.1:${httpPort}`;
  const database = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password: 'local', port: pgPort, persistent: false, onLog: () => {}, onError: () => {} });
  await database.initialise();
  await database.start();
  const pool = new pg.Pool({ host: '127.0.0.1', port: pgPort, user: 'postgres', password: 'local', database: 'postgres', max: 40 });
  pool.on('error', () => {});
  await pool.query(readFileSync(join(here, 'platform.sql'), 'utf8'));
  // Everything except the schedule, which needs Supabase's own extensions.
  const migrations = readdirSync(join(here, '../migrations')).filter((file) => !file.endsWith('_schedule.sql')).sort();
  for (const file of migrations) await pool.query(readFileSync(join(here, '../migrations', file), 'utf8'));

  /** Runs SQL the way the app would: with a role and a signed-in person. */
  async function as<T extends pg.QueryResultRow>(claims: Claims, sql: string, values: unknown[] = []) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(`set local role ${claims.role}`);
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      const result = await client.query<T>(sql, values);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256', kid: 'local' }] };
  Object.assign(process.env, {
    SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE, SUPABASE_SECRET_KEY: SECRET, SUPABASE_JWKS: JSON.stringify(jwks),
    WORKER_URL: `http://127.0.0.1:${workerPort}/`, WORKER_TOKEN_ID: 'wk-local', WORKER_TOKEN_SECRET: 'ws-local', WORKER_CALLBACK_SECRET: CALLBACK_SECRET,
  });
  const functions: Record<string, (request: Request) => Promise<Response>> = {};
  for (const name of ['jobs', 'product', 'job-callback', 'job-sweep', 'delete-account']) {
    functions[name] = (await import(`../functions/${name}/index.ts`)).default.fetch;
  }

  const codes = new Map<string, string>();
  const refresh = new Map<string, string>();
  const files = new Map<string, Buffer>();
  const link = (text: string) => createHmac('sha256', 'links').update(text).digest('hex');

  async function session(id: string) {
    const { rows: [user] } = await pool.query('select id, email from auth.users where id = $1', [id]);
    const token = randomUUID();
    refresh.set(token, id);
    const details = { ...user, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return {
      access_token: await new SignJWT({ role: 'authenticated', email: user.email }).setProtectedHeader({ alg: 'ES256', kid: 'local' })
        .setSubject(id).setAudience('authenticated').setIssuer(`${url}/auth/v1`).setIssuedAt().setExpirationTime('1h').sign(privateKey),
      token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: token, user: details,
    };
  }

  async function signIn(email: string) {
    const { rows: [user] } = await pool.query(
      'insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id', [email]);
    return session(user.id);
  }

  async function caller(request: IncomingMessage): Promise<Claims> {
    const token = request.headers.authorization?.replace('Bearer ', '') ?? String(request.headers.apikey);
    if (token === SECRET) return { role: 'service_role' };
    if (token === PUBLISHABLE) return { role: 'anon' };
    const { payload } = await jwtVerify(token, publicKey);
    return { role: 'authenticated', sub: payload.sub };
  }

  async function auth(path: string, method: string, body: any, claims: () => Promise<Claims>): Promise<Reply> {
    if (path === '/otp') {
      const value = code ?? String(randomInt(100000, 1000000));
      codes.set(body.email, value);
      return { body: {} };
    }
    if (path === '/verify') {
      if (codes.get(body.email) !== body.token) return { status: 403, body: { error_code: 'otp_expired', msg: 'Token has expired or is invalid' } };
      codes.delete(body.email);
      return { body: await signIn(body.email) };
    }
    if (path === '/token') {
      const id = refresh.get(body.refresh_token);
      refresh.delete(body.refresh_token);
      const known = id && (await pool.query('select 1 from auth.users where id = $1', [id])).rowCount;
      return known ? { body: await session(id) } : { status: 400, body: { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } };
    }
    if (path === '/logout') return { status: 204 };
    if (path.startsWith('/admin/users/') && (await claims()).role === 'service_role') {
      const sql = method === 'DELETE' ? 'delete from auth.users where id = $1 returning id, email' : 'select id, email from auth.users where id = $1';
      const { rows: [user] } = await pool.query(sql, [path.split('/').pop()]);
      return user ? { body: user } : { status: 404, body: { error_code: 'user_not_found', msg: 'User not found' } };
    }
    return { status: 404, body: {} };
  }

  async function rest(target: URL, method: string, body: any, claims: Claims, prefer: string): Promise<Reply> {
    const name = target.pathname.replace('/rest/v1/', '');
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4).replace(/\W/g, '');
      const { rows: [info] } = await pool.query(`select proretset, typtype from pg_proc p join pg_type t on t.oid = prorettype where proname = $1`, [fn]);
      const keys = Object.keys(body ?? {}).filter((key) => /^\w+$/.test(key));
      const values = keys.map((key) => (body[key] && typeof body[key] === 'object' ? JSON.stringify(body[key]) : body[key]));
      const { rows } = await as(claims, `select to_jsonb(r) as r from public.${fn}(${keys.map((key, i) => `${key} => $${i + 1}`).join(', ')}) r`, values);
      return { body: info.proretset ? rows.map((row) => row.r) : (rows[0]?.r ?? null) };
    }
    const table = name.replace(/\W/g, '');
    const values: unknown[] = [];
    if (method === 'POST') {
      // An upsert goes by the first column, which is all the app uses.
      const keys = Object.keys(body).filter((key) => /^\w+$/.test(key));
      const { rows: [first] } = await pool.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 and ordinal_position = 1`, [table]);
      const upsert = prefer.includes('merge-duplicates') ? ` on conflict (${first.column_name}) do update set ${keys.map((key) => `${key} = excluded.${key}`).join(', ')}` : '';
      await as(claims, `insert into public.${table} (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})${upsert}`, keys.map((key) => body[key]));
      return { status: 201 };
    }
    const changes = method === 'PATCH' ? Object.keys(body).filter((key) => /^\w+$/.test(key)).map((key) => `${key} = $${values.push(body[key])}`) : [];
    const where: string[] = [];
    let tail = '';
    for (const [key, value] of target.searchParams) {
      if (key === 'order') tail = ` order by ${value.replace(/[^\w.]/g, '').replace('.', ' ')}${tail}`;
      else if (key === 'limit') tail += ` limit ${Number(value)}`;
      else if (value.startsWith('eq.') && /^\w+$/.test(key)) where.push(`${key} = $${values.push(value.slice(3))}`);
    }
    if (changes.length) {
      await as(claims, `update public.${table} set ${changes.join(', ')} where ${where.join(' and ')}`, values);
      return { status: 204 };
    }
    if (method === 'DELETE') {
      if (!where.length) return { status: 400, body: { message: 'DELETE requires a WHERE clause' } };
      await as(claims, `delete from public.${table} where ${where.join(' and ')}`, values);
      return { status: 204 };
    }
    const columns = (target.searchParams.get('select') ?? '*').replace(/[^\w,*]/g, '');
    const { rows } = await as(claims, `select ${columns} from public.${table}${where.length ? ` where ${where.join(' and ')}` : ''}${tail}`, values);
    return { body: rows };
  }

  async function storage(target: URL, method: string, body: any, raw: Buffer, claims: () => Promise<Claims>): Promise<Reply> {
    const path = decodeURIComponent(target.pathname.replace('/storage/v1/object/', ''));
    const signed = path.match(/^(upload\/)?sign\/(\w+)\/(.+)$/);
    if (signed) {
      const [, upload, bucket, name] = signed;
      const kind = upload ? 'upload' : 'read';
      const token = target.searchParams.get('token');
      if (method === 'POST') {
        const who = await claims();
        const seen = await as(who, 'select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name]);
        if (upload ? who.role !== 'service_role' : !seen.rowCount) return { status: 400, body: { statusCode: '404', error: 'not_found', message: 'Object not found' } };
        const expires = Math.floor(Date.now() / 1000) + (body?.expiresIn ?? 7200);
        const query = `?token=${expires}.${link(`${kind}/${bucket}/${name}/${expires}`)}`;
        return { body: { [upload ? 'url' : 'signedURL']: `/object/${upload ?? ''}sign/${bucket}/${name}${query}` } };
      }
      const [expires, mac] = (token ?? '').split('.');
      if (mac !== link(`${kind}/${bucket}/${name}/${expires}`) || Number(expires) < Date.now() / 1000) return { status: 400, body: { message: 'InvalidJWT' } };
      if (method === 'PUT') {
        await pool.query('insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, name]);
        files.set(`${bucket}/${name}`, raw);
        return { body: { Key: `${bucket}/${name}` } };
      }
      return { raw: files.get(`${bucket}/${name}`) ?? Buffer.alloc(0) };
    }
    if (method === 'POST') {
      const [bucket, ...rest] = path.split('/');
      const name = rest.join('/');
      await as(await claims(), 'insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, name]);
      files.set(`${bucket}/${name}`, raw);
      return { body: { Id: randomUUID(), Key: path } };
    }
    if (method === 'DELETE') {
      const { rows } = await as(await claims(), 'delete from storage.objects where bucket_id = $1 and name = any($2) returning name', [path, body.prefixes]);
      for (const row of rows) files.delete(`${path}/${row.name}`);
      return { body: rows };
    }
    return { status: 404, body: {} };
  }

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const target = new URL(request.url!, url);
    const method = request.method!;
    let reply: Reply;
    try {
      const body = request.headers['content-type']?.includes('json') && raw.length ? JSON.parse(raw.toString()) : null;
      const [, area] = target.pathname.split('/');
      if (area === 'functions') {
        const run = functions[target.pathname.split('/')[3]];
        const result = await run(new Request(target, { method, headers: request.headers as Record<string, string>, body: raw.length ? raw : undefined }));
        response.writeHead(result.status, Object.fromEntries(result.headers));
        return void response.end(Buffer.from(await result.arrayBuffer()));
      }
      if (area === 'auth') reply = await auth(target.pathname.replace('/auth/v1', ''), method, body, () => caller(request));
      else if (area === 'rest') reply = await rest(target, method, body, await caller(request), String(request.headers.prefer));
      else if (area === 'storage') reply = await storage(target, method, body, raw, () => caller(request));
      else reply = { status: 404 };
    } catch (error) {
      const { code: sqlState, message } = error as { code?: string; message: string };
      // ERR_JW… is a sign-in from another backend run, or an expired one.
      reply = { status: sqlState === '42501' ? 403 : sqlState?.startsWith('ERR_JW') ? 401 : 400, body: { code: sqlState, message } };
    }
    response.writeHead(reply.status ?? 200, { 'Content-Type': reply.raw ? 'text/plain' : 'application/json' });
    response.end(reply.raw ?? (reply.body === undefined ? '' : JSON.stringify(reply.body)));
  });
  await new Promise<void>((resolve) => server.listen(httpPort, '127.0.0.1', resolve));

  const worker = spawn(python, [join(here, 'fake_worker.py')], {
    env: { ...process.env, PORT: String(workerPort), DELAY: String(delay), ...(real3d && { REAL_3D: '1' }), CALLBACK_URL: `${url}/functions/v1/job-callback`, CALLBACK_SECRET },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => worker.stdout.once('data', resolve));

  return {
    url, pool, as, signIn, codes, files,
    /** Changes how the fake Modal behaves, and clears its list of started attempts. */
    async worker(settings: { mode?: 'ok' | 'crash' | 'reject' | 'refuse' | 'silent'; delay?: number }) {
      const response = await fetch(`http://127.0.0.1:${workerPort}/mode`, { method: 'POST', body: JSON.stringify(settings) });
      return (await response.json()) as { seen: Record<string, any> };
    },
    async stop() {
      worker.kill();
      server.closeAllConnections();
      server.close();
      await pool.end();
      await database.stop();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
