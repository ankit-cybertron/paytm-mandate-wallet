# Worker — site + API (SIMULATED money only, no deploy without approval)

One Worker serves the pitch site (`../web/`, primary — the 2-page PDF is an
export/print view of the site design) and `/api/*` backed by the real core
gates/ledger (not mock). State: Durable Object per household on Cloudflare
(`HouseholdDO`, SQLite class in `wrangler.toml`); in-memory fallback locally.

## Run live locally (site + real API)

```bash
cd paytm-mandate-wallet-live
node worker/dev-server.mjs            # PORT env, default 8787
# site:  http://127.0.0.1:8787/       (/export etc. SPA-fallback to shell)
# API:   curl http://127.0.0.1:8787/api/health
```

Cloudflare (after approval): `wrangler dev` / `wrangler deploy` with
`worker/wrangler.toml` (ASSETS → `../web`, `run_worker_first = ["/api/*"]`,
SPA `not_found_handling`). Set `JUDGE_RESET_PASSCODE` as a secret before any
public deploy; unset it defaults to the demo code **`2839`**.

Static rules: extensionless GET routes serve the site shell; missing
asset-like files (`.js`, `.css`, `.pdf`, …) are honest 404s — never HTML
masquerading as a PDF. HTML is `no-cache`, other assets `max-age=3600`,
API is `no-store` JSON `{ ok, data?, error?: { code, message } }`.

## API (contract §6)

All mutating calls require `Idempotency-Key` (same key+body replays,
different body 409). Actor via `x-actor-id` header or `actor_id` body field
(default primary `primary-demo`; pass a beneficiary id to prove I9 refusals).
Household via `household_id` body/query, default `household-demo-1`.

| Route | Notes |
|---|---|
| `GET /api/health`, `GET /api/state`, `GET /api/ledger` | ledger includes events, receipts, `chain: verifyChains()` |
| `POST /api/kyc/simulate` | `{complete:false}` → `KYC_INCOMPLETE` |
| `POST /api/mandate` / `/api/mandate/revoke` | named billers + caps; revoke kills pending |
| `POST /api/beneficiary/invite\|consent\|revoke` | parent → `PARENT_EXCLUDED` |
| `POST /api/load` | `{amount_paise, source_bank_id:"own-bank", exact_need_paise?}` |
| `POST /api/bills/propose` | `{bill_text}` untrusted (deterministic `FALLBACK_SIMULATED` parser; `;`-separated multi-bill supported) or `{proposal:{…}}` structured; unclear/low-confidence → `MANUAL_REVIEW`; rate-limited 30/min (`PROPOSE_RATE_LIMIT_PER_MIN`) |
| `POST /api/bills/gate` | `{proposal_id}` → verdict + reasons + receipt |
| `POST /api/sign/prepare` | read-like helper: signing payload + canonical string |
| `POST /api/sign/batch` | GREEN only; `{proposal_ids[], signatures[]}` signature objects |
| `POST /api/sign/single` | separate AMBER (or GREEN) sign |
| `POST /api/exit` | returns balance; `PENDING_EXISTS` if pending |
| `POST /api/judge/reset` | `{passcode:"2839", seed_mode:"fresh"\|"ready"}` (default fresh = full demo script) |

Signature (simulated): `POST /api/sign/prepare` → payload
`{signer_id,biller_id,amount_paise,bill_id,expiry}`; send back
`{...payload, sig: sha256hex("MW1|signer_id|biller_id|amount_paise|bill_id|expiry")}`.
String signatures are refused — the binding is checked server-side.

Tests: `node --test` in this folder (full live journey, static serving,
rate limit, idempotency). Core tests: `node --test` in `../core`.

## Real-integration adapters — Paytm Lifafa (local only, not deployed)

`src/integrations/` adds provider adapters behind env-key detection.
**No keys = labelled simulated mode** (same response shape, `simulated:true`,
`mode:"simulated"`). **Adding keys switches that integration to
live-sandbox provider calls** — OTP/email really send, AI/KYC/face really
call out; money providers accept test/sandbox keys only (live Razorpay keys
/ Cashfree production are blocked unless `ALLOW_LIVE_KEYS=true`; Paytm PG is
hard-pinned to the staging host). Set `ALLOW_SIMULATED_FALLBACK=false` to get
503 instead of simulated responses. Full env list: `.env.example`
(secrets via `wrangler secret put`, never in `wrangler.toml`).

| Route | Adapter(s) | Required env (any one provider) |
|---|---|---|
| `GET /api/integrations/status` | registry | — (reports mode/provider/missing env **names only**) |
| `POST /api/otp/send` `{channel:"sms"\|"email", destination}` | MSG91 Flow / Twilio Verify / Resend | `MSG91_AUTH_KEY`+`MSG91_TEMPLATE_ID`, or `TWILIO_ACCOUNT_SID`+`TWILIO_AUTH_TOKEN`+`TWILIO_VERIFY_SERVICE_SID`, or `RESEND_API_KEY`+`RESEND_FROM_EMAIL` |
| `POST /api/otp/verify` `{challenge_id, code}` | as above; issues HS256 JWT session | `JWT_SECRET` for real tokens (else sim-labelled) |
| `POST /api/kyc/pan` `{pan, name}` | Sandbox.co.in (Quicko) | `SANDBOX_API_KEY`+`SANDBOX_API_SECRET` (DigiLocker = OAuth consent flow, documented not wired) |
| `POST /api/kyc/face` `{image_base64, reference_base64?}` | AWS Rekognition Detect/CompareFaces (SigV4) / Azure Face | `AWS_ACCESS_KEY_ID`+`AWS_SECRET_ACCESS_KEY` or `AZURE_FACE_ENDPOINT`+`AZURE_FACE_KEY` (Face Liveness needs session + client capture, documented not faked) |
| `POST /api/bank/pennydrop` `{account_number, ifsc, name}` † | RazorpayX validation / Cashfree sync | `RAZORPAYX_KEY_ID`+`RAZORPAYX_KEY_SECRET` or `CASHFREE_CLIENT_ID`+`CASHFREE_CLIENT_SECRET` |
| `POST /api/payments/order` `{amount_paise}` † | Razorpay Orders test / Paytm PG staging (AES checksum) | `RAZORPAY_KEY_ID`+`RAZORPAY_KEY_SECRET` or `PAYTM_MERCHANT_ID`+`PAYTM_MERCHANT_KEY` |
| `POST /api/ai/parse-bill` `{bill_text}` | OpenAI / Anthropic / Gemini structured extraction → local parser fallback | `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` |

† `Idempotency-Key` required (honoured on all integration POSTs; same
key+body replays, different body 409). All integration POSTs are
rate-limited per IP/actor+destination (OTP send 5/10min, verify 15/10min,
others 20–30/min). OTP codes are stored only as SHA-256(salt:destination:code)
with 5-min expiry, 5 attempts, single use, 30s resend cooldown — real logic
in simulated mode too; simulated sends return `demo_otp` (disable with
`SIMULATED_OTP_ECHO=false`). Provider selection via `OTP_SMS_PROVIDER`,
`FACE_PROVIDER`, `BANK_PROVIDER`, `PAYMENTS_PROVIDER`, `AI_PROVIDER`.
Auth/DB: JWT HS256 via WebCrypto (`src/integrations/auth.js`); D1 schema in
`db/schema.sql` (binding `DB`; KV `SESSION_KV` for revocation/rate limits;
OTP/idempotency/bucket state is in-memory until D1/KV/DO wiring).
Tests: `node --test test/integrations.test.js` (mocked fetch, no real calls).
Before first live use, re-check Sandbox/Azure request shapes against current
provider docs (flagged in `kyc.js`/`face.js`).
