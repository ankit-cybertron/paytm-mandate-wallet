import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { handleIntegrationRequest, createIntegrationState } from '../src/integrations/index.js';
import { integrationsStatus } from '../src/integrations/env.js';
import { signJwt, verifyJwt } from '../src/integrations/auth.js';
import { paytmChecksum, buildPaytmStagingOrder } from '../src/integrations/payments.js';
import { signSigV4 } from '../src/integrations/face.js';

// Mocked fetch: records calls, answers by URL substring. No real network.
function mockFetch(routes) {
  const calls = [];
  const impl = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    for (const [needle, reply] of Object.entries(routes)) {
      if (String(url).includes(needle)) {
        const body = typeof reply === 'function' ? reply(opts) : reply;
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response(JSON.stringify({ error: 'unmocked' }), { status: 404 });
  };
  return { impl, calls };
}
let seq = 0;
async function call(path, body, { env = {}, fetchImpl, state, key, method = 'POST' } = {}) {
  const res = await handleIntegrationRequest(new Request('http://demo.test' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(key !== null ? { 'idempotency-key': key ?? `int-${++seq}` } : {}) },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  }), env, { fetchImpl, state: state ?? createIntegrationState() });
  return { status: res.status, body: await res.json() };
}
const IMG = Buffer.alloc(4096, 7).toString('base64');

test('status: simulated by default, names only, secrets never leak', async () => {
  const s = integrationsStatus({});
  assert.equal(s.integrations.length, 8);
  assert.ok(s.integrations.every((i) => i.mode === 'simulated' && i.missing_env.length > 0));
  const withKeys = integrationsStatus({ MSG91_AUTH_KEY: 'sekrit-value-123', MSG91_TEMPLATE_ID: 'tpl', OPENAI_API_KEY: 'sk-sekrit' });
  const otp = withKeys.integrations.find((i) => i.id === 'otp_sms');
  assert.equal(otp.mode, 'live-sandbox'); assert.equal(otp.provider, 'msg91'); assert.deepEqual(otp.missing_env, []);
  assert.ok(!JSON.stringify(withKeys).includes('sekrit'));
  const r = await worker.fetch(new Request('http://demo.test/api/integrations/status'), {});
  assert.equal(r.status, 200);
  assert.equal((await r.json()).data.product, 'Paytm Lifafa — Mandate Wallet');
});

test('OTP simulated: hashed, expiry, attempts, single-use, cooldown, JWT issued', async () => {
  const state = createIntegrationState();
  let r = await call('/api/otp/send', { phone: '9876543210' }, { state });
  assert.equal(r.body.data.mode, 'simulated');
  assert.match(r.body.data.demo_otp, /^\d{6}$/);
  const { challenge_id, demo_otp } = r.body.data;
  const rec = state.otp.get(challenge_id);
  assert.ok(rec.code_hash && !JSON.stringify(rec).includes(demo_otp), 'code never stored raw');
  r = await call('/api/otp/send', { phone: '9876543210' }, { state });
  assert.equal(r.body.error.code, 'OTP_COOLDOWN');
  r = await call('/api/otp/verify', { challenge_id, code: '000000' === demo_otp ? '111111' : '000000' }, { state });
  assert.equal(r.body.error.code, 'OTP_INVALID'); assert.equal(r.body.data.attempts_remaining, 4);
  r = await call('/api/otp/verify', { challenge_id, code: demo_otp }, { state });
  assert.equal(r.body.data.verified, true);
  assert.ok(r.body.data.session_token.split('.').length === 3);
  assert.equal(r.body.data.session_mode, 'simulated');
  r = await call('/api/otp/verify', { challenge_id, code: demo_otp }, { state });
  assert.equal(r.body.error.code, 'OTP_ALREADY_USED');
  // expiry
  const state2 = createIntegrationState();
  r = await call('/api/otp/send', { email: 'a@b.in', channel: 'email' }, { state: state2 });
  state2.otp.get(r.body.data.challenge_id).expires_at = Date.now() - 1;
  r = await call('/api/otp/verify', { challenge_id: r.body.data.challenge_id, code: '123456' }, { state: state2 });
  assert.equal(r.body.error.code, 'OTP_EXPIRED');
  r = await call('/api/otp/send', { phone: '123' }, { state: createIntegrationState() });
  assert.equal(r.body.error.code, 'INVALID_DESTINATION');
});

test('OTP MSG91 + Resend + Twilio Verify adapters (mocked fetch)', async () => {
  const { impl, calls } = mockFetch({ 'control.msg91.com': { type: 'success', request_id: 'msg1' } });
  const env = { MSG91_AUTH_KEY: 'k', MSG91_TEMPLATE_ID: 'tpl1' };
  const state = createIntegrationState();
  let r = await call('/api/otp/send', { phone: '+919876543210' }, { env, fetchImpl: impl, state });
  assert.equal(r.body.data.provider, 'msg91'); assert.equal(r.body.data.demo_otp, undefined);
  assert.equal(calls[0].opts.headers.authkey, 'k');
  const sentCode = JSON.parse(calls[0].opts.body).recipients[0].OTP;
  r = await call('/api/otp/verify', { challenge_id: r.body.data.challenge_id, code: sentCode }, { env, fetchImpl: impl, state });
  assert.equal(r.body.data.verified, true);

  const resend = mockFetch({ 'api.resend.com': { id: 'email_1' } });
  r = await call('/api/otp/send', { channel: 'email', email: 'x@y.in' },
    { env: { RESEND_API_KEY: 're_k', RESEND_FROM_EMAIL: 'Lifafa <otp@x.in>' }, fetchImpl: resend.impl, state: createIntegrationState() });
  assert.equal(r.body.data.provider, 'resend'); assert.equal(r.body.data.provider_ref, 'email_1');

  const twilio = mockFetch({ '/Verifications': { sid: 'VE1', status: 'pending' }, '/VerificationCheck': { status: 'approved' } });
  const tEnv = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', TWILIO_VERIFY_SERVICE_SID: 'VA1', OTP_SMS_PROVIDER: 'twilio' };
  const tState = createIntegrationState();
  r = await call('/api/otp/send', { phone: '9876543210' }, { env: tEnv, fetchImpl: twilio.impl, state: tState });
  assert.equal(r.body.data.provider, 'twilio');
  r = await call('/api/otp/verify', { challenge_id: r.body.data.challenge_id, code: '123456' }, { env: tEnv, fetchImpl: twilio.impl, state: tState });
  assert.equal(r.body.data.verified, true);
});

test('PAN: simulated + Sandbox.co.in mocked auth/verify', async () => {
  let r = await call('/api/kyc/pan', { pan: 'ABCDE1234F', name: 'Test' });
  assert.equal(r.body.data.simulated, true); assert.equal(r.body.data.pan_masked.endsWith('234F'), true);
  r = await call('/api/kyc/pan', { pan: 'bad' });
  assert.equal(r.body.error.code, 'INVALID_PAN_FORMAT');
  const { impl, calls } = mockFetch({
    '/authenticate': { access_token: 'tok123' },
    '/kyc/pan/verify': { data: { status: 'VALID', name_match: true } },
  });
  r = await call('/api/kyc/pan', { pan: 'ABCDE1234F', name: 'Test' },
    { env: { SANDBOX_API_KEY: 'k', SANDBOX_API_SECRET: 's' }, fetchImpl: impl });
  assert.equal(r.body.data.verified, true); assert.equal(r.body.data.provider, 'sandbox');
  assert.equal(calls[1].opts.headers.authorization, 'tok123');
});

test('Face: simulated labelled, SigV4 signing, Rekognition mocked', async () => {
  let r = await call('/api/kyc/face', { image_base64: IMG });
  assert.equal(r.body.data.face_detected, null); assert.match(r.body.data.label, /SIMULATED/);
  const headers = await signSigV4({
    accessKeyId: 'AKID', secretAccessKey: 'secret', region: 'ap-south-1', service: 'rekognition',
    url: 'https://rekognition.ap-south-1.amazonaws.com/', body: '{}', now: new Date('2026-12-17T00:00:00Z'),
    headers: { 'x-amz-target': 'RekognitionService.DetectFaces' },
  });
  assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID\/20261217\/ap-south-1\/rekognition\/aws4_request, SignedHeaders=host;x-amz-date;x-amz-target, Signature=[0-9a-f]{64}$/);
  const { impl, calls } = mockFetch({ 'rekognition.ap-south-1.amazonaws.com': { FaceDetails: [{ Confidence: 99.1, Quality: { Brightness: 80 } }] } });
  r = await call('/api/kyc/face', { image_base64: IMG },
    { env: { AWS_ACCESS_KEY_ID: 'AKID', AWS_SECRET_ACCESS_KEY: 'secret' }, fetchImpl: impl });
  assert.equal(r.body.data.face_detected, true); assert.equal(r.body.data.provider, 'aws_rekognition');
  assert.match(calls[0].opts.headers.authorization, /^AWS4-HMAC-SHA256 /);
});

test('Bank penny-drop: simulated, RazorpayX mocked, live keys blocked, idempotency', async () => {
  let r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234', name: 'Test' });
  assert.equal(r.body.data.simulated, true);
  r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'BAD' });
  assert.equal(r.body.error.code, 'INVALID_IFSC');
  r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234' }, { key: null });
  assert.equal(r.body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
  const { impl } = mockFetch({ 'fund_accounts/validations': { id: 'fav_1', status: 'completed', results: { account_status: 'active', registered_name: 'TEST' } } });
  const env = { RAZORPAYX_KEY_ID: 'rzp_test_1', RAZORPAYX_KEY_SECRET: 's' };
  const state = createIntegrationState();
  r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234' }, { env, fetchImpl: impl, state, key: 'penny-1' });
  assert.equal(r.body.data.verified, true);
  const replay = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234' }, { env, fetchImpl: impl, state, key: 'penny-1' });
  assert.equal(replay.body.data.replayed, true);
  const conflict = await call('/api/bank/pennydrop', { account_number: '99999999999', ifsc: 'HDFC0001234' }, { env, fetchImpl: impl, state, key: 'penny-1' });
  assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
  r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234' },
    { env: { RAZORPAYX_KEY_ID: 'rzp_live_1', RAZORPAYX_KEY_SECRET: 's' }, fetchImpl: impl });
  assert.equal(r.body.error.code, 'LIVE_KEYS_BLOCKED');
  const cf = mockFetch({ 'sandbox.cashfree.com': { account_status: 'VALID', name_at_bank: 'TEST' } });
  r = await call('/api/bank/pennydrop', { account_number: '12345678901', ifsc: 'HDFC0001234' },
    { env: { CASHFREE_CLIENT_ID: 'c', CASHFREE_CLIENT_SECRET: 's' }, fetchImpl: cf.impl });
  assert.equal(r.body.data.provider, 'cashfree'); assert.equal(r.body.data.verified, true);
});

test('Payments: simulated, Razorpay test order mocked, live blocked, Paytm staging checksum', async () => {
  let r = await call('/api/payments/order', { amount_paise: 124000 });
  assert.equal(r.body.data.simulated, true); assert.match(r.body.data.order_id, /^order_sim_/);
  const { impl, calls } = mockFetch({ 'api.razorpay.com/v1/orders': { id: 'order_test1', amount: 124000, currency: 'INR', status: 'created' } });
  r = await call('/api/payments/order', { amount_paise: 124000 },
    { env: { RAZORPAY_KEY_ID: 'rzp_test_1', RAZORPAY_KEY_SECRET: 's' }, fetchImpl: impl });
  assert.equal(r.body.data.order_id, 'order_test1'); assert.equal(r.body.data.label, 'Razorpay TEST mode');
  assert.equal(JSON.parse(calls[0].opts.body).amount, 124000);
  r = await call('/api/payments/order', { amount_paise: 100 },
    { env: { RAZORPAY_KEY_ID: 'rzp_live_1', RAZORPAY_KEY_SECRET: 's' }, fetchImpl: impl });
  assert.equal(r.body.error.code, 'LIVE_KEYS_BLOCKED');
  // Paytm checksum deterministic with fixed salt; staging host pinned.
  const c1 = await paytmChecksum('{"a":1}', '1234567890abcdef', 'abcd');
  const c2 = await paytmChecksum('{"a":1}', '1234567890abcdef', 'abcd');
  assert.equal(c1, c2); assert.ok(c1.length > 20);
  const req = await buildPaytmStagingOrder({ PAYTM_MERCHANT_ID: 'MID1', PAYTM_MERCHANT_KEY: '1234567890abcdef' },
    { amount_paise: 99900, order_id: 'ord1' });
  assert.match(req.url, /^https:\/\/securegw-stage\.paytm\.in\//);
  assert.ok(req.body.head.signature);
  const paytm = mockFetch({ 'securegw-stage.paytm.in': { body: { txnToken: 'tok', resultInfo: { resultStatus: 'S' } } } });
  r = await call('/api/payments/order', { amount_paise: 99900 },
    { env: { PAYTM_MERCHANT_ID: 'MID1', PAYTM_MERCHANT_KEY: '1234567890abcdef' }, fetchImpl: paytm.impl });
  assert.equal(r.body.data.provider, 'paytm_pg'); assert.equal(r.body.data.txn_token_present, true);
});

test('AI parse-bill: local fallback + OpenAI/Anthropic/Gemini mocked + provider failure fallback', async () => {
  let r = await call('/api/ai/parse-bill', { bill_text: 'Electricity ₹1,240 bill no ELEC-1 Dec 2026' });
  assert.equal(r.body.data.provider, 'local_parser'); assert.equal(r.body.data.extraction.amount_paise, 124000);
  const extraction = { biller_id: 'electricity', biller_name: 'BSES', amount_paise: 124000, bill_id: 'ELEC-1', period: '2026-12', due_date: null, confidence: 0.95 };
  const openai = mockFetch({ 'api.openai.com': { choices: [{ message: { content: JSON.stringify(extraction) } }] } });
  r = await call('/api/ai/parse-bill', { bill_text: 'x' }, { env: { OPENAI_API_KEY: 'k' }, fetchImpl: openai.impl });
  assert.equal(r.body.data.provider, 'openai'); assert.equal(r.body.data.extraction.amount_paise, 124000);
  assert.equal(JSON.parse(openai.calls[0].opts.body).response_format.type, 'json_schema');
  const anthropic = mockFetch({ 'api.anthropic.com': { content: [{ type: 'text', text: JSON.stringify(extraction) }] } });
  r = await call('/api/ai/parse-bill', { bill_text: 'x' }, { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl: anthropic.impl });
  assert.equal(r.body.data.provider, 'anthropic');
  const gemini = mockFetch({ 'generativelanguage.googleapis.com': { candidates: [{ content: { parts: [{ text: JSON.stringify(extraction) }] } }] } });
  r = await call('/api/ai/parse-bill', { bill_text: 'x' }, { env: { GEMINI_API_KEY: 'k' }, fetchImpl: gemini.impl });
  assert.equal(r.body.data.provider, 'gemini');
  const down = mockFetch({}); // 404 everywhere
  r = await call('/api/ai/parse-bill', { bill_text: 'Water ₹600 bill no WTR-1 Dec 2026' },
    { env: { OPENAI_API_KEY: 'k' }, fetchImpl: down.impl });
  assert.equal(r.body.data.provider, 'local_parser'); assert.equal(r.body.data.fallback_reason, 'provider_call_failed');
});

test('JWT HS256: sign/verify, tamper, expiry, sim labelling', async () => {
  const env = { JWT_SECRET: 'test-secret-not-real' };
  const { token, mode } = await signJwt(env, { sub: 'user-1' });
  assert.equal(mode, 'live-sandbox');
  assert.equal((await verifyJwt(env, token)).ok, true);
  assert.equal((await verifyJwt(env, token.slice(0, -2) + 'xx')).ok, false);
  const expired = await signJwt(env, { sub: 'u' }, { now: Date.now() - 7_200_000, ttlSeconds: 60 });
  assert.equal((await verifyJwt(env, expired.token)).code, 'JWT_EXPIRED');
  const sim = await signJwt({}, { sub: 'u' });
  assert.equal(sim.simulated, true); assert.equal(sim.payload.sim, true);
});

test('rate limit + simulated-fallback-off guard', async () => {
  const state = createIntegrationState();
  let last;
  for (let i = 0; i < 6; i++) {
    last = await call('/api/otp/send', { phone: `98765432${10 + i}` }, { state });
  }
  // distinct destinations share the IP bucket key suffix per destination, so
  // hammer one destination for the limit check instead:
  const state2 = createIntegrationState();
  for (let i = 0; i < 6; i++) {
    last = await call('/api/kyc/pan', { pan: 'ABCDE1234F' }, { state: state2 });
  }
  assert.equal(last.body.ok, true); // 6 < 20/min
  for (let i = 0; i < 15; i++) last = await call('/api/kyc/pan', { pan: 'ABCDE1234F' }, { state: state2 });
  assert.equal(last.body.error.code, 'RATE_LIMITED');
  const r = await call('/api/kyc/pan', { pan: 'ABCDE1234F' }, { env: { ALLOW_SIMULATED_FALLBACK: 'false' } });
  assert.equal(r.status, 503); assert.deepEqual(r.body.data.missing_env, ['SANDBOX_API_KEY', 'SANDBOX_API_SECRET']);
});
