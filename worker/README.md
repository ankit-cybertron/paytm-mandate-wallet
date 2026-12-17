# Worker — site + API (SIMULATED money only, no deploy without approval)

One Worker serves the pitch site (`../web/`, primary — the 2-page PDF is an
export/print view of the site design) and `/api/*` backed by the real core
gates/ledger (not mock). State: Durable Object per household on Cloudflare
(`HouseholdDO`, SQLite class in `wrangler.toml`); in-memory fallback locally.

## Run live locally (site + real API)

```bash
cd paytm-mandate-wallet-live
node worker/dev-server.mjs            # PORT env, default 8787
# site:  http://127.0.0.1:8787/       (/export etc. SPA-fallback to shell)
# API:   curl http://127.0.0.1:8787/api/health
```

Cloudflare (after approval): `wrangler dev` / `wrangler deploy` with
`worker/wrangler.toml` (ASSETS → `../web`, `run_worker_first = ["/api/*"]`,
SPA `not_found_handling`). Set `JUDGE_RESET_PASSCODE` as a secret before any
public deploy; unset it defaults to the demo code **`2839`**.

Static rules: extensionless GET routes serve the site shell; missing
asset-like files (`.js`, `.css`, `.pdf`, …) are honest 404s — never HTML
masquerading as a PDF. HTML is `no-cache`, other assets `max-age=3600`,
API is `no-store` JSON `{ ok, data?, error?: { code, message } }`.

## API (contract §6)

All mutating calls require `Idempotency-Key` (same key+body replays,
different body 409). Actor via `x-actor-id` header or `actor_id` body field
(default primary `primary-demo`; pass a beneficiary id to prove I9 refusals).
Household via `household_id` body/query, default `household-demo-1`.

| Route | Notes |
|---|---|
| `GET /api/health`, `GET /api/state`, `GET /api/ledger` | ledger includes events, receipts, `chain: verifyChains()` |
| `POST /api/kyc/simulate` | `{complete:false}` → `KYC_INCOMPLETE` |
| `POST /api/mandate` / `/api/mandate/revoke` | named billers + caps; revoke kills pending |
| `POST /api/beneficiary/invite\|consent\|revoke` | parent → `PARENT_EXCLUDED` |
| `POST /api/load` | `{amount_paise, source_bank_id:"own-bank", exact_need_paise?}` |
| `POST /api/bills/propose` | `{bill_text}` untrusted (deterministic `FALLBACK_SIMULATED` parser; `;`-separated multi-bill supported) or `{proposal:{…}}` structured; unclear/low-confidence → `MANUAL_REVIEW`; rate-limited 30/min (`PROPOSE_RATE_LIMIT_PER_MIN`) |
| `POST /api/bills/gate` | `{proposal_id}` → verdict + reasons + receipt |
| `POST /api/sign/prepare` | read-like helper: signing payload + canonical string |
| `POST /api/sign/batch` | GREEN only; `{proposal_ids[], signatures[]}` signature objects |
| `POST /api/sign/single` | separate AMBER (or GREEN) sign |
| `POST /api/exit` | returns balance; `PENDING_EXISTS` if pending |
| `POST /api/judge/reset` | `{passcode:"2839", seed_mode:"fresh"\|"ready"}` (default fresh = full demo script) |

Signature (simulated): `POST /api/sign/prepare` → payload
`{signer_id,biller_id,amount_paise,bill_id,expiry}`; send back
`{...payload, sig: sha256hex("MW1|signer_id|biller_id|amount_paise|bill_id|expiry")}`.
String signatures are refused — the binding is checked server-side.

Tests: `node --test` in this folder (full live journey, static serving,
rate limit, idempotency). Core tests: `node --test` in `../core`.
