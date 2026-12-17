// JWT HS256 sessions via WebCrypto (real implementation). Secret from
// JWT_SECRET; in simulated mode only, a labelled demo secret is used so the
// demo flow works — tokens then carry sim:true and must never be trusted
// by a real deployment. DB: D1 binding `DB`, schema in worker/db/schema.sql;
// KV `SESSION_KV` (revocation/refresh) or Household DO for session state.
import { utf8, b64urlEncode, b64urlDecode, hmacSha256, timingSafeEqual, randomHex } from './crypto.js';

const DEMO_SECRET = 'SIMULATED-DEMO-ONLY-not-a-real-secret';
export const jwtMode = (env) => (env?.JWT_SECRET ? 'live-sandbox' : 'simulated');

export async function signJwt(env, claims = {}, { now = Date.now(), ttlSeconds } = {}) {
  const simulated = !env?.JWT_SECRET;
  const ttl = ttlSeconds ?? (parseInt(env?.JWT_TTL_SECONDS ?? '3600', 10) || 3600);
  const iat = Math.floor(now / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: env?.JWT_ISSUER || 'paytm-lifafa', iat, exp: iat + ttl, jti: randomHex(12),
    ...(simulated ? { sim: true } : {}), ...claims,
  };
  const signingInput = `${b64urlEncode(utf8(JSON.stringify(header)))}.${b64urlEncode(utf8(JSON.stringify(payload)))}`;
  const sig = await hmacSha256(utf8(env?.JWT_SECRET || DEMO_SECRET), signingInput);
  return { token: `${signingInput}.${b64urlEncode(sig)}`, payload, mode: jwtMode(env), simulated };
}

export async function verifyJwt(env, token, { now = Date.now() } = {}) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3) return { ok: false, code: 'JWT_MALFORMED' };
  let header; let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
  } catch { return { ok: false, code: 'JWT_MALFORMED' }; }
  if (header.alg !== 'HS256') return { ok: false, code: 'JWT_ALG_REJECTED' };
  const expected = b64urlEncode(await hmacSha256(utf8(env?.JWT_SECRET || DEMO_SECRET), `${parts[0]}.${parts[1]}`));
  if (!timingSafeEqual(expected, parts[2])) return { ok: false, code: 'JWT_BAD_SIGNATURE' };
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return { ok: false, code: 'JWT_EXPIRED' };
  if (!env?.JWT_SECRET && payload.sim !== true) return { ok: false, code: 'JWT_SIM_MISMATCH' };
  return { ok: true, payload };
}
