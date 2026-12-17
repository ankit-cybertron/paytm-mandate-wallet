// Paytm Mandate Wallet Worker. SIMULATED money only — no real keys/money.
// One Worker serves the site (web/ via ASSETS binding, site is primary;
// the 2-page PDF is an export/print view of the site design) + /api/*.
// State: one Durable Object per household when the HOUSEHOLD binding is
// present; otherwise an in-memory fallback (local dev / tests, single
// household demo). All money logic lives in ../../core (pure).
import * as C from '../../core/index.js';
import { parseBillText } from './billParser.js';
import { isIntegrationRoute, handleIntegrationRequest } from './integrations/index.js';
import { isRbacRoute, rbacOp, authorizeCore, seedRegistry, memoryRegistryForTests } from './rbac.js';

export const DEFAULT_JUDGE_PASSCODE = '2839'; // demo only; override JUDGE_RESET_PASSCODE secret
const json = (status, payload) => new Response(JSON.stringify(payload), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, idempotency-key, x-actor-id, authorization',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  },
});
const okRes = (status, data) => json(status, { ok: true, data });
const errRes = (status, code, message, data) => json(status, { ok: false, error: { code, message }, ...(data ? { data } : {}) });

// ---------- API core (transport-independent, unit-testable) ----------
// holder: { state, proposeHits: number[] } — mutated in place by caller persistence.
export function processApi(holder, { method, path, query = {}, body = {}, headers = {}, env = {}, now = Date.now(), session = null }) {
  // Demo accounts are preset KYC-complete: no demo KYC flow needed. Real
  // signups still go through email/PAN/bank/face before loading unlocks.
  if (session?.demo_kyc_preset && holder.state.kyc_state !== 'VERIFIED') {
    holder.state = C.simulateKyc(holder.state, { now, own_bank_id: holder.state.own_bank_id || 'own-bank' }).state;
  }
  const actor = headers['x-actor-id'] ?? body.actor_id;
  const cmd = { ...body, ...(actor ? { actor_id: actor } : {}), now };
  const mutating = (fn) => {
    const r = C.executeIdempotent(holder.state, headers['idempotency-key'], { method, path, body }, (s) => fn(s));
    holder.state = r.state;
    return r.ok ? okRes(r.status ?? 200, { ...r.data, ...(r.replayed ? { replayed: true } : {}) })
      : errRes(r.status ?? 422, r.error.code, r.error.message, r.data);
  };

  if (method === 'GET' && path === '/api/health') {
    return okRes(200, {
      service: 'paytm-mandate-wallet', simulated: true, label: 'SIMULATED',
      site: 'web/ static via ASSETS binding (site primary; 2-page PDF is a site-design export/print view)',
      household_id: holder.state.household_id,
    });
  }
  if (method === 'GET' && path === '/api/state') return okRes(200, C.publicState(holder.state));
  if (method === 'GET' && path === '/api/merchant') {
    const pub = C.publicState(holder.state);
    return okRes(200, { merchant: pub.merchant, simulated: true, label: 'SIMULATED' });
  }
  if (method === 'GET' && path === '/api/ledger') {
    return okRes(200, {
      household_id: holder.state.household_id, balance_paise: C.balancePaise(holder.state),
      events: holder.state.ledger, receipts: holder.state.receipts,
      merchant: C.merchantSummary(holder.state),
      chain: C.verifyChains(holder.state), simulated: true,
    });
  }
  if (method !== 'POST') return errRes(404, 'NOT_FOUND', `No route ${method} ${path}`);

  switch (path) {
    case '/api/kyc/simulate': return mutating((s) => C.simulateKyc(s, cmd));
    case '/api/mandate': return mutating((s) => C.createMandate(s, cmd));
    case '/api/mandate/revoke': return mutating((s) => C.revokeMandate(s, cmd));
    case '/api/beneficiary/invite': return mutating((s) => C.inviteBeneficiary(s, cmd));
    case '/api/beneficiary/consent': return mutating((s) => C.consentBeneficiary(s, cmd));
    case '/api/beneficiary/revoke': return mutating((s) => C.revokeBeneficiary(s, cmd));
    case '/api/load': return mutating((s) => C.loadPurse(s, cmd));
    case '/api/exit': return mutating((s) => C.exitHousehold(s, cmd));
    // Merchant side (19 Dec demo, SIMULATED): receipts, own-verified-bank
    // settlement, freeze/quarantine cooldown, dispute/double-charge.
    case '/api/merchant/onboard': return mutating((s) => C.onboardMerchant(s, cmd));
    case '/api/merchant/txn': return mutating((s) => C.recordMerchantTxn(s, cmd));
    case '/api/merchant/dispute': return mutating((s) => C.disputeMerchantTxn(s, cmd));
    case '/api/merchant/dispute/resolve': return mutating((s) => C.resolveMerchantDispute(s, cmd));
    case '/api/merchant/settle': return mutating((s) => C.settleMerchant(s, cmd));
    case '/api/merchant/clock/advance': return mutating((s) => C.advanceMerchantDemoClock(s, cmd));
    case '/api/merchant/quarantine/release': return mutating((s) => C.releaseMerchantQuarantine(s, cmd));
    case '/api/bills/gate': return mutating((s) => C.gateProposal(s, cmd));
    case '/api/sign/batch': return mutating((s) => C.signBatch(s, cmd));
    case '/api/sign/single': return mutating((s) => C.signSingle(s, cmd));
    case '/api/sign/prepare': { // read-like helper, no mutation, no idempotency key needed
      const r = C.prepareSigning(holder.state, cmd);
      return r.ok ? okRes(200, r.data) : errRes(r.status, r.error.code, r.error.message);
    }
    case '/api/bills/propose': {
      // Simple rate limit: N proposes / rolling minute / household.
      const limit = parseInt(env.PROPOSE_RATE_LIMIT_PER_MIN ?? '30', 10) || 30;
      holder.proposeHits = (holder.proposeHits ?? []).filter((t) => now - t < 60_000);
      if (holder.proposeHits.length >= limit) return errRes(429, 'RATE_LIMITED', 'Too many bill proposals; wait a minute.');
      holder.proposeHits.push(now);
      if (typeof body.bill_text === 'string' && body.bill_text.length > 20_000) {
        return errRes(413, 'BILL_TOO_LARGE', 'bill_text exceeds 20000 characters.');
      }
      return mutating((s) => {
        // Structured proposal (AI agent) or untrusted bill_text (fallback parser).
        const structured = body.proposal ?? (body.biller_id ? body : null);
        if (structured) {
          const signals = { ...(structured.signals ?? {}) };
          if (body.claimed_biller_id && structured.biller_id && body.claimed_biller_id !== structured.biller_id) signals.biller_mismatch = true;
          if ((structured.confidence ?? 1) < 0.6) {
            return { ok: true, state: s, status: 200, data: { verdict: 'MANUAL_REVIEW', reasons: ['LOW_CONFIDENCE'], simulated: true } };
          }
          return C.proposeBill(s, { ...structured, signals, actor_id: actor ?? structured.actor_id ?? 'ai-proposer', now });
        }
        if (typeof body.bill_text !== 'string' || !body.bill_text.trim()) {
          return { ok: false, state: s, status: 422, error: { code: 'INVALID_PROPOSAL', message: 'Send bill_text (untrusted) or a structured proposal.' } };
        }
        // One bill, or several ';'-separated bills in one text (site demo).
        const segments = body.bill_text.split(';').map((x) => x.trim()).filter(Boolean);
        let state = s; const proposals = [];
        for (const segment of segments) {
          const parsed = parseBillText(segment, { mandateBillers: state.mandate.billers, now });
          if (parsed.manual_review) {
            return { ok: true, state: s, status: 200, data: { verdict: 'MANUAL_REVIEW', reasons: parsed.reasons, signals: parsed.signals, source: parsed.source, simulated: true } };
          }
          if (body.claimed_biller_id && body.claimed_biller_id !== parsed.proposal.biller_id) parsed.proposal.signals.biller_mismatch = true;
          const r = C.proposeBill(state, { ...parsed.proposal, actor_id: actor ?? 'ai-proposer', now });
          if (!r.ok) return r;
          state = r.state; proposals.push(r.data.proposal);
        }
        return { ok: true, state, status: 201, data: { proposal: proposals[0], proposals, simulated: true } };
      });
    }
    case '/api/judge/reset': {
      if (!headers['idempotency-key']) return errRes(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header required on mutating calls.');
      const expected = String(env.JUDGE_RESET_PASSCODE ?? DEFAULT_JUDGE_PASSCODE);
      if (String(body.passcode ?? '') !== expected) return errRes(403, 'BAD_PASSCODE', 'Wrong judge reset passcode.');
      const mode = body.seed_mode === 'ready' ? 'ready' : 'fresh';
      holder.state = C.seedDemoState({ mode, now, household_id: holder.state.household_id });
      holder.proposeHits = [];
      return okRes(200, { reset: true, seed_mode: mode, ...C.publicState(holder.state) });
    }
    default: return errRes(404, 'NOT_FOUND', `No route POST ${path}`);
  }
}

// ---------- Durable Object: one per household ----------
export class HouseholdDO {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.holder = null; }
  async load(householdId) {
    if (!this.holder) {
      const saved = await this.ctx.storage.get('household');
      this.holder = { state: saved ?? C.seedDemoState({ mode: 'fresh', now: Date.now(), household_id: householdId }), proposeHits: [] };
    }
    return this.holder;
  }
  async fetch(request) {
    const envReq = await request.json();
    if (envReq.rbac) { // registry instance: accounts, sessions, RBAC audit
      const reg = (await this.ctx.storage.get('rbac')) ?? seedRegistry();
      const out = envReq.rbac === 'authorize'
        ? await authorizeCore(reg, envReq)
        : await rbacOp(reg, envReq);
      await this.ctx.storage.put('rbac', reg);
      return json(out.status ?? 200, out.body ?? out);
    }
    const holder = await this.load(envReq.household_id);
    const res = processApi(holder, { ...envReq, env: this.env });
    await this.ctx.storage.put('household', holder.state);
    return res;
  }
}

// ---------- static site serving (web/ is primary) ----------
const ASSET_LIKE = /\.[a-z0-9]{2,5}$/i;
export async function serveStatic(request, env) {
  const url = new URL(request.url);
  if (!env?.ASSETS) {
    return new Response(
      'Mandate Wallet site assets are not bound in this environment.\n'
      + 'Configure the ASSETS binding to web/ (see worker/wrangler.toml). API is at /api/health. SIMULATED demo.\n',
      { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } },
    );
  }
  let res = await env.ASSETS.fetch(request);
  // SPA fallback: extensionless GET routes (/, /export, /pitch, print view…)
  // serve the site shell so visual evaluators land on the design, while
  // missing asset-like files (.js/.css/.pdf/.png) stay honest 404s.
  if (res.status === 404 && request.method === 'GET' && !ASSET_LIKE.test(url.pathname)) {
    res = await env.ASSETS.fetch(new Request(new URL('/', url), { headers: request.headers }));
  }
  const headers = new Headers(res.headers);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'same-origin');
  const isHtml = (headers.get('content-type') ?? '').includes('text/html') || url.pathname === '/';
  headers.set('cache-control', isHtml ? 'no-cache' : 'public, max-age=3600');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// ---------- entry ----------
const memoryHolders = new Map(); // fallback when no DO binding (local/tests)
function memoryHolder(householdId) {
  if (!memoryHolders.has(householdId)) {
    memoryHolders.set(householdId, { state: C.seedDemoState({ mode: 'fresh', now: Date.now(), household_id: householdId }), proposeHits: [] });
  }
  return memoryHolders.get(householdId);
}
export function __resetMemoryForTests() { memoryHolders.clear(); }

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return json(204, { ok: true });
    if (!url.pathname.startsWith('/api/')) return serveStatic(request, env);
    // Real-integration adapters (OTP/KYC/face/bank/payments/AI/status):
    // async provider calls, handled outside the household DO.
    if (isIntegrationRoute(url.pathname)) return handleIntegrationRequest(request, env);

    let body = {};
    if (request.method === 'POST') {
      const text = await request.text();
      if (text) {
        try { body = JSON.parse(text); } catch { return errRes(400, 'INVALID_JSON', 'Request body must be JSON.'); }
      }
    }
    const query = Object.fromEntries(url.searchParams);
    const authToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || null;
    const rbacCall = async (payload) => {
      if (env.HOUSEHOLD) {
        const stub = env.HOUSEHOLD.get(env.HOUSEHOLD.idFromName('__rbac__'));
        const r = await stub.fetch(new Request('https://rbac-do/internal', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ rbac: payload.rbac, method: request.method, path: url.pathname, body, query, authToken, now: Date.now() }),
        }));
        return r;
      }
      const reg = memoryRegistryForTests();
      const out = payload.rbac === 'authorize'
        ? await authorizeCore(reg, { method: request.method, path: url.pathname, authToken })
        : await rbacOp(reg, { method: request.method, path: url.pathname, body, query, authToken });
      return json(out.status ?? 200, out.body ?? out);
    };
    if (isRbacRoute(url.pathname)) return rbacCall({ rbac: 'op' });
    let session = null;
    if (url.pathname !== '/api/health' && url.pathname !== '/api/judge/reset') {
      const authRes = await rbacCall({ rbac: 'authorize' });
      const authJson = await authRes.clone().json().catch(() => null);
      if (authJson && authJson.error) return json(authJson.error.status, authJson.error.body);
      session = authJson?.session || null;
    }
    // Spouse shares the primary's household workspace/state, not a copy.
    const ownerEmail = session?.shared_with || session?.email;
    const householdFor = (email) => { let h = 0; for (const c of email) h = ((h * 31) + c.charCodeAt(0)) >>> 0;
      return 'household-' + h.toString(36) + '-' + email.replace(/[^a-z0-9]+/g, '-').slice(0, 28); };
    const householdId = ownerEmail ? householdFor(ownerEmail)
      : (body.household_id ?? query.household_id ?? 'household-demo-1');
    const envelope = {
      method: request.method, path: url.pathname, query, body, household_id: householdId,
      headers: {
        'idempotency-key': request.headers.get('idempotency-key') ?? undefined,
        'x-actor-id': request.headers.get('x-actor-id') ?? undefined,
      },
      now: Date.now(), session,
    };
    if (env.HOUSEHOLD) {
      const stub = env.HOUSEHOLD.get(env.HOUSEHOLD.idFromName(householdId));
      return stub.fetch(new Request('https://household-do/internal', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(envelope),
      }));
    }
    return processApi(memoryHolder(householdId), { ...envelope, env });
  },
};
