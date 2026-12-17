# Deploy / GitHub push snapshot — Paytm Mandate Wallet

Prepared 17 Dec 2026 (~17:42 IST) for parent to execute in browser
(Cloudflare + GitHub, authorised by Ankit per parent handoff).
Nothing was deployed or pushed by the build lane.

**SIMULATED demo.** No real money, KYC, bank, biller or merchant.
Team Quantified Minds: Ankit Kumar Tiwari, Akshat Mishra, Shivansh Singh.
Hackathon: Paytm Build for India AI Hackathon, Gurugram, 19 Dec 2026.

## What this snapshot contains

Whole `paytm-mandate-wallet-live/` tree (2.7 MB) including the merchant
transactions lane added 17 Dec: merchant receipts, settlement only to the
merchant's own verified bank, suspicious freeze/quarantine with 24h
cooldown, dispute/double-charge, liability receipts on the same
hash-chained ledger as the personal purse. Site flow: personal steps
1–11, merchant steps 12–16, ledger/audit 17. Detail:
`docs/MERCHANT_DEMO.md`. Preview: `web/preview-merchant.png`
(freeze/quarantine panel after full click-through),
`web/preview-desktop.png` (hero with merchant teaser, backend connected).

Tarball: `../paytm-mandate-wallet-snapshot-2026-12-17.tar.gz`
(sibling of the project folder). `SHA256SUMS.txt` in this folder covers
every project file except this snapshot folder; verify with
`sha256sum -c snapshot-2026-12-17/SHA256SUMS.txt` from the project root.
Note: other lanes were active concurrently (pitch v2 files under
`docs/`); if files changed after the snapshot time, checksums for those
files will differ — re-snapshot before pushing if in doubt.

## Verification already done (17 Dec 2026)

- `core`: `node --test` — 25/25 pass (17 personal invariants + 8 merchant,
  incl. full merchant sequence and revised-bill AMBER fix).
- `worker`: `node --test` — 6/6 pass (incl. merchant API journey;
  previously failing personal journey now passes).
- `node web/test-engine.js` — PASS, 39 receipts, chain verified.
- Attack + property: 25/25 pass. AI bill-reader: 9/9 pass.
- Live click-through on `node worker/dev-server.mjs` (real `/api/*`):
  all 16 steps done, wrong-bank settlement refused
  (`SETTLEMENT_NOT_OWN_BANK`), own-bank settled ₹2,090, freeze/cooldown
  refusals, release after simulated-clock advance; backend ledger chain
  ok (37 events, 27 receipts, purse ₹0, merchant settled ₹2,090 /
  refunded ₹499 / available ₹48,000).
- `BASE_URL=http://127.0.0.1:8787 node e2e/smoke.mjs` — SMOKE OK
  (incl. merchant-side presence check).
- Secrets scan: no API-key/token/private-key patterns, no
  `.env`/`.pem`/`.key` files. Only documented demo passcode `2839`
  (judge reset, simulated) appears in code/docs.
- Clean-extract test of the tarball: see parent report / rerun below.

## GitHub push (parent, browser or git)

Suggested repo: `paytm-mandate-wallet`
Description: "Simulated hackathon demo: capped purse for named household
bills + merchant settlement quarantine. AI proposes, deterministic gates
dispose, you sign. Team Quantified Minds, Paytm Build for India AI
Hackathon, Gurugram, 19 Dec 2026."
Visibility: Ankit's call (public after secrets check above, or private).

Browser route: create repo, upload the **contents** of the project
folder (not the tarball itself). `.gitignore` already excludes
`node_modules/`, `.wrangler/`, stray `*.png`/`*.pdf`, with explicit
exceptions for `web/preview-*.png` (desktop/merchant/mobile) and the
pitch PDF, so previews travel with the repo.

Git route (from project root, identity = Ankit's GitHub account):

```bash
git init -b main
git add -A
git commit -m "Paytm Mandate Wallet: personal purse + merchant settlement quarantine (simulated demo, 19 Dec 2026)"
git remote add origin https://github.com/<ankit-github>/paytm-mandate-wallet.git
git push -u origin main
```

Do not commit `snapshot-2026-12-17/` tarball copies or `node_modules`.
The snapshot folder itself (this manifest + checksums) is safe to commit
or exclude — parent's choice; excluding keeps the public repo cleaner.

## Cloudflare deploy (parent, browser)

One Worker serves site + API. Config already in `worker/wrangler.toml`:
name `paytm-mandate-wallet`, main `src/index.js`, assets directory
`../web` (binding `ASSETS`, `run_worker_first = ["/api/*"]`), Durable
Object `HOUSEHOLD` / `HouseholdDO` with SQLite migration tag `v1`,
var `PROPOSE_RATE_LIMIT_PER_MIN=30`.

Option A — Workers Builds from GitHub: root directory `worker`,
build command: none (no dependencies), deploy command:
`npx wrangler deploy`.
Option B — local/terminal: `cd worker && npx wrangler deploy`
(after `wrangler login` as Ankit).

Optional secret before public deploy:
`wrangler secret put JUDGE_RESET_PASSCODE` (unset = documented demo
default `2839`, simulated only; site ledger note shows it for judges).

After deploy, verify (read-only):
`BASE_URL=https://<deployed-origin> node e2e/smoke.mjs`, then one manual
judge-reset + step-1 load refusal check, then close tabs.

## Known caveats for parent/Lead

- `contract/CONTRACT.md` §1.5 still calls merchant settlement quarantine
  roadmap/Q&A only; merchant lane is simulated-demo scope added 17 Dec.
  Contract addendum is Lead's to make (`docs/MERCHANT_DEMO.md` notes it).
- Pitch PDF Read-more links (Demo/Prototype/GitHub) are placeholders
  until live URLs exist; fill `READ_MORE` in `docs/build_pitch_pdf.py`,
  rebuild, re-check previews before devSemble submission.
- Local mirror receipts (29) vs backend receipts (27) in click-through:
  UI mirrors some refusal scenes locally; merchant buckets and chain
  validity agree on both sides. Backend is primary when connected.
- No real AI key anywhere; bill proposal uses structured proposal /
  labelled fallback parser. Real-AI decision remains Ankit's.
