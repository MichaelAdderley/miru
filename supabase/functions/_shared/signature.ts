const encoder = new TextEncoder();
const MAX_AGE_SECONDS = 300;

async function key(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
}

/** Checks that a worker's report was signed with our secret in the last five minutes. */
export async function isSigned(secret: string, timestamp: string | null, signature: string | null, body: string, now = Date.now()) {
  if (!secret || !timestamp || !signature || !/^\d+$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await key(secret), bytes, encoder.encode(`${timestamp}.${body}`));
}
