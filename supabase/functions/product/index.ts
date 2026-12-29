import { withSupabase } from '@supabase/server';

import { findProduct, LinkProblem } from '../_shared/products.ts';

/** Looks up an item from its link, so the person can check it and pick a color. Costs nothing. */
export default {
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    if (req.method !== 'POST') return Response.json({ code: 'METHOD' }, { status: 405 });
    const body = await req.json().catch(() => null);
    if (typeof body?.url !== 'string' || body.url.length > 2000) return Response.json({ code: 'BAD_LINK' }, { status: 400 });
    try {
      return Response.json(await findProduct(body.url));
    } catch (error) {
      if (error instanceof LinkProblem) return Response.json({ code: error.code }, { status: 422 });
      return Response.json({ code: 'STORE_UNREACHABLE' }, { status: 502 });
    }
  }),
};
