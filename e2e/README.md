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
