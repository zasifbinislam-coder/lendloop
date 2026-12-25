// HMAC-SHA256 over "<timestamp>.<body>", hex encoded. Used in both directions.
export async function sign(secret: string, timestamp: string, body: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const MAX_SKEW_MS = 5 * 60 * 1000;

export async function verify(secret: string | undefined, timestamp: string | null, signature: string | null, body: string, now = Date.now()) {
  if (!secret || !timestamp || !signature) return false;
  const age = Math.abs(now - Number(timestamp));
  if (!Number.isFinite(age) || age > MAX_SKEW_MS) return false;
  const expected = await sign(secret, timestamp, body);
  if (expected.length !== signature.length) return false;
  let diff = 0; // constant-time compare
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
