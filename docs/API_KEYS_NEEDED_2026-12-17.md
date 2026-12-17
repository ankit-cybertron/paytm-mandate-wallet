# API Keys Needed — Paytm Lifafa / Mandate Wallet (simulated demo, 19 Dec 2026)

**Date:** 17 Dec 2026 (IST) · **Researcher:** Engineering team member 3 (provider research)
**Rule:** Ankit provides every key via the **secure vault only — never in chat, never in git, never in a screenshot**.
This doc names the exact env vars to create in the vault / Cloudflare Worker secrets. It contains **no key values**.

> **Demo reality check (read first):** For the 19 Dec simulated demo you do **not** need most of these.
> The minimum credible live set is Tier 1: **Gemini (free) + Resend (free) + Razorpay test keys + Paytm staging
> MID/key + Cloudflare (already have)**, optionally Sandbox.co.in test keys and Twilio trial for a real OTP to
> Ankit's own verified number. Everything in Tier 3 is legally/business gated and **cannot** be switched on for a
> hackathon — in the demo it must stay clearly labelled **SIMULATED**, with the provider name shown as the
> production path, not as a live integration. Claiming live PAN/KYC/penny-drop/DigiLocker without that gating
> would be a false claim to judges.

---

## 0. Priority tiers at a glance

### Tier 1 — Instant / free, get today (17 Dec)
| # | Provider | What it unlocks in demo | Cost today | Card? |
|---|---|---|---|---|
| 1 | Google Gemini (AI Studio) | Bill-reader / agent LLM | ₹0 free tier | No |
| 2 | Resend | Real email OTP / receipts to own inbox | ₹0 (3,000/mo, 100/day) | No |
| 3 | Cloudflare Workers/D1/KV | Hosting, DB, secrets (already deployed) | ₹0 free plan | No |
| 4 | Razorpay Orders **test mode** | Real test checkout/order/signature flow | ₹0 test | No |
| 5 | Paytm PG **staging** | Real staging txn (test wallet/card) | ₹0 staging | No |
| 6 | Supabase (alternative DB/auth) | Postgres + auth if D1 insufficient | ₹0 free | No |
| 7 | Sandbox.co.in **test** env | Mock PAN/bank KYC responses (`key_test`) | ₹0, 14-day trial | Trial terms at signup |
| 8 | Twilio Verify **trial** | Real SMS OTP **only to verified own number** | Trial credit | No for trial |
| 9 | Cashfree Secure ID **sandbox** | Mock penny-drop/PAN — ⚠ static-IP blocker, see §9 | ₹0 sandbox (₹100 credits reported) | No |
| 10 | OpenAI / Anthropic | Alternate LLM | ~$5 prepaid each, no reliable free tier | **Yes** |

### Tier 2 — Signup + approval / card / wait (start now, may not land by 19 Dec)
| Provider | Gate | Typical wait |
|---|---|---|
| MSG91 (real SMS OTP to any Indian number) | Business KYC + **TRAI DLT** entity/header/template approval | 24–72h to 3–7 business days |
| AWS Rekognition Face Liveness + CompareFaces | AWS account + card + IAM; ⚠ Ankit's existing AWS free plan ended — see §6 | Same day if account healthy |
| Azure AI Face (verify/liveness) | **Limited Access** form, Microsoft-managed customers only | Unpublished; assume weeks / rejection for a student hackathon |
| Razorpay / Paytm / Cashfree **live** mode | Business KYC, bank account, website/app review | Days |
| Resend custom domain | DNS SPF/DKIM propagation | Minutes–hours |

### Tier 3 — Business / compliance gated (production only, NOT for demo)
Real PAN verification, Aadhaar/DigiLocker requester access, real penny-drop / fund-account validation,
live payouts, live SMS at scale. All require a registered Indian business, executed agreements, user consent
flows, and (for payments) RBI-regulated partner/licence coverage. Details per provider below.

---

## 1. Canonical env-var list (create exactly these names)

Server-side only unless marked `PUBLIC`. In Cloudflare: `npx wrangler secret put <NAME>` (or dashboard →
Worker → Settings → Variables and Secrets). Locally: `.dev.vars` (gitignored). **Never** prefix a secret with
`PUBLIC_`/`VITE_`/`NEXT_PUBLIC_`.

```bash
# --- LLM (pick ONE primary for demo: Gemini) ---
GEMINI_API_KEY=            # secret, AI Studio key
GEMINI_MODEL=              # non-secret, e.g. the Flash model shown in AI Studio
OPENAI_API_KEY=            # secret, optional alternate
ANTHROPIC_API_KEY=         # secret, optional alternate
AI_PROVIDER=               # non-secret: gemini | openai | anthropic | mock
# NOTE: existing template uses AI_API_KEY (docs/wrangler.toml.template).
# Migrate to the provider-specific names above; keep AI_API_KEY only as a fallback alias.

# --- Email ---
RESEND_API_KEY=            # secret, sending-access key (re_...)
RESEND_FROM_EMAIL=         # non-secret; onboarding@resend.dev for test, own domain later

# --- SMS OTP ---
MSG91_AUTH_KEY=            # secret
MSG91_TEMPLATE_ID=         # non-secret-ish, DLT-approved template id
MSG91_SENDER_ID=           # non-secret, DLT header
TWILIO_ACCOUNT_SID=        # secret-ish identifier
TWILIO_AUTH_TOKEN=         # secret
TWILIO_VERIFY_SERVICE_SID= # VA... service id

# --- KYC / identity ---
SANDBOX_API_KEY=           # secret, key_test_... for demo (NEVER key_live_ in demo)
SANDBOX_API_SECRET=        # secret
SANDBOX_ENV=test           # non-secret: test | production
DIGILOCKER_CLIENT_ID=      # Tier 3 only — do not create for demo
DIGILOCKER_CLIENT_SECRET=  # Tier 3 only
DIGILOCKER_REDIRECT_URI=   # Tier 3 only

# --- Face ---
AWS_ACCESS_KEY_ID=         # secret (IAM user scoped to Rekognition only)
AWS_SECRET_ACCESS_KEY=     # secret
AWS_REGION=ap-south-1      # Mumbai — Face Liveness is offered there
AZURE_FACE_ENDPOINT=       # Tier 2/3, only if Limited Access approved
AZURE_FACE_KEY=            # secret, only if approved

# --- Payments ---
RAZORPAY_KEY_ID=           # rzp_test_... for demo (this one is safe to expose to checkout JS)
RAZORPAY_KEY_SECRET=       # secret, test secret
RAZORPAY_WEBHOOK_SECRET=   # secret
PAYTM_MID=                 # staging MID for demo
PAYTM_MERCHANT_KEY=        # secret, staging key (signs requests — server only)
PAYTM_WEBSITE=WEBSTAGING   # WEBSTAGING = test, DEFAULT = production
PAYTM_HOST=https://securegw-stage.paytm.in   # staging host; prod host differs
CASHFREE_CLIENT_ID=        # sandbox Secure ID id (starts CF...)
CASHFREE_CLIENT_SECRET=    # secret, sandbox
CASHFREE_ENV=sandbox       # sandbox | production

# --- Platform ---
CLOUDFLARE_ACCOUNT_ID=     # non-secret identifier
CLOUDFLARE_API_TOKEN=      # secret, scoped token (Workers/D1/KV edit only) — CI only, not in Worker
SUPABASE_URL=              # public-ish project URL
SUPABASE_PUBLISHABLE_KEY=  # sb_publishable_... browser-safe under RLS (legacy: anon key)
SUPABASE_SECRET_KEY=       # sb_secret_... server only, bypasses RLS (legacy: service_role)
DATABASE_URL=              # secret, only if direct Postgres access is used

# --- App ---
APP_ENV=demo               # demo | production — gates every SIMULATED label
SESSION_SECRET=            # secret, generate locally (32+ random bytes), not from any provider
```

---

## 2. MSG91 OTP (India SMS)

- **Env:** `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`
- **Get keys:** Sign up at msg91.com with business email → dashboard → profile/API keys → copy **Auth Key**.
  The key itself is instant; **sending is not**.
- **Gate (Tier 2/3):** Before a single SMS lands in India you need TRAI **DLT** registration: Principal Entity
  (PE) ID on an operator portal (Jio TrueConnect / Airtel / Vi Vilpower / BSNL), header (sender ID) approval,
  template approval with exact text match, and MSG91 bound as telemarketer in the PE→TM chain (operators reject
  undefined/mismatched chains since 1 Dec 2024). Business KYC (GST/PAN/incorporation or Udyam) is expected.
  Reported DLT onboarding ~₹5,900 one-time on the operator portal; approval 24–72h, realistically 3–7 business days.
- **Free tier:** No meaningful free sending without DLT. Some guides report ~₹250 signup credits — unverifiable
  on MSG91's own pricing page; do not plan on it.
- **Pricing after:** India SMS ₹0.25/SMS (5,000 pack, ₹1,250) falling to ₹0.16 at ~9.6 lakh, **+18% GST**;
  OTP packs similar (₹0.25 → ₹0.18). Checked against msg91.com/in/pricing/sms in Nov–Dec 2026 reporting.
- **India availability:** Yes — this is the domestic route; INR billing.
- **Compliance:** TRAI TCCCPR: transactional vs promotional categorisation, header suffixes (-P/-S/-T/-G),
  DND rules for promotional, consent + DPDP retention. **No legal workaround without DLT.**
- **Demo verdict:** ❌ Do not promise live MSG91 OTP on 19 Dec unless DLT already exists. Use Twilio trial
  (own number) or email OTP (Resend) live, MSG91 as the named production path.
- Sources: https://devmixa.com/software/msg91/ · https://productgrowth.in/tools/engagement/msg91/ ·
  https://signops.dev/otp-service-provider-india/

## 3. Twilio Verify

- **Env:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` (create a Verify Service in
  console → Verify → Services; `VA...` SID)
- **Get keys:** Sign up at twilio.com, verify email + phone. **Free trial, no credit card.** Trial can only
  message **verified numbers** (Ankit's own) and messages carry trial framing.
- **Free tier:** Trial credit only (amount shown in console at signup); no ongoing free tier.
- **Pricing after:** **$0.05 per successful verification + channel fee.** SMS to India **$0.0832/segment**
  (international route) → ~$0.133 (~₹12) per successful India SMS OTP, + carrier fees, + GST on USD billing.
  That is ~40–50× MSG91's domestic rate. Voice/email/push/TOTP also $0.05/verification.
- **India availability:** Yes, but international routing; domestic sender-ID rates are sales-quoted and still
  sit under TRAI/DLT rules for India-originated commercial traffic.
- **Compliance:** Trial = own verified number only. Production India SMS at scale still needs DLT-registered
  entity/header/templates via the domestic route; do not use international routing to evade TRAI rules.
- **Demo verdict:** ✅ Best *real* SMS OTP for the demo — to Ankit's verified phone, on stage, honestly labelled
  "trial". Never demo OTP to a judge's number on trial (it will fail — unverified recipient).
- Sources: https://signops.dev/twilio-verify-alternative/ · https://productgrowth.in/tools/engagement/twilio/

## 4. Resend (email)

- **Env:** `RESEND_API_KEY` (create with **Sending access**, not Full access), `RESEND_FROM_EMAIL`
- **Get keys:** Sign up at resend.com (Google/GitHub/email, no card) → API Keys → Create → copy once (`re_...`,
  shown a single time, no auto-expiry — rotation is on us).
- **Free tier:** **3,000 emails/month, 100/day**, up to 3 domains, 30-day retention, 1 webhook. Test sending
  from `onboarding@resend.dev` works immediately (to own/verified addresses); sending from own domain needs
  DNS SPF + DKIM records verified.
- **Pricing after:** Pro $20/mo for 50,000, overage $0.90/1,000. USD billing.
- **India availability:** Yes, global SaaS; no India-specific gate. Email OTP needs **no DLT**.
- **Compliance:** Transactional only on this setup; consent/opt-out for anything marketing; DPDP for stored emails.
- **Demo verdict:** ✅ Tier 1. Real email OTP + receipts today. Watch the 100/day cap during rehearsals.
- Sources: https://codexfuse.dev/az/blog/how-to-use-resend · https://agentgid.com/apis/resend/

## 5. Sandbox.co.in — PAN / KYC APIs

- **Env:** `SANDBOX_API_KEY` (`key_test_...`), `SANDBOX_API_SECRET`, `SANDBOX_ENV=test`.
  Auth flow: exchange key+secret for a 24-hour access token, then call APIs with it.
- **Get keys:** Self-serve signup at sandbox.co.in / developer.sandbox.co.in → console → test credentials.
  **Test env:** `https://test-api.sandbox.co.in`, `key_test` prefix, **free, mock data**.
  **Production:** `https://api.sandbox.co.in`, `key_live` prefix, billed.
- **Free tier:** **14-day free trial** with full platform access per their docs. After that a paid subscription
  is required for API access (monthly/annual; quota of successful 2xx calls) **plus** per-call wallet charges
  on specific APIs — explicitly including **PAN Verification** and **Bank Verification**. Public per-call prices
  are **not published** (quote/calculator only); third-party benchmarks citing ₹899/mo etc. are for other
  product lines — do not quote them.
- **India availability:** Yes — Indian KYC/tax stack (PAN, Aadhaar, bank, GST, MCA, DigiLocker via aggregator),
  ERI-licensed for income-tax APIs.
- **Compliance (Tier 3 for live):** Real PAN verification = processing a person's tax identifier. Legally and
  contractually this needs: a real business customer agreement, explicit user consent for the stated purpose,
  DPDP-compliant notice/retention/deletion, and purpose limitation (KYC for a regulated service). Running real
  PANs of judges/teammates through a trial account to "show it works" is exactly what not to do. **Demo uses
  `key_test` mock PANs only, labelled simulated.**
- **Demo verdict:** ✅ Tier 1 for test keys (mock PAN/bank responses make the KYC step feel real without touching
  real data). ❌ No live keys for demo.
- Sources: https://developer.sandbox.co.in/guides/developer-resources/environments ·
  https://developer.sandbox.co.in/guides/billing-and-invoicing/subscription ·
  https://developer.sandbox.co.in/guides/billing-and-invoicing/wallet

## 6. DigiLocker (direct requester access)

- **Env (Tier 3 only):** `DIGILOCKER_CLIENT_ID`, `DIGILOCKER_CLIENT_SECRET`, `DIGILOCKER_REDIRECT_URI`
- **Get keys:** There is **no instant/sandbox path**. Register as a partner/requester via API Setu /
  MeriPehchaan partner portal (partners.apisetu.gov.in), submit organisation details (org PAN, GST, certificate
  of incorporation, authority letter, domain email), committee evaluation + approval, agreement, then API keys,
  integration, testing/audit, go-live. Eligible: private organisations registered in India (foreign firms also
  need Indian mobile + India server). Onboarding docs state **temporary testing access is not entertained** and
  there is **no separate sandbox environment**; no published fee schedule or lead time.
- **Free tier:** None published. **India availability:** India-only by design (NeGD, MeitY).
- **Compliance:** OAuth 2.0/OIDC consent redirect; user authorises document sharing; only last-4 Aadhaar digits
  verifiable; PML Rules / Rule 9A context for KYC use. This is a regulated identity integration, not a hackathon API.
- **Demo verdict:** ❌ Tier 3. In demo: simulated DigiLocker consent screen, clearly labelled; production path =
  either direct requester onboarding (post-incorporation) or via an aggregator (Sandbox.co.in / Cashfree Secure
  ID DigiLocker APIs — themselves business-gated for live). Note Cashfree's sandbox DigiLocker flow reportedly
  requires **real Aadhaar numbers** — do not use anyone's real Aadhaar in a demo.
- Sources: https://staging.didit.me/blog/digilocker-api/ ·
  https://help.meritto.com/portal/en/kb/articles/how-to-register-on-digilocker-partner-portal-and-generate-api-keys ·
  https://dlpartners.meripehchaan.gov.in/

## 7. AWS Rekognition — Face Liveness + CompareFaces

- **Env:** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION=ap-south-1`.
  Create an **IAM user/role scoped to Rekognition only** — never root keys. Face Liveness browser flow also
  needs Cognito identity-pool temporary credentials for the Amplify component; budget setup time.
- **Get keys:** AWS account (card required) → IAM → create user → access key. No approval gate for Rekognition
  itself. Face Liveness is available in **ap-south-1 (Mumbai)** among a small region list — good for India data residency.
- **⚠ Ankit-specific blocker:** Per memory (16 Dec 2026), AWS emailed that Ankit's **free plan ended 60 days
  earlier; upgrade to paid by 15 Jan 2027 or account content is permanently deleted and that email cannot be
  reused** for a new AWS account. Whether Sutra/anything valuable is in that account is unconfirmed. **Decide
  before creating keys:** check/export, upgrade deliberately, or use a fresh account with a different email —
  do not discover a dead account on 19 Dec.
- **Free tier:** New accounts (post 15 Jul 2025): up to **$200 Free Tier credits** (6-month free plan / 12-month
  credit window). Classic allowance: 1,000 images/month per API group for 12 months. **No free allowance listed
  for Face Liveness** — it bills per check (credits can cover it).
- **Pricing after (us-east-1 list; Mumbai slightly higher):** CompareFaces $0.001/image (Group 1, first 1M/mo;
  Mumbai $0.00125). Face Liveness **$0.015/check** first 500k/mo (Mumbai **$0.018**), then $0.0125 / $0.01 tiers.
  Demo-scale cost: pennies — the risk is account/billing setup, not usage.
- **Compliance:** Face data = biometric personal data under DPDP. Needs explicit consent, stated purpose,
  retention/deletion policy, no storing face vectors beyond need. Demo only with Ankit's own face + consent,
  delete audit images after.
- **Demo verdict:** ⚠ Tier 2 — technically same-day, but only if the AWS account question above is resolved and
  someone owns the Amplify/Cognito integration time. Otherwise simulate liveness and name Rekognition as prod path.
- Sources: https://aws.amazon.com/rekognition/pricing/ · https://aws.amazon.com:443/rekognition/face-liveness/

## 8. Azure AI Face

- **Env (only if approved):** `AZURE_FACE_ENDPOINT`, `AZURE_FACE_KEY`
- **Get keys:** Azure subscription → create Face resource gives endpoint+key instantly — **but** face
  **identification and verification are Limited Access**: registration form, Microsoft's sole discretion,
  **only Microsoft-managed customers** (working with a Microsoft account team), approved use cases only,
  **not on Free (F0) tier**. Liveness SDKs are separately gated. Face *detection* needs no registration.
- **Free tier:** F0: 30,000 transactions/month, 20/min — detection only, useless for our verify/liveness need.
- **Pricing after:** Standard $1.00/1,000 transactions (first 1M/mo), tiering to $0.40; **Liveness $15/1,000**,
  Liveness+Verification $15.50/1,000 (East US list, Nov–Dec 2026).
- **India availability:** Azure India regions exist; the gate is approval, not geography.
- **Demo verdict:** ❌ Tier 2/3. A student hackathon team without a Microsoft account manager should assume
  **not approved by 19 Dec**. Do not put Azure Face in the demo critical path; AWS Rekognition or simulation only.
- Sources: https://www.stork.ai/en/azure-ai-face ·
  http://dev.to/sightradar/azure-face-api-pricing-explained-transactions-free-tier-liveness-and-the-access-form-2o4d

## 9. Razorpay — Orders test mode + RazorpayX penny-drop

- **Env:** `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **Orders test mode (Tier 1 ✅):** Sign up at razorpay.com → Dashboard → Test Mode toggle → Account & Settings
  → API Keys → Generate Test Key. Same endpoints as live (`https://api.razorpay.com`), no real money, test
  cards/UPI (`success@razorpay`), signature verification identical to production. This is the strongest
  "real integration" proof available for the demo. (Ankit already verified a Razorpay test-mode payment-link
  flow on 16 Dec 2026 from a private notebook — reuse that account/keys via vault, test keys only, **never live keys**.)
- **Penny-drop / Fund Account Validation (Tier 3 ❌):** Razorpay docs are explicit: **Account Validation is not
  available in test mode** — live only, RazorpayX Lite/current-account merchants, IP allowlisting, Contact +
  Fund Account creation. Reverse Penny Drop likewise: "not supported in test mode". RazorpayX Lite is
  **not available for new merchants** (new setup = Current Account route). So there is **no sandbox penny-drop
  to demo** — simulate it, name RazorpayX FAV as production path.
- **Live pricing:** PG standard **2% + GST** per successful domestic transaction, ₹0 setup/AMC; new-merchant
  offer (activated on/after 1 Jul 2026): 0% platform fee up to 90 days / ₹5 lakh, GST still applies, possible
  ₹199+tax KYC fee. FAV pricing: per-validation, account-specific — not published here; get from rate card at activation.
- **Live gate:** Business KYC (PAN, GST/Udyam or Aadhaar for unregistered individual), bank account verification
  (₹1 drop), website/app review — days, not minutes.
- **Compliance:** Live collections/payouts = RBI PA/PG-regulated activity via Razorpay as the licensed entity;
  our product must not hold customer funds outside that structure (consistent with the pitch: funded pilot only
  after final PPSL PPI authorisation — same discipline applies to any RazorpayX design).
- Sources: https://razorpay.com/docs/api/x/account-validation ·
  https://razorpay.com/docs/api/x/account-validation/reverse-penny-drop ·
  https://razorpay.com/docs/x/fund-accounts/faqs ·
  https://razorpay.com/docs/payments/payment-gateway/s2s-integration/test-your-integration/test-environment-and-simulation ·
  https://razorpay.com/blog/razorpay-payment-gateway-pricing-explained/

## 10. Cashfree — penny-drop / Secure ID

- **Env:** `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV=sandbox`
  (Secure ID credentials, `CF...` — **not** Payment Gateway keys. Sandbox base: `https://sandbox.cashfree.com/verification`;
  prod: `https://api.cashfree.com/verification`. Headers `x-client-id`, `x-client-secret`, `x-api-version`.)
- **Get keys:** Merchant signup → Dashboard → Secure ID → Switch to Test → Developers → create API key.
  Sandbox has test data for UPI penny-drop / bank verification / PAN.
- **⚠ Architecture blocker:** **IP whitelisting is mandatory for Secure ID in sandbox AND production**
  (individual public IPv4 only, no CIDR/IPv6, up to 25 IPs; public-key signature does **not** replace it per
  Dec 2026 docs). **Cloudflare Workers have no static egress IPv4** — calls from the Worker will be rejected
  (`ip_validation_failed`). Options: (a) call Cashfree sandbox only from Ankit's laptop (whitelist home IP —
  demo-day venue IP will differ, fragile), (b) static-IP proxy/NAT (extra vendor + cost), (c) skip Cashfree in
  demo and simulate. **Recommendation: (c)** unless a teammate already has a static-IP host.
- **Free tier:** Free sandbox; new accounts reportedly get ₹100 verification credits. **Pricing after:**
  Secure ID has **no published rate card** — custom by API + volume, contact sales. (PG pricing ~1.95% + GST is
  a different product; do not quote it for verification.)
- **Live gate:** Business KYC + agreement + IP whitelist + consent flows, same Tier 3 logic as RazorpayX FAV.
  Real penny-drop moves ₹1 into a real bank account and returns the registered name — that is regulated
  account-validation activity, not a demo trick.
- **Demo verdict:** ⚠ Tier 1 keys, Tier 2 practicality. Get sandbox keys only if someone owns the static-IP
  workaround; otherwise simulate penny-drop and cite Cashfree/RazorpayX as production options.
- Sources: https://www.cashfree.com/docs/api-reference/vrs/getting-started ·
  https://www.cashfree.com/docs/secure-id/get-started/integration/ip-whitelisting-verification ·
  https://www.cashfree.com/docs/help/secure-id/general-faqs ·
  https://www.cashfree.com/docs/api-reference/vrs/v2/upi-penny-drop/create-upi-penny-drop-request

## 11. Paytm Payment Gateway — staging

- **Env:** `PAYTM_MID` (staging), `PAYTM_MERCHANT_KEY` (staging, secret), `PAYTM_WEBSITE=WEBSTAGING`,
  `PAYTM_HOST=https://securegw-stage.paytm.in`
- **Get keys:** Create Paytm for Business merchant account → Dashboard → Developer Settings → API Keys →
  **Test API Details** → Test MID + Test Merchant Key (generate if absent; may take a few minutes). Test keys
  work only on staging host, no real money, test wallet/card/bank instruments from Paytm docs.
  **Production** MID/key appear under Production API Details only after account activation/KYC verification.
- **Free tier:** Staging is free. **Live pricing:** method-dependent PG MDR/platform fees per merchant agreement
  (not a single public rate to quote in the pitch without the rate card).
- **India availability:** India-first; INR.
- **Compliance:** Live = merchant KYC, business/bank verification, website checks; funds settle via Paytm's
  regulated entities. Merchant Key signs every request — server-side only, never in frontend/repo.
  Common failure: live keys with `WEBSTAGING` (or vice versa) → checksum/merchant errors; switch MID+key+website+host together.
- **Demo verdict:** ✅ Tier 1 and **on-theme** — a Paytm hackathon demo running a real Paytm staging transaction
  is worth more than any other payment proof. Do this one first among payment providers.
- Sources: https://www.paytmpayments.com/docs/ai-router-onboarding/ ·
  https://www.paytmpayments.com/docs/wordpress?ref=ecommPlugins · https://docs.phptravels.com/payments/paytm

## 12. LLM APIs — OpenAI / Anthropic / Gemini

| | Gemini (AI Studio) ✅ demo primary | OpenAI | Anthropic |
|---|---|---|---|
| Env | `GEMINI_API_KEY` | `OPENAI_API_KEY` | `ANTHROPIC_API_KEY` |
| Get key | aistudio.google.com → Create API key (Google account) | platform.openai.com → API keys | console.anthropic.com → API keys |
| Free | **Real free tier** on Flash/Flash-Lite-class models, rate-limited (RPM/TPM/RPD per project, shown in AI Studio); no billing account needed | No free token allowance on price list (moderation model excepted); complimentary daily tokens only via data-sharing opt-in + positive balance — **unsuitable for personal/bill data** | Conflicting Dec 2026 reporting: "free credits to test" (amount unpublished) vs "no free tier/trial, $5 minimum purchase" (13 Dec check). **Budget $5 prepaid; verify at signup** |
| Card | No for free tier | Yes to fund | Yes to fund (assume) |
| Paid pricing | Flash-class ~$0.75/$3.75 per 1M in/out (rising 1 Jan 2027 per reports); flagship models paid-only | Per-token by model; small models cheap, flagship expensive | Haiku-class from ~$0.10/$0.50 per 1M; Sonnet/Opus tiers higher |
| India | Available; free-tier content **may be used to improve Google products** | Available in India; USD billing | Available in India; USD billing |
| Compliance | **Never send real PAN/Aadhaar/bank/bill PII to a free tier** — synthetic bills only in demo | Same; data-sharing tokens explicitly share traffic | Same |

- **Demo verdict:** Gemini free tier today, synthetic bill data only, hard spend cap if a paid key is ever added.
  Add OpenAI/Anthropic only as a $5-capped alternate if the bill-reader eval shows a real gap — not by default.
- Sources: https://kanbanwp.com/article/openai-claude-gemini-api-pricing/?ref=kaolakk.com ·
  https://aiforgeguide.com/free-ai-api-credits/ · https://aistackcomp.com/en/promos/

## 13. Cloudflare — Workers / D1 / KV / secrets

- **Env/bindings:** D1 and KV are **bindings** in `wrangler.toml` (declared resources appear on `env`), not API
  keys in code. Secrets via `wrangler secret put <NAME>` / dashboard. `CLOUDFLARE_API_TOKEN` (scoped) +
  `CLOUDFLARE_ACCOUNT_ID` only for CI/deploys from outside Wrangler login.
- **Get access:** Already have the account (portfolio + demo deploy on it). No new signup.
- **Free tier (Workers Free):** 100,000 requests/day, 10ms CPU/invocation, 50 subrequests; **D1:** 5M rows
  read/day, 100k rows written/day, 5GB total (500MB/DB); **KV:** 100k reads/day, 1k writes/day, 1GB.
  Daily reset 00:00 UTC (05:30 IST). **Paid:** Workers Paid $5/mo/account → 10M requests/mo included, etc.
- **Demo risks:** 10ms CPU (password hashing / heavy JSON / crypto can exceed it), 50 subrequests (count
  D1/KV/provider calls per request), KV eventual consistency + 1 write/sec/key (not for counters/OTP state —
  use D1), **no static egress IP** (Cashfree blocker, §10).
- **Compliance:** Choose D1 region deliberately if offered; secrets never in KV, never in `wrangler.toml` vars,
  never committed. Rotate any key ever pasted anywhere.
- **Demo verdict:** ✅ Already Tier 1. Consider $5 Workers Paid only if rehearsals hit CPU/request limits.
- Sources: https://cloudsteading.com/pricing/cloudflare-workers · https://palla.co.in/blog/cloudflare-more-than-captcha

## 14. Supabase (alternative auth/DB)

- **Env:** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`, browser-safe under RLS),
  `SUPABASE_SECRET_KEY` (`sb_secret_...`, server-only, bypasses RLS). Legacy `anon`/`service_role` JWT keys are
  being deprecated by end of 2026 — use the new names.
- **Get keys:** supabase.com signup → New project (pick Mumbai/closest region if offered) → Settings → API keys. Instant, no card.
- **Free tier:** 500MB DB, 50,000 MAU, 5GB egress, 1GB storage, 2 active projects, **paused after 1 week
  inactivity** (wake it before demo day), no automatic backups. Pro from $25/mo (100k MAU incl., then $0.00325/MAU).
- **Auth limits that bite:** Built-in email = **2 emails/hour, team addresses only** → must plug custom SMTP
  (e.g. Resend) for real email OTP. Phone OTP: bring your own SMS provider (Twilio etc.), 30 SMS/hour/project
  default. OTP/magic-link 1 per 60s per user.
- **Demo verdict:** ⚠ Only if D1 genuinely blocks something (Postgres/RLS/realtime need). Running two databases
  for a 19 Dec demo adds failure modes; default is **stay on Cloudflare D1**.
- Sources: https://wowsql.com/blog/supabase-auth-limits · https://sanjeevsingh.dev/blog/supabase-vs-firebase-mvp/

---

## 15. Compliance summary (say this correctly to judges)

1. **SMS India = TRAI DLT.** No entity/header/template approval → no live SMS, from any provider, full stop.
   Email OTP and Twilio-trial-to-own-number are the honest live OTP proofs for the demo.
2. **Real PAN/KYC/penny-drop = business + consent + purpose.** Production requires an incorporated/registered
   business, provider agreement, explicit user consent, DPDP notice/retention/deletion, and audit trails.
   Demo = provider **test/sandbox mock data only**, labelled simulated.
3. **DigiLocker direct = government onboarding.** Committee approval, agreement, audit; no sandbox. Aggregator
   route still business-gated for live.
4. **Money movement = regulated.** Live PG/payouts/wallet loading only through licensed partners (Paytm PPSL /
   Razorpay / Cashfree as applicable) after KYC activation. Staging/test mode moves no money — say so.
5. **Biometrics = sensitive personal data (DPDP).** Consent, purpose, deletion; demo with own face only.
6. **LLM free tiers train on / review content.** Synthetic data only; never real bills, PAN, Aadhaar, bank details.
7. **Secrets hygiene:** vault → Worker secrets only; test/staging keys in demo, never live keys; rotate on any exposure.

---

## 16. Exact checklist for Ankit (in order)

### Today, 17 Dec — Tier 1 (target < 60 minutes total)
- [ ] **Gemini:** aistudio.google.com → Create API key → vault as `GEMINI_API_KEY`; note the exact Flash model
      name shown → `GEMINI_MODEL`. Confirm free-tier rate limits on the AI Studio limits page.
- [ ] **Resend:** resend.com signup → API Keys → Create (**Sending access**, name `lifafa-demo`) → vault as
      `RESEND_API_KEY`. Set `RESEND_FROM_EMAIL=onboarding@resend.dev` for now.
- [ ] **Paytm staging:** Paytm for Business dashboard → Developer Settings → API Keys → Test API Details →
      vault `PAYTM_MID` + `PAYTM_MERCHANT_KEY`; set `PAYTM_WEBSITE=WEBSTAGING`,
      `PAYTM_HOST=https://securegw-stage.paytm.in`.
- [ ] **Razorpay test:** reuse the account verified 16 Dec → Test Mode → API Keys → vault `RAZORPAY_KEY_ID`
      (`rzp_test_...`) + `RAZORPAY_KEY_SECRET`; add test webhook → `RAZORPAY_WEBHOOK_SECRET`. **Test keys only.**
- [ ] **Twilio trial:** twilio.com signup → verify own mobile → create Verify Service → vault
      `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`. Send one OTP to own number; confirm arrival.
- [ ] **Sandbox.co.in test:** signup → console test credentials → vault `SANDBOX_API_KEY` (`key_test_...`) +
      `SANDBOX_API_SECRET`, `SANDBOX_ENV=test`. Note the 14-day trial end date.
- [ ] **Cloudflare:** confirm D1/KV bindings + Worker secrets list matches §1 names; generate `SESSION_SECRET`
      locally and vault it. Decide on Workers Paid $5 only if rehearsal hits limits.
- [ ] **Generate + vault** any missing app secrets. Confirm **nothing** was pasted in chat/git/screenshots.

### Optional, only if time/need (17–18 Dec)
- [ ] **OpenAI and/or Anthropic:** only with a **$5 prepaid cap** each, only if bill-reader eval needs it.
- [ ] **Resend custom domain:** add SPF/DKIM DNS, verify, switch `RESEND_FROM_EMAIL`.
- [ ] **Cashfree sandbox:** only if a static-IP host exists; whitelist that IPv4 in Secure ID test env.
- [ ] **AWS:** first resolve the expiring-free-plan decision (check/export/upgrade by 15 Jan 2027); only then
      IAM Rekognition-only keys in `ap-south-1`. Do not start Face Liveness integration without an owner + rehearsal slot.
- [ ] **Supabase:** only if D1 blocks; if created, wake the project on demo morning (free-tier pause).

### Do NOT do before 19 Dec
- [ ] ❌ No live keys anywhere (Razorpay/Paytm/Cashfree/Sandbox `key_live`).
- [ ] ❌ No real PAN/Aadhaar/bank account of any person through any provider, including "just to test".
- [ ] ❌ No MSG91/DigiLocker/Azure Face promises in the pitch beyond "production path, approval-gated".
- [ ] ❌ No keys in chat, repo, slides, or screenshots — **secure vault only**, then Worker secrets.

### Production path (post-hackathon, for the pitch appendix)
Incorporate/register business → Paytm/Razorpay merchant KYC activation → DLT entity/header/templates (MSG91) →
KYC aggregator agreement (Sandbox/Cashfree live, consent + DPDP flows) → DigiLocker requester or aggregator
onboarding → Rekognition liveness with biometric consent/retention policy → funded pilot only after PPSL PPI
authorisation (per locked pitch decisions).

---

## 17. Source note

Facts checked 17 Dec 2026 against provider docs/pricing pages where accessible (Razorpay, Cashfree,
Sandbox.co.in, AWS, Paytm docs) and dated Nov–Dec 2026 reporting of provider pricing pages where direct pages
were not readable (MSG91, Twilio, Resend, Azure, LLM APIs, Cloudflare, Supabase). Prices/limits change —
re-verify on the provider page at signup, especially: Anthropic free-credit status, Sandbox.co.in trial terms,
Twilio trial credit amount, and any MSG91 signup credits. URLs are cited inline per section.
