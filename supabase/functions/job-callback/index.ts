import { withSupabase } from '@supabase/server';

import { dispatch } from '../_shared/dispatch.ts';
import { env } from '../_shared/env.ts';
import { isSigned } from '../_shared/signature.ts';

/** Modal reports here when an attempt ends. Only signed reports are accepted. */
export default {
  fetch: withSupabase({ auth: 'none' }, async (req, { supabaseAdmin }) => {
    const text = await req.text();
    const signed = await isSigned(env('WORKER_CALLBACK_SECRET') ?? '', req.headers.get('x-timestamp'), req.headers.get('x-signature'), text);
    if (!signed) return Response.json({ code: 'BAD_SIGNATURE' }, { status: 401 });

    const report = JSON.parse(text) as {
      job_id: string; attempt: number; path: string; ok: boolean; result?: object; error?: string; cost_cents?: number; retry?: boolean;
    };
    const { data: outcome, error } = await supabaseAdmin.rpc('finish_attempt', {
      p_job: report.job_id,
      p_attempt: report.attempt,
      p_ok: report.ok,
      p_result: report.ok ? { ...report.result, path: report.path } : null,
      p_error: report.error ?? null,
      p_cost_cents: report.cost_cents ?? null,
      p_retry: report.retry ?? true,
    });
    if (error) return Response.json({ code: 'SERVER' }, { status: 500 }); // the worker tries again
    // The account was deleted while the job ran, so its file must go too.
    if (outcome === 'gone' && report.ok) {
      const removed = await supabaseAdmin.storage.from('models').remove([report.path]);
      if (removed.error) return Response.json({ code: 'STORAGE' }, { status: 500 });
    }
    if (outcome === 'queued') await dispatch(supabaseAdmin, report.job_id).catch(() => console.error('dispatch failed', report.job_id));
    return Response.json({ outcome });
  }),
};
