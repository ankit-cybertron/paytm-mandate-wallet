-- Paytm Lifafa — Mandate Wallet: Cloudflare D1 schema (binding name: DB).
-- Apply (after approval): wrangler d1 create paytm-lifafa
--   wrangler d1 execute paytm-lifafa --file worker/db/schema.sql
-- wrangler.toml:
--   [[d1_databases]]  binding = "DB"  database_name = "paytm-lifafa"  database_id = "<id>"
--   [[kv_namespaces]] binding = "SESSION_KV"  id = "<id>"   -- JWT revocation / refresh, rate-limit counters
-- Household money state stays in the Household Durable Object (single-threaded
-- check+write); D1 holds identity/KYC/integration records below. OTP rows store
-- ONLY salted hashes, never codes. PAN/account numbers store masked + hash only.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT UNIQUE,
  email TEXT UNIQUE,
  display_name TEXT,
  kyc_state TEXT NOT NULL DEFAULT 'UNVERIFIED', -- UNVERIFIED|PENDING|VERIFIED|REJECTED
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_challenges (
  challenge_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,               -- sms|email
  destination_hash TEXT NOT NULL,      -- sha256(destination), for lookup without PII sprawl
  destination_masked TEXT NOT NULL,
  code_hash TEXT,                      -- sha256(salt:destination:code); NULL if provider-managed (Twilio Verify)
  salt TEXT NOT NULL,
  provider TEXT NOT NULL,              -- msg91|twilio|resend|simulated
  mode TEXT NOT NULL,                  -- live-sandbox|simulated
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_otp_dest ON otp_challenges(destination_hash, channel, created_at);

CREATE TABLE IF NOT EXISTS kyc_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                  -- pan|face|bank_pennydrop|digilocker
  provider TEXT NOT NULL,              -- sandbox|aws_rekognition|azure_face|razorpayx|cashfree|simulated
  mode TEXT NOT NULL,                  -- live-sandbox|simulated
  status TEXT NOT NULL,                -- verified|failed|manual_review
  subject_masked TEXT,                 -- masked PAN / account, never raw
  subject_hash TEXT,                   -- sha256(subject) for dedupe
  provider_reference TEXT,
  detail_json TEXT,                    -- safe mapped fields only, no raw provider PII dump
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kyc_user ON kyc_records(user_id, kind, created_at);

CREATE TABLE IF NOT EXISTS payment_orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  provider TEXT NOT NULL,              -- razorpay|paytm_pg|simulated
  mode TEXT NOT NULL,                  -- live-sandbox|simulated
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created',
  receipt TEXT,
  idempotency_key TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  jti TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,                -- route|Idempotency-Key
  body_hash TEXT NOT NULL,
  status INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_audit (
  id TEXT PRIMARY KEY,
  integration TEXT NOT NULL,           -- otp_sms|email|kyc_pan|face|bank_pennydrop|payments|ai_bill_parsing
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,                  -- live-sandbox|simulated
  outcome TEXT NOT NULL,               -- ok|provider_error|blocked|rate_limited
  created_at INTEGER NOT NULL
);
