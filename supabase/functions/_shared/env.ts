type Runtime = { Deno?: { env: { get(name: string): string | undefined } }; process?: { env: Record<string, string | undefined> } };

/** Reads a server secret on Supabase (Deno) or in local tests (Node). */
export function env(name: string): string | undefined {
  const runtime = globalThis as Runtime;
  return runtime.Deno ? runtime.Deno.env.get(name) : runtime.process?.env[name];
}
