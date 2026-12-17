// Small fetch wrapper for provider adapters. fetchImpl is injectable so
// tests mock every provider call (no real keys / money / KYC in tests).
export class ProviderError extends Error {
  constructor(code, message, status = 502, providerBody = undefined) {
    super(message); this.code = code; this.status = status; this.providerBody = providerBody;
  }
}
export async function fetchJson(fetchImpl, url, { method = 'POST', headers = {}, body, timeoutMs = 10_000 } = {}) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  let res;
  try {
    res = await doFetch(url, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (e) {
    throw new ProviderError('PROVIDER_UNREACHABLE', `Provider request failed: ${e?.name === 'TimeoutError' ? 'timeout' : 'network error'}`);
  }
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 500) }; }
  if (!res.ok) {
    throw new ProviderError('PROVIDER_ERROR', `Provider returned HTTP ${res.status}`, 502, parsed);
  }
  return { status: res.status, body: parsed };
}
export const basicAuth = (user, pass) => 'Basic ' + btoa(`${user}:${pass}`);
// Never echo provider bodies that might contain secrets/PII back to clients;
// adapters map them to safe fields. This is only for server-side debugging.
export const safeProviderMessage = (err) => err instanceof ProviderError ? err.message : 'Provider call failed';
