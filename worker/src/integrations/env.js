// Integration registry: env-key detection + status. NEVER returns values,
// only env var NAMES. Adding keys activates real sandbox/test provider calls
// (OTP/email really send; money providers are test-mode only, live keys are
// blocked unless ALLOW_LIVE_KEYS=true). No keys -> labelled simulated mode.
export const INTEGRATIONS = [
  {
    id: 'otp_sms', label: 'OTP SMS', providerEnv: 'OTP_SMS_PROVIDER',
    providers: {
      msg91: { required: ['MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID'], optional: ['MSG91_SENDER_ID', 'MSG91_OTP_VARIABLE'] },
      twilio: { required: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_VERIFY_SERVICE_SID'], optional: [] },
    },
    order: ['msg91', 'twilio'],
    notes: 'MSG91: our hashed OTP delivered via Flow template. Twilio Verify: provider-managed code (start/check).',
  },
  {
    id: 'email', label: 'Email OTP / transactional (Resend)', providerEnv: null,
    providers: { resend: { required: ['RESEND_API_KEY', 'RESEND_FROM_EMAIL'], optional: [] } },
    order: ['resend'], notes: 'Resend POST /emails. From-domain must be verified in Resend.',
  },
  {
    id: 'kyc_pan', label: 'PAN / KYC', providerEnv: null,
    providers: {
      sandbox: { required: ['SANDBOX_API_KEY', 'SANDBOX_API_SECRET'], optional: ['SANDBOX_API_VERSION', 'SANDBOX_BASE_URL'] },
      digilocker: { required: ['DIGILOCKER_CLIENT_ID', 'DIGILOCKER_CLIENT_SECRET', 'DIGILOCKER_REDIRECT_URI'], optional: [] },
    },
    order: ['sandbox'],
    notes: 'Sandbox.co.in (Quicko) PAN verify is the wired adapter. DigiLocker is OAuth user-consent flow (redirect + token exchange), not a server-only verify call; env names reserved, adapter not wired.',
  },
  {
    id: 'face', label: 'Face / liveness', providerEnv: 'FACE_PROVIDER',
    providers: {
      aws_rekognition: { required: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'], optional: ['AWS_REGION', 'AWS_SESSION_TOKEN'] },
      azure_face: { required: ['AZURE_FACE_ENDPOINT', 'AZURE_FACE_KEY'], optional: [] },
    },
    order: ['aws_rekognition', 'azure_face'],
    notes: 'Rekognition DetectFaces/CompareFaces via SigV4. Face Liveness needs a session (CreateFaceLivenessSession) + client Amplify component; not a plain REST check, so it is documented, not wired here.',
  },
  {
    id: 'bank_pennydrop', label: 'Bank penny-drop / account validation', providerEnv: 'BANK_PROVIDER',
    providers: {
      razorpayx: { required: ['RAZORPAYX_KEY_ID', 'RAZORPAYX_KEY_SECRET'], optional: [] },
      cashfree: { required: ['CASHFREE_CLIENT_ID', 'CASHFREE_CLIENT_SECRET'], optional: ['CASHFREE_ENV'] },
    },
    order: ['razorpayx', 'cashfree'],
    notes: 'Test/sandbox only. Cashfree CASHFREE_ENV=production is blocked unless ALLOW_LIVE_KEYS=true.',
  },
  {
    id: 'payments', label: 'Payment gateway (test orders)', providerEnv: 'PAYMENTS_PROVIDER',
    providers: {
      razorpay: { required: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'], optional: [] },
      paytm_pg: { required: ['PAYTM_MERCHANT_ID', 'PAYTM_MERCHANT_KEY'], optional: ['PAYTM_WEBSITE', 'PAYTM_INDUSTRY_TYPE', 'PAYTM_CALLBACK_URL'] },
    },
    order: ['razorpay', 'paytm_pg'],
    notes: 'Razorpay Orders test mode (rzp_test_*). Paytm PG staging host only (securegw-stage.paytm.in) with AES checksum. Live keys blocked unless ALLOW_LIVE_KEYS=true.',
  },
  {
    id: 'ai_bill_parsing', label: 'AI bill parsing', providerEnv: 'AI_PROVIDER',
    providers: {
      openai: { required: ['OPENAI_API_KEY'], optional: ['OPENAI_MODEL', 'OPENAI_BASE_URL'] },
      anthropic: { required: ['ANTHROPIC_API_KEY'], optional: ['ANTHROPIC_MODEL'] },
      gemini: { required: ['GEMINI_API_KEY'], optional: ['GEMINI_MODEL'] },
    },
    order: ['openai', 'anthropic', 'gemini'],
    notes: 'Structured JSON extraction, schema-validated; falls back to the local deterministic parser on absence/failure. Bill text is untrusted: extraction only, core gates dispose.',
  },
  {
    id: 'auth_db', label: 'Auth / DB (JWT + D1)', providerEnv: null,
    providers: { jwt_hs256: { required: ['JWT_SECRET'], optional: ['JWT_ISSUER', 'JWT_TTL_SECONDS'] } },
    order: ['jwt_hs256'],
    notes: 'HS256 JWT via WebCrypto is real when JWT_SECRET is set; without it a clearly-labelled demo secret is used in simulated mode only. D1 binding name: DB (schema worker/db/schema.sql). KV binding SESSION_KV / the Household DO are the production homes for OTP + rate-limit state (in-memory here).',
  },
];

const has = (env, name) => typeof env?.[name] === 'string' && env[name].trim().length > 0;

// Pick provider: explicit *_PROVIDER if configured, else first fully-keyed
// in order, else first in order (simulated, reporting its missing vars).
export function resolveIntegration(env, def) {
  const configured = def.order.filter((p) => def.providers[p].required.every((v) => has(env, v)));
  const wanted = def.providerEnv ? String(env?.[def.providerEnv] ?? '').trim().toLowerCase() : '';
  let provider = null;
  if (wanted && def.providers[wanted]) provider = wanted;
  else if (configured.length) provider = configured[0];
  else provider = def.order[0];
  const missing = def.providers[provider].required.filter((v) => !has(env, v));
  const live = missing.length === 0;
  return {
    id: def.id, label: def.label,
    mode: live ? 'live-sandbox' : 'simulated',
    simulated: !live,
    provider: live || wanted ? provider : null,
    simulated_provider: live ? null : provider,
    configured_providers: configured,
    missing_env: missing,
    required_env: def.providers[provider].required,
    optional_env: def.providers[provider].optional,
    notes: def.notes,
  };
}

export function integrationsStatus(env = {}) {
  const list = INTEGRATIONS.map((d) => resolveIntegration(env, d));
  return {
    product: 'Paytm Lifafa — Mandate Wallet',
    generated_at: new Date().toISOString(),
    summary: {
      live_sandbox: list.filter((i) => i.mode === 'live-sandbox').map((i) => i.id),
      simulated: list.filter((i) => i.mode === 'simulated').map((i) => i.id),
    },
    integrations: list,
    guards: {
      allow_simulated_fallback: env.ALLOW_SIMULATED_FALLBACK !== 'false',
      allow_live_keys: env.ALLOW_LIVE_KEYS === 'true',
      simulated_otp_echo: env.SIMULATED_OTP_ECHO !== 'false',
    },
  };
}
export const byId = (env, id) => resolveIntegration(env, INTEGRATIONS.find((d) => d.id === id));
