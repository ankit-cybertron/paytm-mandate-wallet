# Merchant transactions demo — 19 Dec 2026 (SIMULATED)

**Paytm Build for India AI Hackathon, Gurugram, 19 Dec 2026 (devSemble)**
Team Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh

> **SIMULATED DEMO.** No real money, merchant, bank, KYC or settlement is
> touched. A funded pilot would come only after final PPSL PPI
> authorisation. This lane demonstrates the gates; it is not a live
> merchant product.

After the personal purse flow (site steps 1–11), the demo flips the
counter (steps 12–16, ledger/audit at 17). The merchant side runs on the
**same backend, same append-only ledger and same hash-chained liability
receipts** as the personal side. Merchant events always carry
`delta_paise: 0`, so merchant money can never move the household purse;
merchant buckets (available / quarantined / disputed / settled / refunded)
are derived from transaction states and always partition gross.

## Demo sequence (exact numbers)

1. **Onboard (12):** kirana demo store, simulated full KYC, settlement
   locked at onboarding to the merchant's **own verified bank**
   (`merchant-own-bank`, shown as ··7319). No KYC or no verified bank =
   refused, receipted.
2. **Merchant receipts (13):** three sales — ₹850 (`ORD-KIRANA-101`),
   ₹1,240 (`ORD-KIRANA-102`), ₹499 (`ORD-KIRANA-103`). Each issues a
   `MERCHANT_RECEIPT` liability receipt (gates cleared = Paytm bears it).
   Available = ₹2,589, nothing settled yet.
3. **Double-charge + dispute (14):** `ORD-KIRANA-102` presented again is
   blocked (`DUPLICATE_CHARGE`, customer debited ₹0 again, no second
   receivable). The ₹499 sale is disputed as a double-charge: amount held
   out of settlement, provisional credit to the customer; confirmed
   resolution refunds **only to the customer's original source**
   (`REFUND_REDIRECT` if a new account is named), merchant bears it.
   Available = ₹2,090.
4. **Settlement only own verified bank (15):** settling to a different
   account is refused (`SETTLEMENT_NOT_OWN_BANK`, ₹0 settled, receipt).
   Settling to the own verified bank settles the full available batch
   ₹2,090 (`MERCHANT_SETTLEMENT` receipt). Partial batches are refused
   (`SETTLEMENT_AMOUNT_MISMATCH`) — out of demo scope.
5. **Suspicious freeze / quarantine cooldown (16):** a ₹48,000 order
   (56× the typical ₹850 sale) in a burst, with a settle-elsewhere note,
   is **quarantined** (`AMOUNT_ANOMALY`, `VELOCITY_BURST`,
   `SETTLEMENT_REDIRECT_ATTEMPT`) and the merchant is **frozen** for a
   24-hour cooldown. During the freeze: settlement refused even to the
   right bank (`SETTLEMENT_FROZEN`), new sales quarantine instead of
   becoming available, early release refused (`COOLDOWN_ACTIVE`).
   Release needs both cooldown elapsed **and** a recorded review
   (`REVIEW_REQUIRED` otherwise). The demo crosses the cooldown with a
   labelled simulated-clock advance (+25h), which is itself receipted
   (`MERCHANT_DEMO_CLOCK_ADVANCED`) so the audit trail shows it. Released
   ₹48,000 becomes available for the next settlement cycle; it does not
   auto-settle.
6. **Ledger (17):** personal + merchant events on one chain;
   `verifyChains` also checks merchant bucket partition, duplicate
   orders, own-bank-only settlements, and that no merchant event moved
   the purse.

## Backend API (all mutating calls need `Idempotency-Key`)

| Route | Purpose |
|---|---|
| `POST /api/merchant/onboard` | KYC + own verified bank lock |
| `POST /api/merchant/txn` | Record sale; duplicate/suspicious gates |
| `POST /api/merchant/dispute` | Open dispute (hold + provisional credit) |
| `POST /api/merchant/dispute/resolve` | `confirmed_double_charge` (refund to original source) or `merchant_evidence_valid` (hold released) |
| `POST /api/merchant/settle` | Settle available batch, own verified bank only |
| `POST /api/merchant/clock/advance` | Simulated demo clock (receipted, moves no money) |
| `POST /api/merchant/quarantine/release` | Release after cooldown + review |
| `GET /api/merchant` | Merchant summary + transactions/disputes |
| `GET /api/ledger` | Now also returns `merchant` summary |

Core functions (`core/engine.js`, pure/deterministic):
`onboardMerchant`, `recordMerchantTxn`, `disputeMerchantTxn`,
`resolveMerchantDispute`, `settleMerchant`, `advanceMerchantDemoClock`,
`releaseMerchantQuarantine`, `merchantSummary`.

The site calls the backend first for every merchant action (same rule as
personal: a backend refusal on a success-expected action is shown, never
faked locally). Offline, the labelled in-browser mock engine mirrors the
same gates.

## Tests

```bash
cd core   && node --test   # incl. test/merchant.test.js (8 merchant tests)
cd worker && node --test   # incl. test/merchant.test.js (API journey)
node web/test-engine.js    # mock-engine personal + merchant invariants
```

Note for Lead: `contract/CONTRACT.md` §1.5 still describes merchant
settlement quarantine as roadmap/Q&A only. This demo lane was added for
19 Dec as simulated-only; the contract addendum is the Lead's to make.
