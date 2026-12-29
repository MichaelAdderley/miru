import { withSupabase } from '@supabase/server';

/** Deletes the signed-in person's files, then their account. Every table row goes with the account. */
export default {
  fetch: withSupabase({ auth: 'user' }, async (req, { supabaseAdmin, userClaims }) => {
    if (req.method !== 'POST') return Response.json({ code: 'METHOD' }, { status: 405 });
    const user = userClaims!.id;

    // Files first: if this fails the account still exists and the person can try again.
    for (let round = 0; ; round++) {
      const { data, error } = await supabaseAdmin.rpc('user_files', { p_user: user });
      if (error || round > 20) return Response.json({ code: 'FILES' }, { status: 500 });
      const files = data as { bucket: string; path: string }[];
      if (files.length === 0) break;
      for (const bucket of new Set(files.map((file) => file.bucket))) {
        const paths = files.filter((file) => file.bucket === bucket).map((file) => file.path);
        const removed = await supabaseAdmin.storage.from(bucket).remove(paths);
        if (removed.error) return Response.json({ code: 'FILES' }, { status: 500 });
      }
    }
    const { error } = await supabaseAdmin.auth.admin.deleteUser(user);
    if (error) return Response.json({ code: 'ACCOUNT' }, { status: 500 });
    return Response.json({ deleted: true });
  }),
};
