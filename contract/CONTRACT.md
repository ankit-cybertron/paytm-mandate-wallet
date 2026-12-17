# Paytm Mandate Wallet — Contract (Stage 1 Only)

**Date:** 17 December 2026 IST  
**Status:** CONTRACT ONLY. No app building, no hosting, no GitHub public until Ankit approves this contract and gives build go-ahead.  
**Hackathon:** Paytm Build for India AI Hackathon, Gurugram, 19 December 2026, devSemble. Team: Quantified Minds.  
**Source plan:** `PAYTM_MANDATE_WALLET_IMPLEMENTATION_PLAN_2026-12-17.md` (including Claude feedback adopted selectively 17 Dec).

> The contract is the blueprint: state table, invariants, API shapes, folder ownership.
> Every builder builds against this file only. Only the Lead changes it, and tells every agent when it does.
> A blocked agent asks the Lead. It does not guess.

---

## 1. Locked project decisions (no agent may alter)

1. Governed household-bill envelope, named billers only, capped purse, house/purse framing.
   Bank = house, AutoPay/UPI = key to the house, Mandate Wallet = small capped purse outside the house.
2. Mode A default: exact preload + sign. Batch sign GREEN only. AMBER signs separately. Mode B gated (roadmap, not built).
3. Full KYC before loading (simulated in demo), load-side guardrails, double-bill protection, liability receipt on every outcome.
4. Verified household beneficiary: spouse/partner or adult co-resident, same service address. **Parents excluded** (counted/roadmap only).
   Beneficiary default: cannot load, cannot sign, cannot withdraw. Primary is only loader/exit. Caps do not multiply. Revocation kills pending.
5. Merchant settlement quarantine: roadmap/Q&A only. Offline wallet: out.
6. Honest economics: launch base **-₹20.97/user/month**, no break-even without attach. Pitch strategic pilot proof, not profit.
   Funded pilot only after final PPSL PPI authorisation. Simulated money labelled on every screen.
7. **AI proposes, deterministic gates dispose.** AI never executes a payment alone, has no payment tools or credentials.
8. External feedback may change development approach only. It may not alter locked decisions, product working, pitch claims, or evaluation conclusions.

---

## 2. Team (Lead + 5 specialists + 2 evaluators)

| Agent | Job | Owns (one writer per folder) | Done when |
|---|---|---|---|
| **Lead** (Planner/Product Architect) | State table, invariants, API contract, demo script, integration, conflict resolution | `contract/` | Others can build without asking questions |
| **Core** (Backend Engineer) | Gates, ledger, receipts, API, mandate engine, load guardrails, simulated BBPS adapter | `core/`, `worker/` | Invariant + table tests pass |
| **Frontend** | All screens on mock data first, Paytm/devSemble branded, house/purse, batch sign, receipts, mobile responsive, voucher design | `web/` | Every state incl. refusals works on mobile |
| **AI** | Bill-reader proposal, structured output, confidence/abstention, injection defence, labelled eval set | `ai/` | No wrong acceptances on eval set |
| **Red team** (Security/Risk + QA) | Attack + property tests; reports, does not fix | `tests/attack/`, `tests/property/` | Every invariant has an attempted break |
| **Release** (DevOps/QA/Docs) | E2E tests, deploy, README, demo video, pitch PDF, Drive pack | `e2e/`, `docs/` | Clean checkout runs and demos |
| **Evaluators (2, blind)** | Paytm product judge + senior engineer, fresh context, no build discussion | nothing | Blockers listed |

Skills to load (installed): Frontend → `frontend_design`, `impeccable`, `taste_skill`, `ui_ux_pro_max`, GSAP suite, `vanta_lenis_motion`.
Release/QA → `webapp_testing`. Others: no unaudited external skill until read (incl. scripts) and pinned; keep out of public repo unless licence allows + credited.

Optional extras only if Ankit approves: eval writer, payments checker, UX reviewer. Default: not staffed.

---

## 3. Money and data rules

- **Money is integer paise everywhere.** No floats for money. Display formatting only at UI edge (₹, Indian grouping).
- **Ledger is append-only, hash-chained events.** Balances and receipts are derived from events, never mutated in place.
- **Duplicate protection is a unique constraint in storage**, not only a check in code:
  unique `(household_id, biller_id, bill_period, bill_id)`.
- **Receipt chain cannot fork:** `prev_receipt_hash` is unique per household.
- **Signature is bound** to `(biller_id, amount_paise, bill_id, expiry)`. Any change to any field voids the signature.
- **Idempotency:** every mutating API call carries `Idempotency-Key`. Same key + same body = same result, no second debit. Same key + different body = `409`.
- **Core is pure:** deterministic TypeScript, no network/DB calls. Input: state + command. Output: events, or refusal with reason code.
- Adapters (simulated BBPS, KYC, AI) sit behind interfaces. Every screen and receipt labelled **SIMULATED**.

---

## 4. Invariants (write before any code; every one gets a test + an attack)

| # | Invariant |
|---|---|
| I1 | No debit without a valid user signature **and** an active mandate naming that biller, within cap. |
| I2 | Purse balance never goes negative. |
| I3 | A bill is paid at most once (duplicate = BLOCK, even on retry/replay/double-tap). |
| I4 | AMBER never enters a batch sign. AMBER requires separate explicit sign. |
| I5 | BLACK cannot be signed at all. No UI path, no API path. |
| I6 | No loading without full KYC (simulated KYC state = `VERIFIED`). |
| I7 | No new debit after mandate revoke/exit. Revocation kills pending proposals/signatures. |
| I8 | AI output has no direct path to a payment. Proposal → gates → signature → ledger, always. |
| I9 | Beneficiary cannot load, sign, or withdraw. Caps do not multiply with members. |
| I10 | Load guardrails: per-load, daily, monthly caps; load frequency/time bounds; own-bank source lock; exact-need load only. |
| I11 | Every outcome (GREEN/AMBER/BLOCK/BLACK/revoke) emits a liability receipt with hash chain. |
| I12 | Signature expiry enforced; expired/altered signature = refusal, no debit. |

Liability rule on receipt: inside mandate + gates cleared = Paytm bears; system warned + user approved = user bears;
merchant/biller lied = merchant bears, Paytm credits provisionally and recovers; statutory rights prevail.

---

## 5. State table

### 5.1 Household / KYC
`UNVERIFIED → KYC_PENDING → VERIFIED` ; `VERIFIED → SUSPENDED` (risk) ; load allowed only in `VERIFIED`.

### 5.2 Mandate
`NONE → ACTIVE` (named billers + caps set) ; `ACTIVE → REVOKED` (primary only, kills pending) ; `ACTIVE → EXITED` (balance returned to own bank, simulated).
No debit in `NONE/REVOKED/EXITED`.

### 5.3 Bill proposal (AI output, untrusted until gated)
`PROPOSED → GATED_GREEN | GATED_AMBER | BLOCKED_DUPLICATE | BLACK`
- GREEN: named biller, within cap, amount within expected band, not duplicate → eligible for batch sign.
- AMBER: amount jump / new pattern / arrears breakup unclear → separate sign only, never batch.
- BLOCKED_DUPLICATE: same biller+period+bill already paid → hard block, dispute path shown.
- BLACK: attack signals (refund redirect, biller mismatch, injected instruction, cap breach attempt) → cannot sign.

### 5.4 Payment
`GATED_GREEN → SIGNED → PAID (receipt)` ; `GATED_AMBER → SIGNED_SEPARATE → PAID (receipt)` ;
`BLOCKED_DUPLICATE/BLACK → REFUSED (receipt)` ; any state `→ VOID` on revoke/expiry before PAID.

### 5.5 Beneficiary
`INVITED → CONSENTED → ACTIVE` ; `ACTIVE → REVOKED` (primary or self; kills their pending, caps unchanged).
Parents: `INELIGIBLE_PARENT_EXCLUDED` (counted for exclusion-rate metric, roadmap only).

### 5.6 Purse
`EMPTY → LOADED (exact need) → DEBITED → EMPTY/EXITED`. Balance derived from ledger; never negative (I2).

---

## 6. API contract (shapes frozen at contract approval)

Base: one Cloudflare Worker serves site + API (hosting itself needs separate Ankit approval; contract assumes it).
All responses: `{ ok: boolean, data?: ..., error?: { code, message } }`. All money fields: `*_paise` integers.
All mutating calls: `Idempotency-Key` header required. Judge reset: passcode required. AI endpoint: rate-limited.

| Method + path | Purpose | Key request fields | Success | Refusals |
|---|---|---|---|---|
| `POST /api/kyc/simulate` | Simulated full-KYC gate | `household_id` | `kyc_state: VERIFIED` | `KYC_INCOMPLETE` |
| `POST /api/mandate` | Create mandate, named billers + caps | `billers[{biller_id, cap_paise}]`, `monthly_cap_paise` | `mandate_id, state: ACTIVE` | `KYC_REQUIRED`, `INVALID_BILLER` |
| `POST /api/mandate/revoke` | Revoke, kill pending | `mandate_id` | `state: REVOKED` | `NOT_PRIMARY` |
| `POST /api/beneficiary/invite` | Invite verified household member | `relation, same_address: true` | `beneficiary_id, state: INVITED` | `PARENT_EXCLUDED`, `ADDRESS_MISMATCH` |
| `POST /api/beneficiary/consent` | Beneficiary consent | `beneficiary_id` | `state: ACTIVE` | `CONSENT_DECLINED` |
| `POST /api/beneficiary/revoke` | Revoke beneficiary | `beneficiary_id` | `state: REVOKED` | — |
| `POST /api/load` | Exact-need preload, guardrails | `amount_paise, source_bank_id` | `balance_paise, receipt` | `KYC_REQUIRED`, `LOAD_CAP`, `SOURCE_NOT_OWN_BANK`, `LOAD_WINDOW` |
| `POST /api/bills/propose` | AI bill proposal (no payment) | `bill_text` (untrusted) | `proposal{ biller_id, amount_paise, bill_id, period, confidence }` or `MANUAL_REVIEW` | `RATE_LIMITED` |
| `POST /api/bills/gate` | Deterministic gates dispose | `proposal_id` | `verdict: GREEN\|AMBER\|BLOCKED_DUPLICATE\|BLACK, reasons[]` | `MANDATE_INACTIVE` |
| `POST /api/sign/batch` | Batch-sign GREEN only | `proposal_ids[], signatures[]` | `paid[], receipts[]` | `AMBER_IN_BATCH`, `BLACK_UNSIGNABLE`, `SIGNATURE_INVALID`, `INSUFFICIENT_PURSE` |
| `POST /api/sign/single` | Separate AMBER sign | `proposal_id, signature` | `paid, receipt` | `BLACK_UNSIGNABLE`, `SIGNATURE_EXPIRED` |
| `GET /api/ledger` | Audit log + receipts | `household_id` | `events[], receipts[] (hash-chained)` | — |
| `POST /api/exit` | Exit, return balance to own bank (simulated) | `household_id` | `returned_paise, receipt` | `PENDING_EXISTS` |
| `POST /api/judge/reset` | Demo reset, passcode | `passcode` | seed state restored | `BAD_PASSCODE` |

Gate reason codes (closed set): `NAMED_BILLER_OK, WITHIN_CAP, AMOUNT_JUMP, NEW_BILLER, DUPLICATE_PERIOD,
ARREARS_UNCLEAR, REFUND_REDIRECT, BILLER_MISMATCH, INJECTION_SUSPECTED, CAP_BREACH, MANDATE_INACTIVE`.

AI boundary: structured proposal only, no tools/credentials; bill text untrusted; code (not model) matches biller + checks amount;
unclear → `MANUAL_REVIEW`; deterministic fallback labelled `FALLBACK_SIMULATED` when used;
labelled synthetic bill set incl. injection attempts measures wrong acceptances (target: zero).

---

## 7. Folder ownership (one writer per folder)

```
contract/   Lead        this file, state table, API shapes, demo script
core/       Core        pure gates/ledger/receipts, invariant tests
worker/     Core        Cloudflare Worker API, Durable Object per household
web/        Frontend    branded live app, mock-data mode first
ai/         AI          proposal, fallback, labelled eval set
tests/attack/    Red team   attack cases from contract, not Core code
tests/property/  Red team   fast-check random command sequences
e2e/        Release     Playwright demo journeys
docs/       Release     README, pitch PDF source, demo pack
```
No agent edits another's folder. Contract changes: Lead only, broadcast to all.

---

## 8. Build slices (after contract approval only)

1. KYC gate → mandate → exact load → AI proposal → GREEN batch sign → liability receipt
2. Duplicate BLOCK (+ dispute path)
3. AMBER amount jump, separate sign
4. BLACK attacks (refund redirect, injection, biller mismatch)
5. Revoke + exit
6. Beneficiary consent/revoke, audit log, judge reset (passcode)

Slice done = UI + API + tests + failure message all work. Mode B stays gated. Deploy empty app at build start, not at end (hosting approval separate).

Testing: table tests per gate; property-based (`fast-check`) random sequences; double-tap/retry/replay;
injected-instruction bill; Playwright demo journeys; all in CI on every push; AI eval on every prompt/model change.
Nothing merges unless tests pass.

Architecture (build stage): one Cloudflare Worker (TypeScript) site+API; one SQLite-backed Durable Object per household
(single-threaded, free-plan storage type); check+write in one transaction; AI calls outside the Durable Object;
`wrangler dev` local = offline fallback (labelled AI fallback covers no-network); AI key = Worker secret, never in repo;
no real money/KYC/payment keys anywhere.

---

## 9. Demo script (90-second core, 3-minute full)

House/purse → KYC gate → mandate named billers → verified household beneficiary (parents excluded shown) →
exact load ₹2,839 (simulated) → AI proposes bills → GREEN batch sign → duplicate BLOCK →
AMBER jump separate sign → BLACK attack refused → liability receipt (hash) → revoke.
Simulated labelled throughout. Fallback: local/offline demo + recorded video.

Sequence to 19 Dec (fallback schedule): contract approval → gates/ledger tests + UI on mock →
core flow end-to-end hosted → AI + attack scenes, feature freeze → blind review, blocker fixes, video, pitch PDF → rehearsal only.

Deliverables: pitch PDF 2-page branded voucher + Read-more (Release + Frontend design);
demo Drive link video/live app (Release); GitHub repo link (Release, after Ankit approval + secrets check);
Paytm Task ₹10 screenshot (Ankit himself). Root Drive Paytm folder: submission items only, public links.

---

## 10. Verification checklist (Lead, before build go-ahead)

- [x] Locked decisions copied unchanged from plan; no pitch/economics change.
- [x] Every invariant I1–I12 maps to a state transition and an API refusal code.
- [x] GREEN/AMBER/BLOCK/BLACK paths each have UI state, API verdict, receipt.
- [x] Money integer paise; duplicate + receipt-hash unique constraints specified.
- [x] AI has no payment path (I8); fallback labelled; eval set defined.
- [x] Beneficiary limits + parents-excluded + caps-not-multiplying specified (I9).
- [x] Folder ownership one-writer; contract change rule; handoff note format (done / tested / not done / next agent needs).
- [ ] Ankit approves: this contract, team Lead+5+2, Cloudflare hosting, GitHub public after review, AI real-with-fallback vs simulated only, build start.
- [ ] Still to check: pre-event code allowed? devSemble submission close time? human team-size cap (Gurugram rules not found; Bengaluru listing allowed up to 3)? workspace Cloudflare deploy access?

**Next step:** Ankit approves contract stage output. Only then Lead dispatches Core/Frontend/AI/Red team in parallel;
integration order Core → Frontend → AI; Red team attacks integrated app, Core fixes; Release packages; blind evaluators last.
