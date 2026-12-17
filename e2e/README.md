# e2e — Release smoke checks

SIMULATED demo only. `smoke.mjs` is dependency-free (Node ≥ 18) and
read-only: it never sends a mutating request.

```bash
node e2e/smoke.mjs                                   # local deliverables
BASE_URL=http://localhost:8787 node e2e/smoke.mjs    # + served page/API
BASE_URL=<origin> SMOKE_SKIP_API=1 node e2e/smoke.mjs  # frontend-only build
```

Checks: pitch PDF present and under 2 MB, release docs present; with
`BASE_URL`, the served page returns 200, names Mandate Wallet, is labelled
SIMULATED, its local JS/CSS assets serve, and `GET /api/ledger` matches
the contract shape `{ ok: boolean, ... }`. Read-more placeholders in the
served page raise a warning, not a failure. Exit 0 = pass, 1 = failure.

Env: `BASE_URL`, `SMOKE_PATH` (default `/`), `SMOKE_SKIP_API`,
`SMOKE_HOUSEHOLD` (default `demo`), `SMOKE_TIMEOUT_MS` (default 10000).


## Browser pipeline

`browser-pipeline.mjs` drives headless Chromium over CDP (no npm deps; uses a
Playwright-cache Chromium or `CHROME_BIN`). It creates one unique simulated
identity and checks auth guard, signup errors, email fallback, KYC, mandate
gating/signing, merchant early-release/totals, settings validation,
notifications, banner/stats and phone-width overflow:

```bash
PORT=8787 node worker/dev-server.mjs &
BASE_URL=http://127.0.0.1:8787 node e2e/browser-pipeline.mjs
BASE_URL=https://paytm-mandate-wallet.ankit-cybertron.workers.dev node e2e/browser-pipeline.mjs
```
