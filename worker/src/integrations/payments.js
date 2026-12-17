// Payment gateway TEST orders: Razorpay Orders (rzp_test_*) or Paytm PG
// staging (securegw-stage.paytm.in) initiateTransaction with the real
// Paytm AES-128-CBC checksum. Live keys blocked unless ALLOW_LIVE_KEYS=true;
// Paytm host is hard-pinned to staging in this build.
import { fetchJson, basicAuth } from './http.js';
import { byId } from './env.js';
import { utf8, sha256Hex, randomHex, b64Encode } from './crypto.js';
import { isLiveRazorpayKey } from './bank.js';

export function buildRazorpayOrder(env, { amount_paise, receipt, notes }) {
  return {
    url: 'https://api.razorpay.com/v1/orders',
    headers: { authorization: basicAuth(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET) },
    body: { amount: amount_paise, currency: 'INR', receipt, notes: notes ?? {}, payment_capture: 1 },
  };
}

// Paytm checksum: sha256(body + '|' + salt) + salt, AES-128-CBC encrypted
// with the merchant key, IV '@@@@&&&&####$$$$' (Paytm's published scheme).
export async function paytmChecksum(bodyString, merchantKey, salt = randomHex(2)) {
  const hash = await sha256Hex(`${bodyString}|${salt}`);
  const keyBytes = utf8(String(merchantKey).padEnd(16, ' ').slice(0, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: utf8('@@@@&&&&####$$$$') }, key, utf8(hash + salt),
  );
  return b64Encode(new Uint8Array(cipher));
}
export async function buildPaytmStagingOrder(env, { amount_paise, order_id, customer_id }) {
  const body = {
    requestType: 'Payment', mid: env.PAYTM_MERCHANT_ID, websiteName: env.PAYTM_WEBSITE || 'WEBSTAGING',
    orderId: order_id, callbackUrl: env.PAYTM_CALLBACK_URL || undefined,
    txnAmount: { value: (amount_paise / 100).toFixed(2), currency: 'INR' },
    userInfo: { custId: customer_id || 'lifafa-demo-user' },
  };
  const bodyStr = JSON.stringify(body);
  const signature = await paytmChecksum(bodyStr, env.PAYTM_MERCHANT_KEY);
  return {
    url: `https://securegw-stage.paytm.in/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(env.PAYTM_MERCHANT_ID)}&orderId=${encodeURIComponent(order_id)}`,
    headers: {},
    body: { body, head: { signature } },
  };
}

export async function createPaymentOrder({ env, fetchImpl, amount_paise, receipt, customer_id }) {
  const amount = Number(amount_paise);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) {
    return { ok: false, status: 422, code: 'INVALID_AMOUNT', message: 'amount_paise must be a positive integer (max ₹1,00,000 in test mode).' };
  }
  const orderId = String(receipt || `lifafa_${randomHex(8)}`).slice(0, 40);
  const status = byId(env, 'payments');
  if (status.mode !== 'live-sandbox') {
    if (env.ALLOW_SIMULATED_FALLBACK === 'false') {
      return { ok: false, status: 503, code: 'INTEGRATION_NOT_CONFIGURED', message: 'Payments not configured.', missing_env: status.missing_env };
    }
    return {
      ok: true, status: 201,
      data: {
        order_id: `order_sim_${randomHex(8)}`, receipt: orderId, amount_paise: amount, currency: 'INR',
        status: 'created', mode: 'simulated', simulated: true, provider: 'simulated',
        label: 'SIMULATED — no gateway order created, no money moved',
      },
    };
  }
  if (status.provider === 'razorpay' && isLiveRazorpayKey(env.RAZORPAY_KEY_ID) && env.ALLOW_LIVE_KEYS !== 'true') {
    return { ok: false, status: 403, code: 'LIVE_KEYS_BLOCKED', message: 'Live Razorpay keys are blocked in this build. Use rzp_test_* keys, or set ALLOW_LIVE_KEYS=true deliberately.' };
  }
  try {
    if (status.provider === 'paytm_pg') {
      const req = await buildPaytmStagingOrder(env, { amount_paise: amount, order_id: orderId, customer_id });
      const { body } = await fetchJson(fetchImpl, req.url, { headers: req.headers, body: req.body });
      return {
        ok: true, status: 201,
        data: {
          order_id: orderId, amount_paise: amount, currency: 'INR', status: body?.body?.resultInfo?.resultStatus ?? 'initiated',
          txn_token_present: Boolean(body?.body?.txnToken), mode: 'live-sandbox', simulated: false, provider: 'paytm_pg',
          label: 'Paytm PG STAGING', checkout_host: 'securegw-stage.paytm.in',
        },
      };
    }
    const req = buildRazorpayOrder(env, { amount_paise: amount, receipt: orderId, notes: { product: 'paytm-lifafa' } });
    const { body } = await fetchJson(fetchImpl, req.url, { headers: req.headers, body: req.body });
    return {
      ok: true, status: 201,
      data: {
        order_id: body?.id ?? null, receipt: orderId, amount_paise: body?.amount ?? amount,
        currency: body?.currency ?? 'INR', status: body?.status ?? 'created',
        key_id: env.RAZORPAY_KEY_ID, // public key id, safe for checkout.js
        mode: 'live-sandbox', simulated: false, provider: 'razorpay', label: 'Razorpay TEST mode',
      },
    };
  } catch (e) {
    return { ok: false, status: 502, code: e.code ?? 'PROVIDER_ERROR', message: 'Order creation failed at provider.' };
  }
}
