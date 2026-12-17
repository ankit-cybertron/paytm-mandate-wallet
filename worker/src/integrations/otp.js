// OTP: real server-side logic in every mode. Our code is stored only as
// SHA-256(salt:destination:code) with per-challenge salt, 5-min expiry,
// max attempts, single use, resend cooldown. Delivery adapters: MSG91
// (our code via Flow template), Resend email (our code), Twilio Verify
// (provider-managed code: start/check), or labelled simulated delivery.
import { sha256Hex, randomHex, randomDigits, timingSafeEqual, maskTail } from './crypto.js';
import { fetchJson, basicAuth, ProviderError } from './http.js';
import { byId } from './env.js';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 30_000;

export const normalizePhone = (raw) => {
  const digits = String(raw ?? '').replace(/[^\d+]/g, '');
  const m = digits.match(/^(\+91|91|0)?([6-9]\d{9})$/);
  return m ? `+91${m[2]}` : (/^\+\d{8,15}$/.test(digits) ? digits : null);
};
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v ?? ''));

// In-memory store: production home is D1 (otp_challenges) or the Household
// DO / KV with TTL — see worker/db/schema.sql. Interface is async-ready.
export class OtpStore {
  constructor() { this.map = new Map(); }
  get(id) { return this.map.get(id); }
  set(id, rec) { this.map.set(id, rec); }
  delete(id) { this.map.delete(id); }
  latestFor(destination, channel) {
    let best = null;
    for (const rec of this.map.values()) {
      if (rec.destination === destination && rec.channel === channel && (!best || rec.created_at > best.created_at)) best = rec;
    }
    return best;
  }
}

async function deliverMsg91(env, fetchImpl, phone, code) {
  const variable = env.MSG91_OTP_VARIABLE || 'OTP';
  const { body } = await fetchJson(fetchImpl, 'https://control.msg91.com/api/v5/flow/', {
    headers: { authkey: env.MSG91_AUTH_KEY },
    body: {
      template_id: env.MSG91_TEMPLATE_ID, short_url: '0',
      ...(env.MSG91_SENDER_ID ? { sender: env.MSG91_SENDER_ID } : {}),
      recipients: [{ mobiles: phone.replace('+', ''), [variable]: code }],
    },
  });
  return { provider_ref: body?.request_id ?? body?.message ?? null };
}
async function deliverResend(env, fetchImpl, email, code) {
  const { body } = await fetchJson(fetchImpl, 'https://api.resend.com/emails', {
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}` },
    body: {
      from: env.RESEND_FROM_EMAIL, to: [email],
      subject: 'Your Paytm Lifafa verification code',
      text: `Your Paytm Lifafa verification code is ${code}. It expires in 5 minutes. Never share it with anyone.`,
      html: `<p>Your Paytm Lifafa verification code is <strong>${code}</strong>.</p><p>It expires in 5 minutes. Never share it with anyone.</p>`,
    },
  });
  return { provider_ref: body?.id ?? null };
}
async function twilioVerifyStart(env, fetchImpl, phone) {
  const url = `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/Verifications`;
  const { body } = await fetchJson(fetchImpl, url, {
    headers: { authorization: basicAuth(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: phone, Channel: 'sms' }).toString(),
  });
  return { provider_ref: body?.sid ?? null };
}
async function twilioVerifyCheck(env, fetchImpl, phone, code) {
  const url = `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/VerificationCheck`;
  const { body } = await fetchJson(fetchImpl, url, {
    headers: { authorization: basicAuth(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: phone, Code: code }).toString(),
  });
  return body?.status === 'approved';
}

export async function sendOtp({ env, fetchImpl, store, channel = 'sms', destination, now = Date.now(), codeGen = () => randomDigits(6) }) {
  const dest = channel === 'email' ? String(destination ?? '').trim().toLowerCase() : normalizePhone(destination);
  if (channel === 'email' ? !isEmail(dest) : !dest) {
    return { ok: false, status: 422, code: 'INVALID_DESTINATION', message: channel === 'email' ? 'Valid email required.' : 'Valid mobile number required (Indian 10-digit or E.164).' };
  }
  const prev = store.latestFor(dest, channel);
  if (prev && !prev.consumed && now - prev.created_at < OTP_RESEND_COOLDOWN_MS) {
    return { ok: false, status: 429, code: 'OTP_COOLDOWN', message: 'Wait before requesting another code.', retry_after_seconds: Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - prev.created_at)) / 1000) };
  }
  const status = byId(env, channel === 'email' ? 'email' : 'otp_sms');
  const live = status.mode === 'live-sandbox';
  if (!live && env.ALLOW_SIMULATED_FALLBACK === 'false') {
    return { ok: false, status: 503, code: 'INTEGRATION_NOT_CONFIGURED', message: `${status.label} not configured.`, missing_env: status.missing_env };
  }
  const providerManaged = live && channel === 'sms' && status.provider === 'twilio';
  const code = providerManaged ? null : codeGen();
  const salt = randomHex(16);
  const rec = {
    challenge_id: `otp_${randomHex(12)}`, channel, destination: dest,
    code_hash: code ? await sha256Hex(`${salt}:${dest}:${code}`) : null, salt,
    provider: live ? status.provider : 'simulated', mode: live ? 'live-sandbox' : 'simulated',
    provider_managed: providerManaged, attempts: 0, max_attempts: OTP_MAX_ATTEMPTS,
    created_at: now, expires_at: now + OTP_TTL_MS, consumed: false,
  };
  let providerRef = null;
  try {
    if (live && channel === 'sms' && status.provider === 'msg91') providerRef = (await deliverMsg91(env, fetchImpl, dest, code)).provider_ref;
    else if (live && channel === 'email') providerRef = (await deliverResend(env, fetchImpl, dest, code)).provider_ref;
    else if (providerManaged) providerRef = (await twilioVerifyStart(env, fetchImpl, dest)).provider_ref;
  } catch (e) {
    return { ok: false, status: e instanceof ProviderError ? e.status : 502, code: e.code ?? 'PROVIDER_ERROR', message: 'OTP delivery failed at provider.' };
  }
  store.set(rec.challenge_id, rec);
  return {
    ok: true, status: 200,
    data: {
      challenge_id: rec.challenge_id, channel, destination_masked: channel === 'email' ? dest.replace(/^(.).*(@.*)$/, '$1***$2') : maskTail(dest),
      mode: rec.mode, simulated: !live, provider: rec.provider, provider_ref: providerRef,
      expires_in_seconds: OTP_TTL_MS / 1000,
      // Demo affordance, simulated mode ONLY (disable: SIMULATED_OTP_ECHO=false).
      ...(!live && env.SIMULATED_OTP_ECHO !== 'false' ? { demo_otp: code, label: 'SIMULATED — no SMS/email sent' } : {}),
      ...(live ? {} : { label: 'SIMULATED — no SMS/email sent' }),
    },
  };
}

export async function verifyOtp({ env, fetchImpl, store, challenge_id, destination, channel = 'sms', code, now = Date.now() }) {
  const dest = channel === 'email' ? String(destination ?? '').trim().toLowerCase() : normalizePhone(destination);
  const rec = challenge_id ? store.get(challenge_id) : (dest ? store.latestFor(dest, channel) : null);
  if (!rec) return { ok: false, status: 404, code: 'OTP_NOT_FOUND', message: 'No OTP challenge found. Request a new code.' };
  if (rec.consumed) return { ok: false, status: 409, code: 'OTP_ALREADY_USED', message: 'This code was already used. Request a new code.' };
  if (now > rec.expires_at) { rec.consumed = true; return { ok: false, status: 410, code: 'OTP_EXPIRED', message: 'Code expired. Request a new code.' }; }
  if (rec.attempts >= rec.max_attempts) return { ok: false, status: 429, code: 'OTP_ATTEMPTS_EXCEEDED', message: 'Too many wrong attempts. Request a new code.' };
  const submitted = String(code ?? '').trim();
  if (!/^\d{4,8}$/.test(submitted)) return { ok: false, status: 422, code: 'INVALID_CODE_FORMAT', message: 'Code must be digits.' };
  rec.attempts += 1;
  let valid = false;
  try {
    if (rec.provider_managed) valid = await twilioVerifyCheck(env, fetchImpl, rec.destination, submitted);
    else valid = timingSafeEqual(await sha256Hex(`${rec.salt}:${rec.destination}:${submitted}`), rec.code_hash);
  } catch {
    return { ok: false, status: 502, code: 'PROVIDER_ERROR', message: 'OTP verification failed at provider.' };
  }
  if (!valid) {
    return { ok: false, status: 401, code: 'OTP_INVALID', message: 'Incorrect code.', attempts_remaining: Math.max(0, rec.max_attempts - rec.attempts) };
  }
  rec.consumed = true;
  return {
    ok: true, status: 200,
    data: {
      verified: true, challenge_id: rec.challenge_id, channel: rec.channel,
      destination_masked: rec.channel === 'email' ? rec.destination.replace(/^(.).*(@.*)$/, '$1***$2') : maskTail(rec.destination),
      mode: rec.mode, simulated: rec.mode === 'simulated', provider: rec.provider,
    },
  };
}
