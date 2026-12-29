/** Runs the local backend for trying the app by hand, with the real 3D code. The sign-in code is always 123456. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { startBackend } from './local-backend.ts';

const python = join(import.meta.dirname, '../../experiments/phase0/.venv/bin/python');
const real3d = existsSync(python);
if (!real3d) console.warn('The 3D tools are not installed (experiments/phase0/.venv), so avatars and try-ons will not open.');

const backend = await startBackend({ port: 54321, delay: Number(process.env.DELAY ?? 20), code: '123456', python: real3d ? python : 'python3', real3d });
// Free here, so the limits are high enough to keep trying things.
await backend.pool.query('update public.job_kinds set enabled = true, daily_limit = 500, monthly_limit = 500, reserve_cents = 0.01');
const sweep = setInterval(() => fetch(`${backend.url}/functions/v1/job-sweep`, { method: 'POST', headers: { apikey: 'sb_secret_local' } }), 60_000);
console.log(`Local backend ready at ${backend.url}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => {
  clearInterval(sweep);
  await backend.stop();
  process.exit();
});
