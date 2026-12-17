// PAN verification via Sandbox.co.in (Quicko). Flow: POST /authenticate
// (x-api-key + x-api-secret) -> access_token, then POST /kyc/pan/verify.
// Re-check exact request/response fields against current Sandbox docs
// before first live use; response mapping below is defensive.
// DigiLocker note: it is an OAuth2 user-consent redirect flow
// (DIGILOCKER_CLIENT_ID/SECRET/REDIRECT_URI) issuing documents to the
// user-consented account — there is no server-only "verify this PAN" call,
// so it is documented in status, not wired as an adapter here.
import { fetchJson, ProviderError } from './http.js';
import { byId } from './env.js';
import { maskTail, sha256Hex } from './crypto.js';

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const normalizePan = (v) => String(v ?? '').trim().toUpperCase();

export function buildSandboxPanRequest(env, { pan, name }) {
  return {
    auth: {
      url: `${env.SANDBOX_BASE_URL || 'https://test-api.sandbox.co.in'}/authenticate`,
      headers: { 'x-api-key': env.SANDBOX_API_KEY, 'x-api-secret': env.SANDBOX_API_SECRET, 'x-api-version': env.SANDBOX_API_VERSION || '1.0' },
      body: {},
    },
    verify: {
      url: `${env.SANDBOX_BASE_URL || 'https://test-api.sandbox.co.in'}/kyc/pan/verify`,
      headers: (token) => ({ authorization: token, 'x-api-key': env.SANDBOX_API_KEY, 'x-api-version': env.SANDBOX_API_VERSION || '1.0' }),
      body: {
        '@entity': 'in.co.sandbox.kyc.pan_verification.request',
        pan, name_as_per_pan: name ?? '', consent: 'Y',
        reason: 'KYC verification for Paytm Lifafa mandate wallet onboarding',
      },
    },
  };
}

export async function verifyPan({ env, fetchImpl, pan, name }) {
  const clean = normalizePan(pan);
  if (!PAN_RE.test(clean)) return { ok: false, status: 422, code: 'INVALID_PAN_FORMAT', message: 'PAN must match AAAAA9999A.' };
  const status = byId(env, 'kyc_pan');
  if (status.mode !== 'live-sandbox') {
    if (env.ALLOW_SIMULATED_FALLBACK === 'false') {
      return { ok: false, status: 503, code: 'INTEGRATION_NOT_CONFIGURED', message: 'PAN verification not configured.', missing_env: status.missing_env };
    }
    // Deterministic simulated result; 4th PAN char encodes holder type (P=individual).
    return {
      ok: true, status: 200,
      data: {
        verified: true, mode: 'simulated', simulated: true, provider: 'simulated',
        label: 'SIMULATED — no PAN registry call made',
        pan_masked: maskTail(clean), holder_type: clean[3] === 'P' ? 'individual' : 'other',
        name_match: name ? 'not_checked_simulated' : null,
        reference: `sim_pan_${(await sha256Hex(clean)).slice(0, 12)}`,
      },
    };
  }
  try {
    const req = buildSandboxPanRequest(env, { pan: clean, name });
    const auth = await fetchJson(fetchImpl, req.auth.url, { headers: req.auth.headers, body: req.auth.body });
    const token = auth.body?.access_token ?? auth.body?.data?.access_token;
    if (!token) throw new ProviderError('PROVIDER_ERROR', 'Sandbox authenticate returned no access token');
    const res = await fetchJson(fetchImpl, req.verify.url, { headers: req.verify.headers(token), body: req.verify.body });
    const d = res.body?.data ?? res.body ?? {};
    const verified = d.status === 'VALID' || d.pan_status === 'VALID' || d.valid === true;
    return {
      ok: true, status: 200,
      data: {
        verified, mode: 'live-sandbox', simulated: false, provider: 'sandbox',
        pan_masked: maskTail(clean),
        name_match: d.name_match ?? d.name_as_per_pan_match ?? null,
        holder_type: d.category ?? (clean[3] === 'P' ? 'individual' : 'other'),
        reference: d.reference_id ?? res.body?.transaction_id ?? null,
      },
    };
  } catch (e) {
    return { ok: false, status: 502, code: e.code ?? 'PROVIDER_ERROR', message: 'PAN verification failed at provider.' };
  }
}
