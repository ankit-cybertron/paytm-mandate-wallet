// Bank account validation (penny-drop): RazorpayX fund-account validation
// or Cashfree Verification bank-account sync. TEST/SANDBOX ONLY: live
// Razorpay keys / Cashfree production are blocked unless ALLOW_LIVE_KEYS=true.
import { fetchJson, basicAuth } from './http.js';
import { byId } from './env.js';
import { maskTail, sha256Hex } from './crypto.js';

export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const isLiveRazorpayKey = (id) => String(id ?? '').startsWith('rzp_live_');

export function buildRazorpayxValidation(env, { account_number, ifsc, name }) {
  return {
    url: 'https://api.razorpay.com/v1/fund_accounts/validations',
    headers: { authorization: basicAuth(env.RAZORPAYX_KEY_ID, env.RAZORPAYX_KEY_SECRET) },
    body: {
      account_number: env.RAZORPAYX_ACCOUNT_NUMBER ?? undefined,
      fund_account: { account_type: 'bank_account', bank_account: { name: name ?? '', ifsc, account_number } },
      amount: 100, currency: 'INR', notes: { purpose: 'paytm-lifafa-pennydrop' },
    },
  };
}
export function buildCashfreeValidation(env, { account_number, ifsc, name }) {
  const base = env.CASHFREE_ENV === 'production' ? 'https://api.cashfree.com' : 'https://sandbox.cashfree.com';
  return {
    url: `${base}/verification/bank-account/sync`,
    headers: { 'x-client-id': env.CASHFREE_CLIENT_ID, 'x-client-secret': env.CASHFREE_CLIENT_SECRET, 'x-api-version': '2022-09-01' },
    body: { bank_account: account_number, ifsc, name: name ?? '' },
  };
}

export async function pennyDrop({ env, fetchImpl, account_number, ifsc, name }) {
  const acct = String(account_number ?? '').replace(/\s/g, '');
  const code = String(ifsc ?? '').trim().toUpperCase();
  if (!/^\d{6,18}$/.test(acct)) return { ok: false, status: 422, code: 'INVALID_ACCOUNT_NUMBER', message: 'Account number must be 6-18 digits.' };
  if (!IFSC_RE.test(code)) return { ok: false, status: 422, code: 'INVALID_IFSC', message: 'IFSC must match AAAA0XXXXXX.' };
  const status = byId(env, 'bank_pennydrop');
  if (status.mode !== 'live-sandbox') {
    if (env.ALLOW_SIMULATED_FALLBACK === 'false') {
      return { ok: false, status: 503, code: 'INTEGRATION_NOT_CONFIGURED', message: 'Bank validation not configured.', missing_env: status.missing_env };
    }
    return {
      ok: true, status: 200,
      data: {
        verified: true, mode: 'simulated', simulated: true, provider: 'simulated',
        label: 'SIMULATED — no penny-drop or bank call made',
        account_masked: maskTail(acct), ifsc: code, name_match: name ? 'not_checked_simulated' : null,
        reference: `sim_penny_${(await sha256Hex(acct + code)).slice(0, 12)}`,
      },
    };
  }
  if (env.ALLOW_LIVE_KEYS !== 'true'
    && ((status.provider === 'razorpayx' && isLiveRazorpayKey(env.RAZORPAYX_KEY_ID))
      || (status.provider === 'cashfree' && env.CASHFREE_ENV === 'production'))) {
    return { ok: false, status: 403, code: 'LIVE_KEYS_BLOCKED', message: 'Live bank-validation keys are blocked in this build. Use test/sandbox keys, or set ALLOW_LIVE_KEYS=true deliberately.' };
  }
  try {
    const req = status.provider === 'cashfree'
      ? buildCashfreeValidation(env, { account_number: acct, ifsc: code, name })
      : buildRazorpayxValidation(env, { account_number: acct, ifsc: code, name });
    const { body } = await fetchJson(fetchImpl, req.url, { headers: req.headers, body: req.body });
    const verified = status.provider === 'cashfree'
      ? (body?.account_status === 'VALID' || body?.status === 'SUCCESS')
      : (body?.status === 'completed' && body?.results?.account_status === 'active');
    return {
      ok: true, status: 200,
      data: {
        verified, mode: 'live-sandbox', simulated: false, provider: status.provider,
        account_masked: maskTail(acct), ifsc: code,
        name_at_bank: body?.name_at_bank ?? body?.results?.registered_name ?? null,
        name_match: body?.name_match_result ?? body?.results?.name_match ?? null,
        reference: body?.id ?? body?.reference_id ?? null,
      },
    };
  } catch (e) {
    return { ok: false, status: 502, code: e.code ?? 'PROVIDER_ERROR', message: 'Bank validation failed at provider.' };
  }
}
