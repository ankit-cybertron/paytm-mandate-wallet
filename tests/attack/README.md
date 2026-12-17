# Red team — attack + property tests (SIMULATED)

Written from `contract/CONTRACT.md` only; Core code was not read. Red team reports, does not fix Core.

## Run
```
node --test "tests/attack/*.test.mjs" "tests/property/*.test.mjs"          # against ../../core/ (default)
PAYTM_CORE=reference node --test "tests/attack/*.test.mjs" "tests/property/*.test.mjs"   # harness self-check only
```
No dependencies (Node ≥18 built-in test runner; own seeded PRNG instead of fast-check).
Default mode imports `../../core/index.mjs|index.js` and **fails loudly until Core lands**
with the documented interface — that failure is the integration signal, not a test bug.
Reference mode swaps in an in-memory simulator inside `adapter.mjs` purely to prove the
tests are internally consistent; a green reference run proves nothing about Core.

## Files
- `adapter.mjs` — expected Core interface (factory + method shapes mirroring contract §6),
  signature shape/binding, reference simulator. **Integration changes belong here, not in tests.**
- `helpers.mjs` — setup (KYC→mandate→exact load), propose/gate/sign helpers, refusal assertions.
- `payments.test.mjs` — I1,I2,I3,I4,I5,I7,I8,I11,I12 + idempotency conflicts.
- `household-load.test.mjs` — I6,I9,I10, parent exclusion, exit.
- `../property/property.test.mjs` — seeded random sequences (60×40 + 10×120 steps),
  invariants checked after every step; failures print seed/step/action log for replay.

## Invariant coverage
I1 unsigned/wrong-signer/over-cap/unnamed · I2 insufficient purse, negative/float amounts ·
I3 replay, double-tap concurrency, same-period new bill_id · I4 AMBER smuggled into batch
(atomicity asserted) · I5 BLACK via refund redirect, injection, biller mismatch, cap breach ·
I6 load/mandate before KYC · I7 revoke-then-debit (GREEN+AMBER+batch) · I8 propose/gate never
debits, AI cannot sign, ungated cannot sign · I9 beneficiary load/sign/withdraw/revoke, forged
primary signature, caps not multiplying, parent spellings, address mismatch · I10 per-load/
daily/monthly/frequency/window/source-lock/exact-need · I11 receipt per outcome, hash chain,
liability bearer, SIMULATED label · I12 tamper each bound field, expiry, cross-bill reuse ·
Idempotency same-key replay / different-body 409 / missing key.

## Assumptions flagged for Lead/Core (contract silent — tests assert the stricter reading)
1. Batch sign is atomic: one AMBER/BLACK/insufficient item ⇒ nothing in the batch debits.
2. Duplicate = same biller+period already paid, even under a new bill_id (§5.3 purpose;
   §3 unique key also includes bill_id — Lead to confirm).
3. Unnamed biller gates BLACK (never signable), not AMBER — I1 requires mandate naming.
4. Load guardrail numbers/window timezone are not in the contract: tests pass explicit
   `load_limits` + `own_bank_id` via mandate creation and use UTC hours. If Core hardcodes
   limits, adapter/tests need the real numbers.
5. Signature value format and error-code names beyond contract §6 (`IDEMPOTENCY_CONFLICT`,
   `SIGNATURE_INVALID` in single-sign, `NOT_PRIMARY` on beneficiary actions) are adapter-level
   guesses; tests assert exact codes only where the contract names them, refusal elsewhere.
6. Ledger event/receipt field names (`DEBIT`, `hash`, `prev_receipt_hash`, `liability_bearer`,
   `simulated`) follow contract wording; Core to confirm.
7. Exit with a pending gated bill refuses `PENDING_EXISTS` (contract §6); load requires an
   ACTIVE mandate.
