// Integration router: status + adapter endpoints with rate limiting and
// idempotency. State (OTP challenges, buckets, idempotency cache) is
// in-memory here; production homes: D1 (worker/db/schema.sql), KV
// SESSION_KV, or the Household Durable Object (single-threaded check+write).
import { integrationsStatus } from './env.js';
import { OtpStore, sendOtp, verifyOtp } from './otp.js';
import { verifyPan } from './kyc.js';
import { checkFace } from './face.js';
import { pennyDrop } from './bank.js';
import { createPaymentOrder } from './payments.js';
import { parseBill } from './ai.js';
import { signJwt } from './auth.js';
import { sha256Hex } from './crypto.js';

export const INTEGRATION_ROUTES = new Set([
  '/api/integrations/status', '/api/otp/send', '/api/otp/verify',
  '/api/kyc/pan', '/api/kyc/face', '/api/bank/pennydrop',
  '/api/payments/order', '/api/ai/parse-bill',
]);
export const isIntegrationRoute = (path) => INTEGRATION_ROUTES.has(path);

export function createIntegrationState() {
  return { otp: new OtpStore(), buckets: new Map(), idempotency: new Map() };
}
const defaultState = createIntegrationState();
export const __resetIntegrationsForTests = () => {
  defaultState.otp = new OtpStore(); defaultState.buckets.clear(); defaultState.idempotency.clear();
};

const json = (status, payload) => new Response(JSON.stringify(payload), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, idempotency-key, x-actor-id, authorization',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  },
});
const ok = (status, data) => json(status, { ok: true, data });
const err = (status, code, message, extra) => json(status, { ok: false, error: { code, message }, ...(extra ? { data: extra } : {}) });
const fromResult = (r) => r.ok
  ? ok(r.status, r.data)
  : err(r.status, r.code, r.message, {
    ...(r.missing_env ? { missing_env: r.missing_env } : {}),
    ...(r.attempts_remaining !== undefined ? { attempts_remaining: r.attempts_remaining } : {}),
    ...(r.retry_after_seconds ? { retry_after_seconds: r.retry_after_seconds } : {}),
  });

const LIMITS = { // [max, windowMs]
  '/api/otp/send': [5, 10 * 60_000], '/api/otp/verify': [15, 10 * 60_000],
  '/api/kyc/pan': [20, 60_000], '/api/kyc/face': [20, 60_000],
  '/api/bank/pennydrop': [20, 60_000], '/api/payments/order': [20, 60_000],
  '/api/ai/parse-bill': [30, 60_000],
};
function rateLimited(state, path, identity, now) {
  const [max, windowMs] = LIMITS[path] ?? [60, 60_000];
  const key = `${path}|${identity}`;
  const hits = (state.buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) { state.buckets.set(key, hits); return true; }
  hits.push(now); state.buckets.set(key, hits);
  return false;
}

export async function handleIntegrationRequest(request, env = {}, deps = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const state = deps.state ?? defaultState;
  const fetchImpl = deps.fetchImpl;
  const now = deps.now ?? Date.now();

  if (request.method === 'GET' && path === '/api/integrations/status') {
    return ok(200, integrationsStatus(env));
  }
  if (request.method !== 'POST') return err(404, 'NOT_FOUND', `No route ${request.method} ${path}`);

  let body = {};
  const text = await request.text();
  if (text) { try { body = JSON.parse(text); } catch { return err(400, 'INVALID_JSON', 'Request body must be JSON.'); } }

  const identity = request.headers.get('cf-connecting-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? request.headers.get('x-actor-id') ?? body.actor_id ?? 'anonymous';
  const destKey = body.destination ?? body.pan ?? body.account_number ?? '';
  if (rateLimited(state, path, `${identity}|${destKey}`, now)) {
    return err(429, 'RATE_LIMITED', 'Too many requests; wait and retry.');
  }

  // Idempotency: required on money-adjacent calls, honoured everywhere.
  const idemKey = request.headers.get('idempotency-key');
  if (['/api/payments/order', '/api/bank/pennydrop'].includes(path) && !idemKey) {
    return err(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header required on this call.');
  }
  let idemSlot = null; let bodyHash = null;
  if (idemKey) {
    idemSlot = `${path}|${idemKey}`;
    bodyHash = await sha256Hex(JSON.stringify(body));
    const prior = state.idempotency.get(idemSlot);
    if (prior) {
      if (prior.bodyHash !== bodyHash) return err(409, 'IDEMPOTENCY_CONFLICT', 'Same Idempotency-Key with a different body.');
      const replay = JSON.parse(prior.payload);
      if (replay.ok && replay.data) replay.data = { ...replay.data, replayed: true };
      return json(prior.status, replay);
    }
  }
  const finish = async (response) => {
    if (idemSlot) {
      const payload = await response.clone().text();
      // Cache successes and deterministic client errors; never cache 5xx/429.
      if (response.status < 500 && response.status !== 429) {
        state.idempotency.set(idemSlot, { bodyHash, status: response.status, payload, at: now });
      }
    }
    return response;
  };

  switch (path) {
    case '/api/otp/send':
      return finish(fromResult(await sendOtp({
        env, fetchImpl, store: state.otp, channel: body.channel ?? 'sms',
        destination: body.destination ?? body.mobile ?? body.phone ?? body.email, now, codeGen: deps.codeGen,
      })));
    case '/api/otp/verify': {
      const r = await verifyOtp({
        env, fetchImpl, store: state.otp, challenge_id: body.challenge_id,
        destination: body.destination ?? body.mobile ?? body.phone ?? body.email,
        channel: body.channel ?? 'sms', code: body.code ?? body.otp, now,
      });
      if (r.ok) { // issue a real HS256 session JWT (sim-labelled without JWT_SECRET)
        const session = await signJwt(env, { sub: r.data.destination_masked, channel: r.data.channel }, { now });
        r.data = { ...r.data, token: session.token, session_token: session.token, session_mode: session.mode, token_type: 'Bearer' };
      }
      return finish(fromResult(r));
    }
    case '/api/kyc/pan':
      return finish(fromResult(await verifyPan({ env, fetchImpl, pan: body.pan, name: body.name })));
    case '/api/kyc/face':
      return finish(fromResult(await checkFace({
        env, fetchImpl, image_base64: body.image_base64, reference_base64: body.reference_base64,
        now: new Date(now),
      })));
    case '/api/bank/pennydrop':
      return finish(fromResult(await pennyDrop({
        env, fetchImpl, account_number: body.account_number, ifsc: body.ifsc, name: body.name,
      })));
    case '/api/payments/order':
      return finish(fromResult(await createPaymentOrder({
        env, fetchImpl, amount_paise: body.amount_paise, receipt: body.receipt ?? body.order_id,
        customer_id: body.customer_id,
      })));
    case '/api/ai/parse-bill':
      return finish(fromResult(await parseBill({
        env, fetchImpl, bill_text: body.bill_text, mandate_billers: body.mandate_billers ?? [], now,
      })));
    default:
      return err(404, 'NOT_FOUND', `No route POST ${path}`);
  }
}
