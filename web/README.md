# Paytm Mandate Wallet — web (Frontend)

Single-page simulated demo. Vanilla HTML/CSS/JS, no build step.
Design: Option A paper voucher (navy `#002654`, blue `#0069b4`, cyan `#00b9f1`,
paper `#fcfcfa`, perforated "Keep this stub", rubber-stamp verdicts) with
Option B three-state clarity (Normal / Unusual / Duplicate / Tampered legend).
Team shown: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh. SIMULATED labelled throughout.

## Run

- With backend (primary): serve this folder from the same origin as the Worker
  so `/api/*` answers. The header pill shows "Backend: connected (/api)" and
  the stub shows backend ledger event count from `GET /api/ledger`.
- Standalone: open `index.html` as a file, or serve statically with no API.
  The pill shows "Backend: offline, mock fallback" and the in-browser engine
  runs the full demo. This is the labelled offline fallback, not the main path.

## Backend wiring (primary)

Every action POSTs to the contract endpoint first, with an `Idempotency-Key`
header and `household_id` in the body:
`/api/kyc/simulate`, `/api/mandate`, `/api/beneficiary/invite`,
`/api/beneficiary/consent`, `/api/load`, `/api/bills/propose`, `/api/bills/gate`,
`/api/sign/batch`, `/api/sign/single`, `/api/mandate/revoke`, `/api/exit`,
`/api/merchant/onboard`, `/api/merchant/txn`, `/api/merchant/dispute`,
`/api/merchant/dispute/resolve`, `/api/merchant/settle`,
`/api/merchant/clock/advance`, `/api/merchant/quarantine/release`,
`/api/judge/reset`, plus `GET /api/ledger` for probe + event count sync.

Semantics: if the backend refuses a success-expected action, the UI shows the
backend error code/message and does **not** apply it locally. Refusal scenes
(load before KYC, parent invite, wrong-amount load) mirror the refusal in the
local ledger either way. If the backend drops mid-demo, the UI flips to the
labelled mock fallback and says so. Local state mirrors the backend for
rendering (stub, receipts, ledger); money is integer paise.

Integration notes for Core/Lead: proposal ids sent to gate/sign are the demo
scene ids (`p-elec`, `p-broad`, `p-water`, `p-broad-dup`, `p-elec-jump`,
`p-black`) with locally computed demo signatures. If the backend issues its
own proposal ids/signatures from `/api/bills/propose`, wire those through in
`app.js` actions `propose`/`sign-batch`/`amber-pay` — that is the one place
shapes may need reconciling at integration.

## Demo flow (90-second judge route)

Hero states the idea and the 4 beats (load exact, AI proposes, checks decide,
you sign). Then numbered steps: house/purse, KYC gate (try load first),
mandate named billers + caps, household beneficiary (parent excluded + counted),
exact load Rs2,839 (guardrails refuse wrong amount / other bank), AI proposes
3 GREEN bills, batch sign, duplicate BLOCK + dispute path, AMBER Rs2,980
separate load + separate sign or skip, BLACK refund-redirect/injection refused
with no approve button, liability receipt with hash chain, revoke + exit,
then the merchant side (steps 12-16): onboard with settlement locked to
the merchant's own verified bank, 3 merchant receipts, duplicate charge
blocked + Rs499 double-charge dispute/refund to original source,
settlement Rs2,090 only to own verified bank (wrong bank refused),
suspicious Rs48,000 quarantined with freeze/cooldown (settlement and
early release refused, release after simulated-clock advance + review),
ledger/audit with chain verification, judge reset (demo passcode `2839`).

## Tests

- `node test-engine.js` — mock-engine invariants (KYC gate, exact load,
  own-bank lock, batch/idempotency replay, duplicate, amber-not-in-batch,
  black unsignable, revoke kills pending, hash chain, simulated labels).
- Headless Chromium screenshots: `preview-desktop.png`, `preview-mobile.png`.
- Full click-through was run against a stub `/api/*` server: all endpoints hit
  with idempotency keys, flow ends balance Rs0, mandate REVOKED, chain verified.
  Not yet run against the real Core backend (integration step).
