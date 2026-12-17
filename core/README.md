# Core — Paytm Mandate Wallet (SIMULATED money only)

Pure deterministic JS, zero dependencies, Node + Cloudflare Workers.
No network/DB/`Date.now()`/random inside core: callers inject `now` (ms epoch)
and ids; defaults derive from state counters. Input state is never mutated;
every command returns `{ ok, state: newState, data?, error?: {code,message}, status }`.

```js
import * as C from './index.js';
let s = C.seedDemoState({ mode: 'fresh', now });   // or 'ready' (KYC+mandate seeded)
s = C.simulateKyc(s, { now }).state;
s = C.createMandate(s, { now, monthly_cap_paise: 750000,
  billers: [{ biller_id: 'electricity', cap_paise: 350000, expected_paise: 124000 }] }).state;
s = C.loadPurse(s, { now, amount_paise: 283900, source_bank_id: 'own-bank' }).state;
const p = C.proposeBill(s, { now, biller_id: 'electricity', amount_paise: 124000,
  bill_id: 'ELEC-DEC26-8841', period: '2026-12', confidence: 0.95 });
const g = C.gateProposal(p.state, { now, proposal_id: p.data.proposal.proposal_id });
// g.data.verdict: GREEN | AMBER | BLOCKED_DUPLICATE | BLACK, reasons[] (closed set)
const prep = C.prepareSigning(g.state, { now, proposal_id: g.data.proposal_id });
const signature = C.createSignature(prep.data.signing_payload); // SIMULATED
const paid = C.signBatch(g.state, { now, proposal_ids: [g.data.proposal_id], signatures: [signature] });
C.verifyChains(paid.state); // { ok, errors, balance_paise }
```

## Rules implemented (contract §3–§5, invariants I1–I12)

- Integer paise only; floats refused. Append-only hash-chained ledger +
  liability receipts (SHA-256, `prev_hash`/`prev_receipt_hash` unique by
  construction; `verifyChains` detects tamper/fork/negative/duplicate).
- Duplicate = unique `(household_id, biller_id, period, bill_id)` in
  `paid_bills`, rechecked at gate and at sign; batch signing is atomic
  (no partial debit).
- Gates: BLACK first (refund redirect, biller mismatch, injection, unnamed
  biller, cap breach) → BLOCKED_DUPLICATE → AMBER (amount > 1.5× expected or
  last-paid, arrears unclear) → GREEN. AMBER never batches; BLACK unsignable.
- Signature bound to `(signer, biller, amount, bill, expiry)`;
  canonical string `MW1|signer_id|biller_id|amount_paise|bill_id|expiry`,
  `sig = sha256hex(canonical)` (simulated; production = WebAuthn/passkey).
  Expired/altered = refusal, no debit.
- KYC `VERIFIED` before mandate/load. Load guardrails: per-load ₹5,000,
  daily ₹7,500, monthly ₹10,000, purse ≤ mandate monthly cap, max 5 loads/day,
  IST time window (config, default open), own-bank source lock
  (`own-bank` in demo seed; first load locks if unset), exact-need
  (declared `exact_need_paise`, or gated-bills-minus-balance when bills wait).
- Beneficiary: spouse/partner/adult co-resident, same address; **parents
  excluded** (`PARENT_EXCLUDED`, counted in `excluded_parent_count`).
  Cannot load/sign/withdraw; caps never multiply; revoke kills their pending.
- Revoke (primary only) kills pending; exit returns balance to own bank,
  refused while pending exists. AI proposal never debits; ungated sign refused.
- Idempotency: `executeIdempotent(state, key, body, fn)` — same key+body
  replays stored response with no second debit, different body = 409,
  missing key = 400.

Demo ids align with the site: household `household-demo-1`, primary
`primary-demo`, mandate `mandate-demo-1`, beneficiary `beneficiary-demo-1`,
own bank `own-bank`. Ready-seed billers match the site demo
(electricity ₹1,240/cap ₹3,500, broadband ₹999/cap ₹1,200, water ₹600/cap ₹900,
monthly cap ₹7,500; GREEN total ₹2,839).

Tests: `node --test` in this folder (I1–I12 named tests).
