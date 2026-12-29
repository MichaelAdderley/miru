import { withSupabase } from '@supabase/server';

import { dispatch } from '../_shared/dispatch.ts';

/** Called every minute by the database. Ends stuck attempts and starts anything still waiting. */
export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, { supabaseAdmin }) => {
    const { data, error } = await supabaseAdmin.rpc('sweep_jobs');
    if (error) return Response.json({ code: 'SERVER' }, { status: 500 });
    const ids = data as unknown as string[];
    const results = await Promise.allSettled(ids.map((id) => dispatch(supabaseAdmin, id)));
    return Response.json({ waiting: ids.length, errors: results.filter((r) => r.status === 'rejected').length });
  }),
};
