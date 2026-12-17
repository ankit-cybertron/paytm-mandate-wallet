#!/usr/bin/env node
/**
 * Paytm Mandate Wallet — e2e smoke check (no dependencies, Node >= 18).
 *
 * SIMULATED demo only. This script is read-only: it never sends a mutating
 * request, so it cannot move (simulated) money or disturb a judge session.
 *
 * Usage:
 *   node e2e/smoke.mjs                      # local deliverables only
 *   BASE_URL=https://<host> node e2e/smoke.mjs
 *   BASE_URL=http://localhost:8787 node e2e/smoke.mjs
 *
 * Env:
 *   BASE_URL        Served site+API origin. Unset = skip network checks.
 *   SMOKE_PATH      Page path to fetch (default "/").
 *   SMOKE_SKIP_API  "1" = skip the /api/ledger contract check
 *                   (e.g. frontend-only mock build before Core lands).
 *   SMOKE_HOUSEHOLD household_id for the ledger check (default "demo").
 *   SMOKE_TIMEOUT_MS per-request timeout (default 10000).
 *
 * Exit code: 0 = all required checks passed, 1 = a required check failed.
 * Warnings (e.g. read-more placeholders still present) do not fail the run.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = (process.env.BASE_URL || "").replace(/\/+$/, "");
const pagePath = process.env.SMOKE_PATH || "/";
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS || 10000);

let failures = 0;
let warnings = 0;
const pass = (name, detail = "") => console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
const fail = (name, detail = "") => { failures++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); };
const warn = (name, detail = "") => { warnings++; console.log(`WARN  ${name}${detail ? " — " + detail : ""}`); };
const skip = (name, detail = "") => console.log(`SKIP  ${name}${detail ? " — " + detail : ""}`);

async function get(path) {
  const started = Date.now();
  const res = await fetch(base + path, {
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "text/html,application/json" },
  });
  const body = await res.text();
  return { res, body, ms: Date.now() - started };
}

// --- Local deliverables (always checked, no network) ---
const pdf = join(root, "docs", "Paytm_Mandate_Wallet_Pitch_2026-12-17.pdf");
if (existsSync(pdf)) {
  const kb = Math.round(statSync(pdf).size / 1024);
  if (statSync(pdf).size < 2 * 1024 * 1024) pass("pitch PDF present and under 2 MB", `${kb} KB`);
  else fail("pitch PDF under 2 MB", `${kb} KB`);
} else {
  fail("pitch PDF present", "docs/Paytm_Mandate_Wallet_Pitch_2026-12-17.pdf missing");
}
for (const f of ["docs/README.md", "docs/DEPLOY_CHECKLIST.md", "docs/wrangler.toml.template"]) {
  if (existsSync(join(root, f))) pass(`local file ${f}`);
  else fail(`local file ${f}`, "missing");
}

// --- Served checks (only when BASE_URL is given) ---
if (!base) {
  skip("served page + API", "BASE_URL not set; set it to the deployed/local origin to enable");
} else {
  console.log(`\nChecking ${base} (simulated demo, read-only)\n`);
  try {
    const { res, body, ms } = await get(pagePath);
    if (res.ok) pass(`GET ${pagePath}`, `${res.status} in ${ms} ms`);
    else fail(`GET ${pagePath}`, `status ${res.status}`);
    if (/mandate wallet/i.test(body)) pass("page names Mandate Wallet");
    else fail("page names Mandate Wallet", "not found in served HTML");
    if (/simulated/i.test(body)) pass("page is labelled SIMULATED");
    else fail("page is labelled SIMULATED", "contract: every screen labelled simulated");
    if (/merchant/i.test(body) && /own verified bank/i.test(body) && /quarantin/i.test(body))
      pass("merchant side present (receipts, own-bank settlement, quarantine)");
    else fail("merchant side present", "merchant receipts/own-bank/quarantine copy not found");
    if (/LINK TO BE FILLED|to be filled at integration/i.test(body))
      warn("read-more placeholders", "still present in served page; fill Demo/Prototype/GitHub at integration");
    else pass("no read-more placeholders in served page");
    // Any script/style the page references should also serve (catches bad asset paths).
    const assets = [...body.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
    for (const asset of [...new Set(assets)].slice(0, 10)) {
      try {
        const a = await get(asset);
        if (a.res.ok) pass(`GET ${asset}`, `${a.res.status}`);
        else fail(`GET ${asset}`, `status ${a.res.status}`);
      } catch (e) {
        fail(`GET ${asset}`, e.message);
      }
    }
    if (assets.length === 0) skip("page assets", "no local .js/.css references found");
  } catch (e) {
    fail(`GET ${pagePath}`, e.message);
  }

  if (process.env.SMOKE_SKIP_API === "1") {
    skip("GET /api/ledger", "SMOKE_SKIP_API=1");
  } else {
    const hh = encodeURIComponent(process.env.SMOKE_HOUSEHOLD || "demo");
    try {
      const { res, body, ms } = await get(`/api/ledger?household_id=${hh}`);
      let json = null;
      try { json = JSON.parse(body); } catch { /* handled below */ }
      if (res.ok && json && typeof json.ok === "boolean")
        pass("GET /api/ledger contract shape", `{ ok: ${json.ok} } in ${ms} ms`);
      else
        fail("GET /api/ledger contract shape",
          `status ${res.status}, body starts: ${body.slice(0, 80).replace(/\s+/g, " ")}`);
      if (json?.ok && json.data && !Array.isArray(json.data.events ?? json.data.receipts))
        warn("ledger payload", "ok=true but no events/receipts array found; check seed state");
    } catch (e) {
      fail("GET /api/ledger", e.message);
    }
  }
}

console.log(`\n${failures === 0 ? "SMOKE OK" : "SMOKE FAILED"}: ${failures} failure(s), ${warnings} warning(s)`);
process.exit(failures === 0 ? 0 : 1);
