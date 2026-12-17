# Deploy checklist — Paytm Mandate Wallet (Release)

**SIMULATED demo.** No real money, KYC, BBPS or payment keys at any step.
Nothing in this list authorises a deploy by itself: hosting and any public
GitHub push need **Ankit's explicit approval** first (contract §9–10).
No secrets in the repo, ever.

## Approval gates (before anything leaves the machine)

- [ ] Ankit approves the contract and gives build go-ahead
- [ ] Ankit approves Cloudflare hosting for the demo
- [ ] Ankit approves GitHub public (after secrets check), or keeps it private
- [ ] Ankit decides: real AI with labelled fallback, or simulated only
- [ ] Exact pitch PDF / demo video / prototype approved by Ankit
- [ ] Read-more links filled (Demo / Prototype / GitHub) — no placeholders
      in the submitted PDF; rebuild via `docs/build_pitch_pdf.py`

## Pre-deploy verification

- [ ] Clean checkout: `node e2e/smoke.mjs` passes
- [ ] Core invariant + table tests pass; Red team attack/property suites pass
- [ ] AI eval set: zero wrong acceptances (incl. injection attempts)
- [ ] `wrangler.toml` copied from `docs/wrangler.toml.template`, paths and
      Durable Object class confirmed by Core, reviewed by Lead
- [ ] Secrets only via `wrangler secret put` (AI key if approved, judge
      reset passcode); grep repo + history for keys/tokens before any push
- [ ] Every screen and receipt labelled SIMULATED; fallback labelled
      `FALLBACK_SIMULATED` when used
- [ ] Pitch PDF: 2 pages, under 2 MB, previews visually checked
      (`docs/preview/pitch-1.png`, `pitch-2.png`)
- [ ] Demo script rehearsed: house/purse → KYC gate → mandate →
      beneficiary (parents excluded shown) → exact ₹2,839 load → GREEN
      batch sign → duplicate BLOCK → AMBER separate sign → BLACK refused →
      liability receipt → revoke → merchant onboard (own verified bank) →
      merchant receipts → duplicate charge blocked → double-charge dispute
      refund → settlement only own bank → suspicious quarantine/freeze →
      cooldown + review release → ledger chain verify
      (detail: `docs/MERCHANT_DEMO.md`)

## Deploy (only after the gates above)

- [ ] `npx wrangler dev` locally first; offline fallback verified
      (labelled AI fallback covers no-network)
- [ ] `BASE_URL=http://localhost:8787 node e2e/smoke.mjs` passes
- [ ] `npx wrangler deploy` (named owner runs it; record URL + time IST)
- [ ] `BASE_URL=<deployed origin> node e2e/smoke.mjs` passes on the live URL
- [ ] Judge reset verified with passcode; seed state restored
- [ ] Fill pitch Read-more with the live Demo / Prototype / GitHub URLs,
      rebuild PDF, re-check previews and link annotations
- [ ] Close inactive browser tabs after verification

## Fallbacks

- [ ] Recorded demo video ready if venue network/hosting fails
- [ ] Local `wrangler dev` demo runnable offline on the presenting laptop
- [ ] Printed pitch PDF copy in hand

## Not done by Release

Drive upload, GitHub push, devSemble submission and the Paytm Task ₹10
screenshot happen only on Ankit's instruction (submission and screenshot
are his own steps).
