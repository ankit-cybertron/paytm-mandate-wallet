// WebCrypto helpers shared by integration adapters (Workers + Node 20+).
const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(String(s));
export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256Hex = async (s) => toHex(await crypto.subtle.digest('SHA-256', utf8(s)));

export function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(str).length / 4) * 4, '=');
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export const b64Encode = (bytes) => btoa(String.fromCharCode(...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))));

export async function hmacSha256(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, typeof data === 'string' ? utf8(data) : data));
}
// Constant-time compare for equal-length strings (hashes / signatures).
export function timingSafeEqual(a, b) {
  const x = utf8(a ?? ''); const y = utf8(b ?? '');
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
export function randomHex(bytes = 16) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
}
export function randomDigits(n = 6) {
  const max = 10 ** n;
  const buf = new Uint32Array(1);
  // Rejection sampling to avoid modulo bias.
  const limit = Math.floor(0xffffffff / max) * max;
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return String(buf[0] % max).padStart(n, '0');
}
export const maskTail = (v, keep = 4) => {
  const s = String(v ?? '');
  return s.length <= keep ? '****' : '*'.repeat(Math.max(4, s.length - keep)) + s.slice(-keep);
};
