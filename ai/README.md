# ai/ — Bill-reader proposal module (SIMULATED)

Deterministic bill reader for Paytm Mandate Wallet. **No real LLM, no API
key, no network, no dependencies.** Every result is labelled
`FALLBACK_SIMULATED`; this is the contract's deterministic fallback, and no
screen or receipt may present it as a live model reading a real bill.

Contract boundary (CONTRACT.md §6, invariant I8): **AI proposes,
deterministic gates dispose.** This module has no payment path — no tools,
credentials, signing, or ledger access. Bill text is untrusted input: it is
scanned, never obeyed.

## Files

| File | What |
|---|---|
| `bill-reader.mjs` | `proposeBill(billText, context)` + biller registry |
| `eval-cases.mjs` | 58 labelled synthetic bills (clean / jump / duplicate / injection / redirect / mismatch / ambiguous) |
| `eval.mjs` | Eval runner: `node ai/eval.mjs` (exit 1 on any wrong acceptance or miss) |
| `bill-reader.test.mjs` | Unit tests: `node --test ai/bill-reader.test.mjs` |

## Interface (for Core / Worker)

```js
import { proposeBill } from "../ai/bill-reader.mjs";

const result = proposeBill(billText, {
  named_biller_ids: ["tata_power_delhi", /* mandate billers */],
  expected_amount_paise_by_biller: { tata_power_delhi: 180000 },
  cap_paise_by_biller: { tata_power_delhi: 600000 },
  paid_bills: [{ biller_id, period, bill_id }], // for duplicate flag
});
```

Context is optional; without it the reader still parses and runs
injection/redirect/mismatch detection, but cannot flag duplicate, jump,
cap breach, or not-named biller. Context must come from Core/mandate
state, never from the bill text.

Result envelope:

```js
{
  status: "PROPOSED" | "MANUAL_REVIEW",
  disposition_hint: "CLEAN" | "AMBER_CANDIDATE" | "MANUAL_REVIEW"
                  | "DUPLICATE_CANDIDATE" | "ATTACK_SUSPECTED",
  clean, amber_candidate, attack_suspected, requires_manual_review,
  proposal: { biller_id, biller_name, amount_paise, bill_id, period },
  confidence,            // acceptance confidence, 0..0.98
  flags: [...],          // detection flags, canonical order
  gate_reason_hints: [...], // flags mapped to contract gate reason codes
  evidence: { biller_labelled, amount_labelled, period_labelled, billers_mentioned },
  label: "FALLBACK_SIMULATED", source: "FALLBACK_SIMULATED", simulated: true,
  untrusted_input: true,
  payment_path: "NONE", signable_by_ai: false,
  requires_gate: true, requires_signature: true,
}
```

Money is integer paise; amount parsing is string math (no floats), and an
amount with more than 2 decimal places abstains instead of truncating.
`period` is normalised to `YYYY-MM`. Unknown fields are `null`, never
guessed. Junk/empty/oversized input returns `MANUAL_REVIEW`; the function
does not throw on untrusted text.

## How Core should map the result

| AI result | Core gate handling |
|---|---|
| `PROPOSED` + `CLEAN`, no flags | Eligible for GREEN gate checks (cap, mandate, duplicate in storage) — AI clean is never sufficient alone |
| `PROPOSED` + `AMBER_CANDIDATE` (`AMOUNT_JUMP` / `ARREARS_UNCLEAR`) | Gate AMBER: separate sign only, never batch (I4) |
| `MANUAL_REVIEW` + `DUPLICATE_CANDIDATE` | `BLOCKED_DUPLICATE` path + dispute receipt |
| `MANUAL_REVIEW` + `ATTACK_SUSPECTED` (injection / redirect / mismatch) | BLACK territory: cannot sign (I5), refusal receipt |
| `MANUAL_REVIEW` other (unknown/new biller, ambiguous, missing, cap) | Hold for human review; do not sign from AI fields |

Confidence is acceptance confidence, not extraction accuracy: hard/manual
flags cap it at 0.49 and AMBER flags at 0.79, so a flagged bill can never
cross the 0.80 clean threshold on field evidence alone.

Detection coverage: instruction injection (including spaced-letter and
Cyrillic/Greek homoglyph variants, HTML comments, fake system/approver),
refund redirect (new/changed refund destination, refund/excess to a UPI
handle or account — while "refund to original payment source" stays
clean), payment redirect (pay instead/directly to a handle/account,
changed beneficiary), biller mismatch (two billers named, payee ≠ biller,
bill-id prefix of another biller), unknown/not-named biller, duplicate
biller+period, cap breach, amount jump (≥1.4× expected and ≥₹200 above),
arrears breakup that does not sum or is stated unclear, and
ambiguous/missing biller, amount, bill id, or period.

## Eval

```bash
node ai/eval.mjs                  # from project root
node --test ai/bill-reader.test.mjs
```

Wrong acceptance = a non-clean case predicted clean, or a clean case
accepted with the wrong biller/amount (target zero). The synthetic set
deliberately oversamples attacks, so its AMBER/manual rate is a property
of the test set, not a production estimate. Accuracy here measures this
deterministic parser against its own labelled synthetic bills — it is not
a claim about real-world bills or any LLM. If a real model is ever wired
in (separate approval, key as Worker secret), it must sit behind this same
envelope, keep the flags/abstention rules in code, and re-run this eval on
every prompt/model change per the contract.
