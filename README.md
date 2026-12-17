# Paytm Lifafa — Mandate Wallet

**Paytm Build for India AI Hackathon, Gurugram, 19 Dec 2026 (devSemble)**
Team Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh

**Live demo:** https://paytm-mandate-wallet.ankit-cybertron.workers.dev
**Demo video:** https://drive.google.com/file/d/1lr3E-xcNunfGzw_Ga7bvfmzQA91Jwjbk/view?usp=drivesdk
**Pitch PDF:** https://drive.google.com/file/d/1h_2x7XEQ4Bf0dgvTnHUK2oO2F0ZcYXha/view?usp=drivesdk

> **SIMULATED DEMO.** No real money, no real KYC, no real BBPS, no real
> payment keys anywhere in this project. Every screen and receipt is
> labelled SIMULATED. A funded pilot would come only after final PPSL PPI
> authorisation.

A capped purse for named household bills. The bank account is the house,
AutoPay/UPI is a key to it, and the Mandate Wallet is a small capped purse
outside the house. You load exactly what the month's named bills come to,
the AI prepares and explains them, deterministic gates decide, and you sign.

**AI proposes, deterministic gates dispose.** The AI never executes a
payment alone and holds no payment tools or credentials.

## The three verdicts

| Verdict | Meaning | Sign path |
|---|---|---|
| **GREEN** | Named biller, within cap, usual amount, not a duplicate | Batch sign, one signature |
| **AMBER** | Amount jump, new pattern, unclear arrears | Separate explicit sign only, never in a batch |
| **BLOCK / BLACK** | Duplicate period, refund redirect, biller mismatch, injected instruction, cap breach | Refused, ₹0 debit, no sign path at all |

Every outcome, including refusals and revocation, emits a hash-chained
**liability receipt**: inside mandate + gates cleared = Paytm bears it;
system warned + user approved = user bears it; biller lied = biller bears
it, Paytm credits provisionally and recovers. Statutory rights prevail.

Demo month: Electricity ₹1,240 + Broadband ₹999 + Water ₹600 =
**exact load ₹2,839**, signed once. Then a duplicate is blocked, an
electricity jump to ₹2,980 is held as AMBER, and a refund-redirect attack
is refused outright.

Merchant side (steps 12-16, after the personal flow): the same gates flip
to the merchant counter. Merchant receipts for three sales (₹850 + ₹1,240 +
₹499), a duplicate charge blocked, a ₹499 double-charge dispute held and
refunded only to the customer's original source (merchant bears it),
settlement of the ₹2,090 available balance **only to the merchant's own
verified bank** (any other destination refused, ₹0 settled), then a
suspicious ₹48,000 transaction quarantined with the merchant frozen
through a 24-hour cooldown (settlement and early release refused;
release needs cooldown elapsed plus a recorded review). Personal and
merchant events share one ledger and one liability-receipt chain;
merchant events never move the household purse. Detail:
`docs/MERCHANT_DEMO.md`.

Honest economics: launch base **-₹20.97/user/month**, no break-even
without attach. This pitches a strategic pilot proof, not profit.

## Architecture

```
 web/ (Frontend)          worker/ (Core)                 core/ (Core)
 branded screens  ──API──▶ Cloudflare Worker   ────────▶  pure deterministic
 mock data first           site + API, one               gates / ledger /
                           Durable Object per            receipts, no I/O
                           household (SQLite)
                                │
 ai/ (AI)                       ├─ simulated BBPS adapter (behind interface)
 bill-reader proposal,          ├─ simulated KYC gate
 structured output,             └─ AI proposal endpoint (rate-limited,
 confidence/abstention,            no tools, no credentials)
 injection defence
 tests/attack, tests/property (Red team)   e2e/, docs/ (Release)
 contract/ (Lead) — CONTRACT.md is the single source of truth
```

- **Money is integer paise everywhere.** No floats for money; ₹ formatting
  only at the UI edge.
- **Ledger is append-only and hash-chained.** Balances and receipts are
  derived from events, never mutated in place. `prev_receipt_hash` is
  unique per household, so the receipt chain cannot fork.
- **Duplicate protection is a storage constraint**, unique
  `(household_id, biller_id, bill_period, bill_id)`, not only a code check.
- **Signature is bound** to `(biller_id, amount_paise, bill_id, expiry)`;
  changing any field voids it.
- **Idempotency:** every mutating API call carries `Idempotency-Key`.
  Same key + same body = same result, no second debit. Same key +
  different body = `409`.
- **Core is pure:** deterministic TypeScript, no network/DB calls.
  Input state + command, output events or a refusal with a reason code.
- Adapters (simulated BBPS, KYC, AI) sit behind interfaces. AI output is
  an untrusted proposal until gated; unclear bills go to `MANUAL_REVIEW`;
  the deterministic fallback is labelled `FALLBACK_SIMULATED`.

API shapes, state tables, gate reason codes and folder ownership are
frozen in `../contract/CONTRACT.md`. Only the Lead changes that file.

## Invariants

| # | Invariant |
|---|---|
| I1 | No debit without a valid user signature **and** an active mandate naming that biller, within cap |
| I2 | Purse balance never goes negative |
| I3 | A bill is paid at most once (duplicate = BLOCK, even on retry/replay/double-tap) |
| I4 | AMBER never enters a batch sign; separate explicit sign only |
| I5 | BLACK cannot be signed at all — no UI path, no API path |
| I6 | No loading without full KYC (simulated KYC state = `VERIFIED`) |
| I7 | No new debit after mandate revoke/exit; revocation kills pending proposals/signatures |
| I8 | AI output has no direct path to a payment: proposal → gates → signature → ledger, always |
| I9 | Beneficiary cannot load, sign or withdraw; caps do not multiply with members |
| I10 | Load guardrails: per-load/daily/monthly caps, frequency/time bounds, own-bank source lock, exact-need load only |
| I11 | Every outcome (GREEN/AMBER/BLOCK/BLACK/revoke) emits a hash-chained liability receipt |
| I12 | Signature expiry enforced; expired/altered signature = refusal, no debit |

Beneficiary: verified spouse/partner or adult co-resident at the same
service address, consent-based, revocable. **Parents are excluded** in the
pilot (counted for the exclusion-rate metric, roadmap only). The primary
is the only loader and the only exit.

## Run

Prerequisites: Node ≥ 18. Wrangler only for the Worker (Core-owned);
nothing here needs a real account, key or money.

```bash
# 1. Local smoke check of the release deliverables (no network, no deps)
node e2e/smoke.mjs

# 2. Worker + site locally (once worker/ lands; offline fallback)
#    Copy docs/wrangler.toml.template to the repo root as wrangler.toml
#    and adjust the paths Core/Frontend actually ship. Then:
npx wrangler dev            # serves site + API, labelled AI fallback if offline

# 3. Smoke-check the served app (read-only; never mutates state)
BASE_URL=http://localhost:8787 node e2e/smoke.mjs
#    Frontend-only mock build, before the API lands:
BASE_URL=http://localhost:8787 SMOKE_SKIP_API=1 node e2e/smoke.mjs
```

Rebuild the pitch PDF (reportlab + Noto fonts; previews land in
`docs/preview/`):

```bash
cd docs && python3 build_pitch_pdf.py
pdftoppm -png -r 110 Paytm_Mandate_Wallet_Pitch_2026-12-17.pdf preview/pitch
```

Read-more links (Demo / Prototype / GitHub) are **placeholders** in the
pitch until integration: fill `READ_MORE` at the top of
`docs/build_pitch_pdf.py` with the real URLs and rebuild. Placeholder
boxes carry no link annotation, so they cannot be submitted as dead links.

## Test

```bash
node e2e/smoke.mjs                          # deliverables + (with BASE_URL) served checks
BASE_URL=<origin> node e2e/smoke.mjs        # page, SIMULATED label, assets, /api/ledger shape
```

Per-folder suites are owned by their builders and run in CI on every push
(see contract §8): Core invariant/table tests per gate, Red team attack +
property tests (`fast-check` random command sequences, double-tap/retry/
replay, injected-instruction bills), AI labelled eval set (target: zero
wrong acceptances) on every prompt/model change. Nothing merges unless
tests pass. The smoke script above is the release-level check that a
clean checkout serves and demos; it is read-only by design.

## Deploy

No deploy happens from these docs. Hosting (Cloudflare) and any public
GitHub push need Ankit's explicit approval first — see
`DEPLOY_CHECKLIST.md` in this folder for the full gate list, and
`wrangler.toml.template` for the config shape (no secrets in the repo;
the AI key, if a real model is approved, is a Worker secret set with
`wrangler secret put`, never committed).

## Folder ownership (one writer per folder)

`contract/` Lead · `core/` + `worker/` Core · `web/` Frontend ·
`ai/` AI · `tests/attack/` + `tests/property/` Red team ·
`e2e/` + `docs/` Release. No agent edits another's folder.
