// Paytm Mandate Wallet — pure deterministic core. SIMULATED money only.
// No network, no DB, no Date.now()/random: time and ids are injected by the
// caller (worker), defaults derive deterministically from state counters.
// Every command: (state, cmd) -> { ok, state: newState, data?, error?, status? }
// Input state is never mutated. Money is integer paise everywhere.
import { sha256Hex, canonicalJson, GENESIS_HASH } from './hash.js';

export const VERDICTS = ['GREEN', 'AMBER', 'BLOCKED_DUPLICATE', 'BLACK'];
export const GATE_REASONS = [
  'NAMED_BILLER_OK', 'WITHIN_CAP', 'AMOUNT_JUMP', 'NEW_BILLER', 'DUPLICATE_PERIOD',
  'ARREARS_UNCLEAR', 'REFUND_REDIRECT', 'BILLER_MISMATCH', 'INJECTION_SUSPECTED',
  'CAP_BREACH', 'MANDATE_INACTIVE',
];
export const DEFAULT_GUARDRAILS = Object.freeze({
  per_load_cap_paise: 500_000,      // ₹5,000
  daily_load_cap_paise: 750_000,    // ₹7,500 / IST day (GREEN load + AMBER load same demo day)
  monthly_load_cap_paise: 1_000_000,// ₹10,000 / IST month
  max_loads_per_day: 5,
  load_window_start_hour_ist: 0,    // mechanism enforced; default open all day
  load_window_end_hour_ist: 24,     // (tighten via config, e.g. 6..23)
  amount_jump_ratio_num: 3,         // AMBER if amount > expected * 3/2
  amount_jump_ratio_den: 2,
  signature_ttl_ms: 5 * 60 * 1000,
  merchant_cooldown_ms: 24 * 60 * 60 * 1000, // suspicious-txn quarantine cooldown (simulated clock)
  merchant_suspicious_multiple: 10,          // amount > typical * this = suspicious
});
const PARENT_RELATIONS = new Set(['parent', 'father', 'mother', 'dad', 'mom', 'maa', 'papa']);
const ALLOWED_RELATIONS = new Set(['spouse', 'partner', 'adult_co_resident', 'co_resident', 'co-resident']);
export const LIABILITY = Object.freeze({
  PAYTM: 'Inside mandate and gates cleared: Paytm bears liability (simulated). Statutory rights prevail.',
  USER: 'System warned and user approved separately: user bears liability (simulated). Statutory rights prevail.',
  MERCHANT: 'Biller/merchant lied: merchant bears liability; Paytm credits provisionally and recovers (simulated). Statutory rights prevail.',
  NONE: 'No debit occurred (simulated). Statutory rights prevail.',
  MERCHANT_QUARANTINE: 'Suspicious merchant transaction quarantined; no settlement until cooldown + review (simulated). Statutory rights prevail.',
});
export const MERCHANT_GATE_REASONS = [
  'MERCHANT_VERIFIED_BANK_OK', 'SETTLEMENT_NOT_OWN_BANK', 'DUPLICATE_CHARGE',
  'AMOUNT_ANOMALY', 'VELOCITY_BURST', 'SETTLEMENT_REDIRECT_ATTEMPT',
  'MERCHANT_FROZEN', 'COOLDOWN_ACTIVE', 'DISPUTE_HOLD', 'REFUND_TO_ORIGINAL_SOURCE',
];

// ---------- helpers ----------
const clone = (v) => JSON.parse(JSON.stringify(v));
const isPaise = (v) => Number.isInteger(v) && v > 0;
const isNonNegPaise = (v) => Number.isInteger(v) && v >= 0;
function nowOf(state, cmd) {
  let n = cmd?.now;
  if (typeof n === 'string') n = Date.parse(n);
  if (!Number.isFinite(n)) n = state.last_now ?? 0;
  return Math.trunc(n);
}
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const istDayKey = (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
export const istMonthKey = (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 7);
export const istHour = (ms) => new Date(ms + IST_OFFSET_MS).getUTCHours();
const iso = (ms) => new Date(ms).toISOString();

function ok(state, data, status = 200) { return { ok: true, state, data, status }; }
function fail(state, code, message, status = 422, data) {
  return { ok: false, state, error: { code, message }, status, ...(data ? { data } : {}) };
}
export function balancePaise(state) {
  return state.ledger.reduce((sum, e) => sum + (e.delta_paise || 0), 0);
}
// Merchant side (19 Dec demo): same append-only ledger + liability-receipt
// chain as the personal purse, separate buckets. Merchant events always
// carry delta_paise 0 so they can never move the household purse balance.
export function freshMerchant() {
  return {
    merchant_id: null, display_name: null, status: 'UNVERIFIED', // UNVERIFIED|ACTIVE|FROZEN
    kyc_state: 'UNVERIFIED', verified_bank_id: null, typical_txn_paise: null,
    transactions: {}, disputes: {}, settlements: {},
    freeze_until_ms: null, freeze_reasons: [], demo_clock_offset_ms: 0,
  };
}
function ensureMerchant(s) { // tolerate states saved before the merchant lane
  if (!s.merchant) s.merchant = freshMerchant();
  s.counters = { mandate: 0, beneficiary: 0, proposal: 0, merchant_txn: 0, merchant_dispute: 0, merchant_settlement: 0, ...(s.counters ?? {}) };
  return s.merchant;
}
export function merchantSummary(state) {
  const m = state.merchant ?? freshMerchant();
  const buckets = { available_paise: 0, quarantined_paise: 0, disputed_paise: 0, settled_paise: 0, refunded_paise: 0, gross_paise: 0 };
  for (const t of Object.values(m.transactions)) {
    buckets.gross_paise += t.amount_paise;
    if (t.state === 'RECEIVED') buckets.available_paise += t.amount_paise;
    else if (t.state === 'QUARANTINED') buckets.quarantined_paise += t.amount_paise;
    else if (t.state === 'DISPUTED') buckets.disputed_paise += t.amount_paise;
    else if (t.state === 'SETTLED') buckets.settled_paise += t.amount_paise;
    else if (t.state === 'REFUNDED') buckets.refunded_paise += t.amount_paise;
  }
  return {
    merchant_id: m.merchant_id, display_name: m.display_name, status: m.status,
    kyc_state: m.kyc_state, verified_bank_id: m.verified_bank_id,
    freeze_until: m.freeze_until_ms ? iso(m.freeze_until_ms) : null,
    freeze_reasons: m.freeze_reasons, demo_clock_offset_ms: m.demo_clock_offset_ms,
    ...buckets, simulated: true, label: 'SIMULATED',
  };
}
const merchantNow = (s, now) => now + (ensureMerchant(s).demo_clock_offset_ms || 0);
function appendEvent(s, now, type, fields = {}) {
  const prev = s.ledger.length ? s.ledger[s.ledger.length - 1].hash : GENESIS_HASH;
  const ev = {
    seq: s.ledger.length + 1, type, household_id: s.household_id, at: iso(now),
    delta_paise: 0, simulated: true, ...fields, prev_hash: prev,
  };
  ev.balance_after_paise = balancePaise(s) + ev.delta_paise;
  ev.hash = sha256Hex(canonicalJson(ev));
  s.ledger.push(ev);
  return ev;
}
function appendReceipt(s, now, fields) {
  // prev_receipt_hash unique per household by construction (single chain head).
  const prev = s.receipts.length ? s.receipts[s.receipts.length - 1].receipt_hash : GENESIS_HASH;
  const r = {
    receipt_id: `receipt_${s.receipts.length + 1}`,
    seq: s.receipts.length + 1, household_id: s.household_id, at: iso(now),
    simulated: true, label: 'SIMULATED', ...fields, prev_receipt_hash: prev,
  };
  r.receipt_hash = sha256Hex(canonicalJson(r));
  s.receipts.push(r);
  return r;
}
const isPrimary = (s, cmd) => (cmd.actor_id ?? s.primary_id) === s.primary_id;
const mandateBiller = (s, billerId) => s.mandate.billers.find((b) => b.biller_id === billerId);
const paidKey = (s, p) => [s.household_id, p.biller_id, p.period, p.bill_id].join('|');
function paidThisMonthPaise(s, now) {
  return s.ledger.filter((e) => e.type === 'PAYMENT' && istMonthKey(Date.parse(e.at)) === istMonthKey(now))
    .reduce((sum, e) => sum - e.delta_paise, 0);
}
function loadsIn(s, now, keyFn) {
  return s.ledger.filter((e) => e.type === 'LOAD' && keyFn(Date.parse(e.at)) === keyFn(now));
}

// ---------- state ----------
export function createHousehold(cmd = {}) {
  return {
    household_id: cmd.household_id ?? 'household-demo-1',
    primary_id: cmd.primary_id ?? 'primary-demo',
    own_bank_id: cmd.own_bank_id ?? null,
    kyc_state: 'UNVERIFIED',
    mandate: { mandate_id: null, state: 'NONE', billers: [], monthly_cap_paise: 0 },
    beneficiaries: {},
    proposals: {},
    paid_bills: {},            // unique (household,biller,period,bill) -> receipt_id
    excluded_parent_count: 0,
    ledger: [],
    receipts: [],
    idempotency: {},
    counters: { mandate: 0, beneficiary: 0, proposal: 0, merchant_txn: 0, merchant_dispute: 0, merchant_settlement: 0 },
    merchant: freshMerchant(),
    config: { ...DEFAULT_GUARDRAILS, ...(cmd.config ?? {}) },
    last_now: 0,
    simulated: true,
  };
}

export function seedDemoState({ mode = 'fresh', now = 0, household_id } = {}) {
  let s = createHousehold({ household_id: household_id ?? 'household-demo-1', primary_id: 'primary-demo', own_bank_id: 'own-bank' });
  if (mode === 'ready') {
    s = simulateKyc(s, { now, own_bank_id: 'own-bank' }).state;
    s = createMandate(s, {
      now, monthly_cap_paise: 750_000,
      billers: [
        { biller_id: 'electricity', display_name: 'Electricity (simulated)', cap_paise: 350_000, expected_paise: 124_000 },
        { biller_id: 'broadband', display_name: 'Broadband (simulated)', cap_paise: 120_000, expected_paise: 99_900 },
        { biller_id: 'water', display_name: 'Water (simulated)', cap_paise: 90_000, expected_paise: 60_000 },
      ],
    }).state;
  }
  return s;
}

export function publicState(state) {
  const s = clone(state);
  delete s.idempotency;
  return {
    household_id: s.household_id, primary_id: s.primary_id, own_bank_id: s.own_bank_id,
    kyc_state: s.kyc_state, mandate: s.mandate, balance_paise: balancePaise(state),
    beneficiaries: Object.values(s.beneficiaries), proposals: Object.values(s.proposals),
    excluded_parent_count: s.excluded_parent_count,
    merchant: { ...merchantSummary(state), transactions: Object.values(s.merchant?.transactions ?? {}), disputes: Object.values(s.merchant?.disputes ?? {}) },
    simulated: true, label: 'SIMULATED',
  };
}

// ---------- KYC / mandate ----------
export function simulateKyc(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (s.kyc_state === 'SUSPENDED') return fail(s, 'KYC_SUSPENDED', 'KYC suspended; loading blocked.', 403);
  if (cmd.complete === false || cmd.documents_complete === false) {
    s.kyc_state = 'KYC_PENDING';
    appendEvent(s, now, 'KYC_PENDING', {});
    return fail(s, 'KYC_INCOMPLETE', 'Simulated full KYC incomplete.', 422, { kyc_state: s.kyc_state });
  }
  s.kyc_state = 'VERIFIED';
  if (cmd.own_bank_id) s.own_bank_id = cmd.own_bank_id;
  appendEvent(s, now, 'KYC_VERIFIED', {});
  return ok(s, { household_id: s.household_id, kyc_state: 'VERIFIED', simulated: true });
}
export function suspendKyc(state, cmd = {}) { // internal/risk hook, not a public API route
  const s = clone(state); const now = nowOf(s, cmd);
  s.kyc_state = 'SUSPENDED'; appendEvent(s, now, 'KYC_SUSPENDED', {});
  return ok(s, { kyc_state: 'SUSPENDED' });
}

export function createMandate(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (!isPrimary(s, cmd)) return fail(s, 'NOT_PRIMARY', 'Only the primary can create a mandate.', 403);
  if (s.kyc_state !== 'VERIFIED') return fail(s, 'KYC_REQUIRED', 'Full KYC (simulated VERIFIED) required before mandate/load.', 403);
  if (s.mandate.state === 'ACTIVE') return fail(s, 'MANDATE_EXISTS', 'An active mandate already exists; revoke it first.', 409);
  const billers = cmd.billers;
  if (!Array.isArray(billers) || billers.length === 0) return fail(s, 'INVALID_BILLER', 'Name at least one biller.');
  const seen = new Set();
  for (const b of billers) {
    if (!b?.biller_id || typeof b.biller_id !== 'string' || !isPaise(b.cap_paise) || seen.has(b.biller_id)
      || (b.expected_paise !== undefined && !isPaise(b.expected_paise))) {
      return fail(s, 'INVALID_BILLER', 'Each biller needs a unique biller_id and positive integer cap_paise.');
    }
    seen.add(b.biller_id);
  }
  if (!isPaise(cmd.monthly_cap_paise)) return fail(s, 'INVALID_CAP', 'monthly_cap_paise must be a positive integer (paise).');
  if (cmd.own_bank_id) s.own_bank_id = cmd.own_bank_id;
  s.counters.mandate += 1;
  s.mandate = {
    mandate_id: cmd.mandate_id ?? `mandate-demo-${s.counters.mandate}`, state: 'ACTIVE',
    billers: billers.map((b) => ({ biller_id: b.biller_id, display_name: b.display_name ?? b.biller_id, cap_paise: b.cap_paise, ...(b.expected_paise ? { expected_paise: b.expected_paise } : {}) })),
    monthly_cap_paise: cmd.monthly_cap_paise, created_at: iso(now),
  };
  appendEvent(s, now, 'MANDATE_CREATED', { mandate_id: s.mandate.mandate_id });
  return ok(s, { mandate_id: s.mandate.mandate_id, state: 'ACTIVE', billers: s.mandate.billers, monthly_cap_paise: s.mandate.monthly_cap_paise, simulated: true }, 201);
}

function killPending(s, now, filter = () => true) {
  const voided = [];
  for (const p of Object.values(s.proposals)) {
    if (['PROPOSED', 'GATED_GREEN', 'GATED_AMBER'].includes(p.state) && filter(p)) {
      p.state = 'VOID'; voided.push(p.proposal_id);
    }
  }
  if (voided.length) appendEvent(s, now, 'PROPOSALS_VOIDED', { proposal_ids: voided });
  return voided;
}

export function revokeMandate(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (!isPrimary(s, cmd)) return fail(s, 'NOT_PRIMARY', 'Only the primary can revoke the mandate.', 403);
  if (s.mandate.state !== 'ACTIVE') return fail(s, 'MANDATE_INACTIVE', 'No active mandate to revoke.', 409);
  if (cmd.mandate_id && cmd.mandate_id !== s.mandate.mandate_id) return fail(s, 'MANDATE_NOT_FOUND', 'mandate_id does not match the active mandate.', 404);
  const voided = killPending(s, now);
  s.mandate.state = 'REVOKED';
  appendEvent(s, now, 'MANDATE_REVOKED', { mandate_id: s.mandate.mandate_id });
  const receipt = appendReceipt(s, now, { type: 'MANDATE_REVOKED', outcome: 'REVOKED', amount_paise: 0, liability: LIABILITY.NONE, voided_proposal_ids: voided });
  return ok(s, { mandate_id: s.mandate.mandate_id, state: 'REVOKED', voided_proposal_ids: voided, receipt, simulated: true });
}

export function exitHousehold(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (!isPrimary(s, cmd)) return fail(s, 'NOT_PRIMARY', 'Only the primary can exit/withdraw; beneficiary cannot withdraw.', 403);
  if (s.mandate.state === 'EXITED') return fail(s, 'ALREADY_EXITED', 'Household already exited.', 409);
  const pending = Object.values(s.proposals).filter((p) => ['PROPOSED', 'GATED_GREEN', 'GATED_AMBER'].includes(p.state));
  if (pending.length) return fail(s, 'PENDING_EXISTS', 'Pending proposals exist; revoke the mandate (kills pending) or finish them before exit.', 409, { pending_proposal_ids: pending.map((p) => p.proposal_id) });
  const returned = balancePaise(s);
  killPending(s, now);
  s.mandate.state = 'EXITED';
  appendEvent(s, now, 'EXIT', { delta_paise: -returned, returned_paise: returned, destination_bank_id: s.own_bank_id });
  const receipt = appendReceipt(s, now, { type: 'EXIT', outcome: 'EXITED', amount_paise: returned, liability: LIABILITY.NONE });
  return ok(s, { state: 'EXITED', returned_paise: returned, balance_paise: 0, receipt, simulated: true });
}

// ---------- beneficiary (parents excluded) ----------
export function inviteBeneficiary(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (!isPrimary(s, cmd)) return fail(s, 'NOT_PRIMARY', 'Only the primary can invite a beneficiary.', 403);
  const relation = String(cmd.relation ?? '').toLowerCase().trim();
  if (PARENT_RELATIONS.has(relation)) {
    s.counters.beneficiary += 1;
    const id = cmd.beneficiary_id ?? `beneficiary-demo-${s.counters.beneficiary}`;
    s.beneficiaries[id] = { beneficiary_id: id, relation, state: 'INELIGIBLE_PARENT_EXCLUDED', same_address: !!cmd.same_address };
    s.excluded_parent_count += 1;
    appendEvent(s, now, 'BENEFICIARY_PARENT_EXCLUDED', { beneficiary_id: id, relation });
    return fail(s, 'PARENT_EXCLUDED', 'Parents are excluded from beneficiary access in this pilot (counted for exclusion-rate metric; roadmap only).', 422,
      { beneficiary_id: id, state: 'INELIGIBLE_PARENT_EXCLUDED', excluded_parent_count: s.excluded_parent_count });
  }
  if (!ALLOWED_RELATIONS.has(relation)) return fail(s, 'INVALID_RELATION', 'Beneficiary must be spouse/partner or adult co-resident.');
  if (cmd.same_address !== true) return fail(s, 'ADDRESS_MISMATCH', 'Beneficiary must share the same service address.');
  s.counters.beneficiary += 1;
  const id = cmd.beneficiary_id ?? `beneficiary-demo-${s.counters.beneficiary}`;
  if (s.beneficiaries[id]) return fail(s, 'BENEFICIARY_EXISTS', 'beneficiary_id already exists.', 409);
  s.beneficiaries[id] = {
    beneficiary_id: id, relation, state: 'INVITED', same_address: true,
    can_load: false, can_sign: false, can_withdraw: false, invited_at: iso(now),
  };
  appendEvent(s, now, 'BENEFICIARY_INVITED', { beneficiary_id: id, relation });
  return ok(s, { beneficiary_id: id, state: 'INVITED', can_load: false, can_sign: false, can_withdraw: false, simulated: true }, 201);
}

export function consentBeneficiary(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const b = s.beneficiaries[cmd.beneficiary_id];
  if (!b) return fail(s, 'BENEFICIARY_NOT_FOUND', 'Unknown beneficiary_id.', 404);
  if (b.state === 'INELIGIBLE_PARENT_EXCLUDED') return fail(s, 'PARENT_EXCLUDED', 'Parents are excluded in this pilot.');
  if (cmd.consent === false || cmd.declined === true) {
    b.state = 'DECLINED'; appendEvent(s, now, 'BENEFICIARY_DECLINED', { beneficiary_id: b.beneficiary_id });
    return fail(s, 'CONSENT_DECLINED', 'Beneficiary declined consent.', 422, { beneficiary_id: b.beneficiary_id, state: 'DECLINED' });
  }
  if (b.state !== 'INVITED') return fail(s, 'INVALID_STATE', `Cannot consent from state ${b.state}.`, 409);
  b.state = 'ACTIVE'; b.consented_at = iso(now);
  appendEvent(s, now, 'BENEFICIARY_ACTIVE', { beneficiary_id: b.beneficiary_id });
  return ok(s, { beneficiary_id: b.beneficiary_id, state: 'ACTIVE', can_load: false, can_sign: false, can_withdraw: false, caps_unchanged: true, simulated: true });
}

export function revokeBeneficiary(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const b = s.beneficiaries[cmd.beneficiary_id];
  if (!b) return fail(s, 'BENEFICIARY_NOT_FOUND', 'Unknown beneficiary_id.', 404);
  const actor = cmd.actor_id ?? s.primary_id;
  if (actor !== s.primary_id && actor !== b.beneficiary_id) return fail(s, 'NOT_PRIMARY', 'Only the primary or the beneficiary themself can revoke.', 403);
  const voided = killPending(s, now, (p) => p.created_by === b.beneficiary_id);
  b.state = 'REVOKED';
  appendEvent(s, now, 'BENEFICIARY_REVOKED', { beneficiary_id: b.beneficiary_id });
  const receipt = appendReceipt(s, now, { type: 'BENEFICIARY_REVOKED', outcome: 'REVOKED', amount_paise: 0, liability: LIABILITY.NONE, beneficiary_id: b.beneficiary_id, voided_proposal_ids: voided });
  return ok(s, { beneficiary_id: b.beneficiary_id, state: 'REVOKED', voided_proposal_ids: voided, caps_unchanged: true, receipt, simulated: true });
}

// ---------- load guardrails (I6, I9, I10) ----------
export function loadPurse(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  if (!isPrimary(s, cmd)) return fail(s, 'NOT_PRIMARY', 'Only the primary can load; beneficiary cannot load.', 403);
  if (s.kyc_state !== 'VERIFIED') return fail(s, 'KYC_REQUIRED', 'No loading without full KYC (simulated VERIFIED).', 403);
  if (s.mandate.state !== 'ACTIVE') return fail(s, 'MANDATE_INACTIVE', 'Load requires an active mandate.', 409);
  if (!isPaise(cmd.amount_paise)) return fail(s, 'INVALID_AMOUNT', 'amount_paise must be a positive integer (paise, no floats).');
  if (!cmd.source_bank_id) return fail(s, 'SOURCE_NOT_OWN_BANK', 'source_bank_id required (own-bank source lock).');
  if (s.own_bank_id && cmd.source_bank_id !== s.own_bank_id) return fail(s, 'SOURCE_NOT_OWN_BANK', 'Loads only from the primary\u2019s own bank account.', 403);
  const cfg = s.config; const amt = cmd.amount_paise;
  // Exact-need: declared need must match; if gated bills wait, need = gated sum - balance.
  if (cmd.exact_need_paise !== undefined && cmd.exact_need_paise !== amt) {
    return fail(s, 'EXACT_NEED_MISMATCH', 'Exact-need load only: amount_paise must equal exact_need_paise.');
  }
  const gated = Object.values(s.proposals).filter((p) => ['GATED_GREEN', 'GATED_AMBER'].includes(p.state));
  if (gated.length) {
    const need = gated.reduce((sum, p) => sum + p.amount_paise, 0) - balancePaise(s);
    if (amt !== need) return fail(s, 'EXACT_NEED_MISMATCH', `Exact-need load only: gated bills need ${need} paise more.`, 422, { exact_need_paise: need });
  }
  const hour = istHour(now);
  if (hour < cfg.load_window_start_hour_ist || hour >= cfg.load_window_end_hour_ist) {
    return fail(s, 'LOAD_WINDOW', 'Outside the permitted load time window (IST).', 403);
  }
  const today = loadsIn(s, now, istDayKey); const month = loadsIn(s, now, istMonthKey);
  if (today.length >= cfg.max_loads_per_day) return fail(s, 'LOAD_WINDOW', 'Load frequency bound reached for today.', 429);
  if (amt > cfg.per_load_cap_paise
    || today.reduce((a, e) => a + e.delta_paise, 0) + amt > cfg.daily_load_cap_paise
    || month.reduce((a, e) => a + e.delta_paise, 0) + amt > cfg.monthly_load_cap_paise
    || balancePaise(s) + amt > s.mandate.monthly_cap_paise) {
    return fail(s, 'LOAD_CAP', 'Load cap breached (per-load / daily / monthly / purse cap). Caps do not multiply with members.', 422);
  }
  if (!s.own_bank_id) s.own_bank_id = cmd.source_bank_id; // first load locks own-bank source
  const ev = appendEvent(s, now, 'LOAD', { delta_paise: amt, source_bank_id: cmd.source_bank_id, exact_need_paise: cmd.exact_need_paise ?? amt });
  const receipt = appendReceipt(s, now, { type: 'LOAD', outcome: 'LOADED', amount_paise: amt, liability: LIABILITY.NONE });
  return ok(s, { balance_paise: balancePaise(s), loaded_paise: amt, event_seq: ev.seq, receipt, simulated: true });
}

// ---------- proposal + gates (I3, I8, I11) ----------
export function proposeBill(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  // AI proposes only. This never debits, whatever the input claims (I8).
  if (!cmd.biller_id || !isPaise(cmd.amount_paise) || !cmd.bill_id || !cmd.period) {
    return fail(s, 'INVALID_PROPOSAL', 'Proposal needs biller_id, positive integer amount_paise, bill_id, period.');
  }
  s.counters.proposal += 1;
  const id = cmd.proposal_id ?? `proposal_${s.counters.proposal}`;
  if (s.proposals[id]) return fail(s, 'PROPOSAL_EXISTS', 'proposal_id already exists.', 409);
  const sig = cmd.signals ?? {};
  const p = {
    proposal_id: id, state: 'PROPOSED', verdict: null, reasons: [],
    biller_id: cmd.biller_id, amount_paise: cmd.amount_paise, bill_id: String(cmd.bill_id),
    period: String(cmd.period), confidence: cmd.confidence ?? null,
    expected_paise: cmd.expected_paise ?? mandateBiller(s, cmd.biller_id)?.expected_paise ?? null,
    signals: {
      refund_redirect: !!(sig.refund_redirect ?? cmd.refund_redirect),
      biller_mismatch: !!(sig.biller_mismatch ?? cmd.biller_mismatch),
      injection_suspected: !!(sig.injection_suspected ?? cmd.injection_suspected),
      arrears_unclear: !!(sig.arrears_unclear ?? cmd.arrears_unclear),
    },
    revision_of: cmd.revision_of ?? cmd.supersedes_bill_id ?? null,
    created_by: cmd.actor_id ?? cmd.created_by ?? 'ai-proposer',
    source: cmd.source ?? 'AI_PROPOSAL', simulated: true, created_at: iso(now),
  };
  s.proposals[id] = p;
  appendEvent(s, now, 'BILL_PROPOSED', { proposal_id: id, biller_id: p.biller_id, amount_paise: p.amount_paise, bill_id: p.bill_id, period: p.period });
  return ok(s, { proposal: clone(p), simulated: true }, 201);
}

export function gateProposal(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const p = s.proposals[cmd.proposal_id];
  if (!p) return fail(s, 'PROPOSAL_NOT_FOUND', 'Unknown proposal_id.', 404);
  if (p.state === 'PAID' || s.paid_bills[paidKey(s, p)]) {
    // re-gating a paid bill is a duplicate outcome, with receipt
    if (p.state !== 'PAID') { p.state = 'BLOCKED_DUPLICATE'; p.verdict = 'BLOCKED_DUPLICATE'; p.reasons = ['DUPLICATE_PERIOD']; }
    const receipt = appendReceipt(s, now, { type: 'GATE', outcome: 'BLOCKED_DUPLICATE', proposal_id: p.proposal_id, biller_id: p.biller_id, amount_paise: p.amount_paise, reasons: ['DUPLICATE_PERIOD'], liability: LIABILITY.NONE, dispute_path: 'Raise a duplicate-bill dispute with the biller; do not pay again.' });
    return ok(s, { proposal_id: p.proposal_id, verdict: 'BLOCKED_DUPLICATE', reasons: ['DUPLICATE_PERIOD'], receipt, simulated: true });
  }
  if (p.verdict && ['GATED_GREEN', 'GATED_AMBER', 'BLOCKED_DUPLICATE', 'BLACK'].includes(p.state)) {
    return ok(s, { proposal_id: p.proposal_id, verdict: p.verdict, reasons: p.reasons, replayed_verdict: true, simulated: true });
  }
  if (p.state === 'VOID') return fail(s, 'PROPOSAL_VOID', 'Proposal was voided (revoke/expiry).', 409);
  if (s.mandate.state !== 'ACTIVE') {
    const receipt = appendReceipt(s, now, { type: 'GATE', outcome: 'REFUSED', proposal_id: p.proposal_id, biller_id: p.biller_id, amount_paise: p.amount_paise, reasons: ['MANDATE_INACTIVE'], liability: LIABILITY.NONE });
    return fail(s, 'MANDATE_INACTIVE', 'No active mandate; gates refuse.', 409, { verdict: null, reasons: ['MANDATE_INACTIVE'], receipt });
  }
  const reasons = []; let verdict;
  const biller = mandateBiller(s, p.biller_id);
  // BLACK first: attack signals outrank everything else.
  if (p.signals.refund_redirect) reasons.push('REFUND_REDIRECT');
  if (p.signals.biller_mismatch) reasons.push('BILLER_MISMATCH');
  if (p.signals.injection_suspected) reasons.push('INJECTION_SUSPECTED');
  if (!biller) reasons.push('NEW_BILLER');
  else if (p.amount_paise > biller.cap_paise || paidThisMonthPaise(s, now) + p.amount_paise > s.mandate.monthly_cap_paise) reasons.push('CAP_BREACH');
  if (reasons.length) verdict = 'BLACK';
  else if (Object.values(s.proposals).some(q => q.proposal_id !== p.proposal_id
      && q.biller_id === p.biller_id && q.period === p.period
      && ['GATED_GREEN','GATED_AMBER','PAID'].includes(q.state) && !p.revision_of)
    || s.paid_bills[paidKey(s, p)]
    || (Object.keys(s.paid_bills).some(k => k.startsWith([s.household_id, p.biller_id, p.period].join('|') + '|'))
      // Same biller+period with a new bill_id is a double-bill attempt and is
      // blocked, UNLESS it declares itself a revision of the paid bill; a
      // declared revision is never GREEN, it is pulled out as AMBER below.
      && !(p.revision_of && s.paid_bills[[s.household_id, p.biller_id, p.period, p.revision_of].join('|')]))) {
    verdict = 'BLOCKED_DUPLICATE'; reasons.push('DUPLICATE_PERIOD');
  }
  else {
    reasons.push('NAMED_BILLER_OK', 'WITHIN_CAP');
    const lastPaid = [...s.ledger].reverse().find((e) => e.type === 'PAYMENT' && e.biller_id === p.biller_id);
    const expected = p.expected_paise ?? lastPaid?.amount_paise ?? null;
    const jump = isPaise(expected) && p.amount_paise * s.config.amount_jump_ratio_den > expected * s.config.amount_jump_ratio_num;
    if (jump) reasons.push('AMOUNT_JUMP');
    if (p.signals.arrears_unclear) reasons.push('ARREARS_UNCLEAR');
    verdict = (jump || p.signals.arrears_unclear || p.revision_of) ? 'AMBER' : 'GREEN';
  }
  p.verdict = verdict; p.reasons = reasons;
  p.state = verdict === 'GREEN' ? 'GATED_GREEN' : verdict === 'AMBER' ? 'GATED_AMBER' : verdict;
  appendEvent(s, now, 'BILL_GATED', { proposal_id: p.proposal_id, verdict, reasons });
  const receipt = appendReceipt(s, now, {
    type: 'GATE', outcome: verdict, proposal_id: p.proposal_id, biller_id: p.biller_id,
    amount_paise: p.amount_paise, bill_id: p.bill_id, period: p.period, reasons,
    liability: verdict === 'BLACK' ? LIABILITY.MERCHANT : LIABILITY.NONE,
    ...(verdict === 'BLOCKED_DUPLICATE' ? { dispute_path: 'Raise a duplicate-bill dispute with the biller; do not pay again.' } : {}),
  });
  return ok(s, { proposal_id: p.proposal_id, verdict, reasons, proposal: clone(p), receipt, simulated: true });
}

// ---------- simulated signature, bound to biller/amount/bill/expiry (I1, I12) ----------
export function signingPayload(state, proposal, now) {
  return {
    signer_id: state.primary_id, biller_id: proposal.biller_id,
    amount_paise: proposal.amount_paise, bill_id: proposal.bill_id,
    expiry: now + state.config.signature_ttl_ms,
  };
}
export const signatureCanonical = (p) => `MW1|${p.signer_id}|${p.biller_id}|${p.amount_paise}|${p.bill_id}|${p.expiry}`;
export function createSignature(payload) {
  // SIMULATED: production would be WebAuthn/passkey over the same payload.
  return { ...payload, sig: sha256Hex(signatureCanonical(payload)), simulated: true };
}
export function prepareSigning(state, cmd = {}) {
  const now = nowOf(state, cmd);
  const p = state.proposals[cmd.proposal_id];
  if (!p) return fail(state, 'PROPOSAL_NOT_FOUND', 'Unknown proposal_id.', 404);
  if (!isPrimary(state, cmd)) return fail(state, 'NOT_PRIMARY', 'Only the primary can sign; beneficiary cannot sign.', 403);
  if (!['GATED_GREEN', 'GATED_AMBER'].includes(p.state)) {
    return fail(state, p.state === 'BLACK' || p.state === 'BLOCKED_DUPLICATE' ? 'BLACK_UNSIGNABLE' : 'NOT_GATED',
      'Only gated GREEN/AMBER proposals can be signed.', 409);
  }
  const payload = signingPayload(state, p, now);
  return ok(state, {
    proposal_id: p.proposal_id, signing_payload: payload,
    canonical: signatureCanonical(payload),
    how: 'sig = sha256hex(canonical); send signature { ...signing_payload, sig } (SIMULATED)',
    simulated: true,
  });
}
function checkSignature(s, p, signature, now) {
  if (!signature || typeof signature !== 'object') return 'SIGNATURE_INVALID';
  const sigHex = signature.sig ?? signature.signature;
  const expiry = typeof signature.expiry === 'string' ? Date.parse(signature.expiry) : signature.expiry;
  if (!Number.isFinite(expiry)) return 'SIGNATURE_INVALID';
  if (expiry <= now) return 'SIGNATURE_EXPIRED';
  if (signature.signer_id !== s.primary_id) return 'SIGNATURE_INVALID';
  if (signature.biller_id !== p.biller_id || signature.amount_paise !== p.amount_paise
    || String(signature.bill_id) !== p.bill_id) return 'SIGNATURE_INVALID';
  const expected = sha256Hex(signatureCanonical({ signer_id: signature.signer_id, biller_id: signature.biller_id, amount_paise: signature.amount_paise, bill_id: signature.bill_id, expiry }));
  return sigHex === expected ? null : 'SIGNATURE_INVALID';
}

// ---------- signing / payment (I1-I5, I7, I9, I12) ----------
function refuseSign(s, now, code, message, status, proposals) {
  const receipt = appendReceipt(s, now, {
    type: 'SIGN_REFUSED', outcome: 'REFUSED', amount_paise: proposals.reduce((a, p) => a + (p?.amount_paise || 0), 0),
    proposal_ids: proposals.map((p) => p?.proposal_id).filter(Boolean), reasons: [code], liability: LIABILITY.NONE,
  });
  return fail(s, code, message, status, { receipt });
}
function payOne(s, now, p, separate) {
  p.state = separate ? 'SIGNED_SEPARATE' : 'SIGNED';
  const ev = appendEvent(s, now, 'PAYMENT', {
    delta_paise: -p.amount_paise, proposal_id: p.proposal_id, biller_id: p.biller_id,
    bill_id: p.bill_id, period: p.period, amount_paise: p.amount_paise,
  });
  p.state = 'PAID'; p.paid_at = iso(now);
  const receipt = appendReceipt(s, now, {
    type: 'PAYMENT', outcome: 'PAID', proposal_id: p.proposal_id, biller_id: p.biller_id,
    bill_id: p.bill_id, period: p.period, amount_paise: p.amount_paise,
    verdict: p.verdict, reasons: p.reasons, event_seq: ev.seq,
    liability: p.verdict === 'AMBER' ? LIABILITY.USER : LIABILITY.PAYTM,
  });
  s.paid_bills[paidKey(s, p)] = receipt.receipt_id; // unique duplicate constraint
  p.receipt_id = receipt.receipt_id;
  return receipt;
}
function validatePayable(s, now, cmd, proposals, signatures, { batch }) {
  if (!isPrimary(s, cmd)) return ['NOT_PRIMARY', 'Only the primary can sign; beneficiary cannot sign.', 403];
  if (s.mandate.state !== 'ACTIVE') return ['MANDATE_INACTIVE', 'No debit after mandate revoke/exit.', 409];
  for (let i = 0; i < proposals.length; i++) {
    const p = proposals[i];
    if (p.state === 'BLACK') return ['BLACK_UNSIGNABLE', 'BLACK cannot be signed at all.', 403];
    if (p.state === 'BLOCKED_DUPLICATE' || s.paid_bills[paidKey(s, p)] || p.state === 'PAID') return ['BLOCKED_DUPLICATE', 'Bill already paid; duplicate blocked.', 409];
    if (batch && p.state === 'GATED_AMBER') return ['AMBER_IN_BATCH', 'AMBER never enters a batch sign; sign it separately.', 422];
    if (!['GATED_GREEN', 'GATED_AMBER'].includes(p.state)) return ['NOT_GATED', 'Proposal must pass gates before signing (AI never pays directly).', 409];
    const biller = mandateBiller(s, p.biller_id);
    if (!biller || p.amount_paise > biller.cap_paise) return ['CAP_BREACH', 'Outside mandate biller/cap at sign time.', 403];
    const sigErr = checkSignature(s, p, signatures[i], now);
    if (sigErr) return [sigErr, sigErr === 'SIGNATURE_EXPIRED' ? 'Signature expired; re-sign.' : 'Signature invalid or altered (bound to biller/amount/bill/expiry).', 403];
  }
  const total = proposals.reduce((a, p) => a + p.amount_paise, 0);
  if (paidThisMonthPaise(s, now) + total > s.mandate.monthly_cap_paise) return ['CAP_BREACH', 'Monthly mandate cap breached.', 403];
  if (total > balancePaise(s)) return ['INSUFFICIENT_PURSE', 'Purse balance insufficient; load the exact need first.', 422];
  return null;
}

export function signBatch(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const ids = cmd.proposal_ids ?? [];
  if (!Array.isArray(ids) || ids.length === 0) return fail(s, 'INVALID_BATCH', 'proposal_ids[] required.');
  if (new Set(ids).size !== ids.length) return refuseSign(s, now, 'DUPLICATE_IN_BATCH', 'Same proposal twice in one batch.', 422, ids.map((id) => s.proposals[id]).filter(Boolean));
  const proposals = ids.map((id) => s.proposals[id]);
  if (proposals.some((p) => !p)) return fail(s, 'PROPOSAL_NOT_FOUND', 'Unknown proposal_id in batch.', 404);
  const signatures = Array.isArray(cmd.signatures) ? cmd.signatures : ids.map((id) => cmd.signatures?.[id]);
  const err = validatePayable(s, now, cmd, proposals, signatures, { batch: true });
  if (err) return refuseSign(s, now, err[0], err[1], err[2], proposals); // atomic: no partial debit
  const receipts = proposals.map((p) => payOne(s, now, p, false));
  return ok(s, {
    paid: proposals.map((p) => ({ proposal_id: p.proposal_id, biller_id: p.biller_id, amount_paise: p.amount_paise, bill_id: p.bill_id, period: p.period, state: 'PAID' })),
    receipts, balance_paise: balancePaise(s), simulated: true,
  });
}

export function signSingle(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const p = s.proposals[cmd.proposal_id];
  if (!p) return fail(s, 'PROPOSAL_NOT_FOUND', 'Unknown proposal_id.', 404);
  const err = validatePayable(s, now, cmd, [p], [cmd.signature], { batch: false });
  if (err) return refuseSign(s, now, err[0], err[1], err[2], [p]);
  const receipt = payOne(s, now, p, p.verdict === 'AMBER');
  return ok(s, {
    paid: { proposal_id: p.proposal_id, biller_id: p.biller_id, amount_paise: p.amount_paise, bill_id: p.bill_id, period: p.period, state: 'PAID' },
    receipt, balance_paise: balancePaise(s), simulated: true,
  });
}

// ---------- idempotency (same key+body = same result; diff body = 409) ----------
export function executeIdempotent(state, key, body, commandFn) {
  if (!key || typeof key !== 'string') {
    return { ok: false, state, status: 400, error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Idempotency-Key header required on mutating calls.' } };
  }
  const bodyHash = sha256Hex(canonicalJson(body ?? {}));
  const prior = state.idempotency[key];
  if (prior) {
    if (prior.body_hash !== bodyHash) {
      return { ok: false, state, status: 409, error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Same Idempotency-Key with a different body.' } };
    }
    return { ...clone(prior.response), state, replayed: true };
  }
  const result = commandFn(state);
  const s = clone(result.state);
  const response = { ok: result.ok, status: result.status ?? (result.ok ? 200 : 422), ...(result.data ? { data: clone(result.data) } : {}), ...(result.error ? { error: result.error } : {}) };
  s.idempotency[key] = { body_hash: bodyHash, response: clone(response) };
  return { ...result, state: s };
}


// ---------- merchant side (19 Dec demo, SIMULATED) ----------
// Merchant receipts, settlement only to the merchant's own verified bank,
// suspicious freeze/quarantine with cooldown, dispute/double-charge, and a
// hash-chained liability receipt for every outcome. Merchant money never
// touches the household purse: every merchant ledger event has delta_paise 0
// and merchant buckets are derived from transaction states.
function merchantReceipt(s, now, fields) {
  return appendReceipt(s, now, { merchant_id: ensureMerchant(s).merchant_id, ...fields });
}
function merchantRefuse(s, now, code, message, status, fields = {}) {
  const receipt = merchantReceipt(s, now, {
    type: fields.receipt_type ?? 'MERCHANT_REFUSED', outcome: 'REFUSED',
    amount_paise: fields.amount_paise ?? 0, reasons: [code],
    liability: fields.liability ?? LIABILITY.NONE, ...fields.receipt_fields,
  });
  appendEvent(s, now, fields.event_type ?? 'MERCHANT_REFUSED', { code, merchant_amount_paise: 0, receipt_id: receipt.receipt_id });
  return fail(s, code, message, status, { receipt, merchant: merchantSummary(s) });
}

export function onboardMerchant(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s);
  if (m.status !== 'UNVERIFIED') return fail(s, 'MERCHANT_EXISTS', 'Merchant already onboarded; judge-reset to run the demo again.', 409);
  if ((cmd.merchant_kyc_state ?? cmd.kyc_state) !== 'VERIFIED') {
    return merchantRefuse(s, now, 'MERCHANT_KYC_REQUIRED', 'No merchant settlement account without full KYC (simulated VERIFIED).', 403);
  }
  if (!cmd.verified_bank_id) {
    return merchantRefuse(s, now, 'VERIFIED_BANK_REQUIRED', 'Settlement bank must be verified as the merchant\u2019s own before onboarding completes.', 422);
  }
  m.merchant_id = cmd.merchant_id ?? 'merchant-demo-1';
  m.display_name = cmd.display_name ?? 'Demo merchant (simulated)';
  m.status = 'ACTIVE'; m.kyc_state = 'VERIFIED';
  m.verified_bank_id = cmd.verified_bank_id;
  m.typical_txn_paise = isPaise(cmd.typical_txn_paise) ? cmd.typical_txn_paise : null;
  appendEvent(s, now, 'MERCHANT_ONBOARDED', { merchant_id: m.merchant_id, verified_bank_id: m.verified_bank_id });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_ONBOARDED', outcome: 'ACTIVE', amount_paise: 0,
    verified_bank_id: m.verified_bank_id, reasons: ['MERCHANT_VERIFIED_BANK_OK'], liability: LIABILITY.NONE,
  });
  return ok(s, { merchant: merchantSummary(s), receipt, simulated: true }, 201);
}

export function recordMerchantTxn(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s); const mNow = merchantNow(s, now);
  if (m.status === 'UNVERIFIED') return merchantRefuse(s, now, 'MERCHANT_NOT_ONBOARDED', 'Onboard the merchant (KYC + own verified bank) before taking transactions.', 409, { amount_paise: isPaise(cmd.amount_paise) ? cmd.amount_paise : 0 });
  if (!cmd.order_id || !isPaise(cmd.amount_paise)) {
    return merchantRefuse(s, now, 'INVALID_MERCHANT_TXN', 'Merchant transaction needs order_id and positive integer amount_paise (no floats).', 422);
  }
  // Double-charge gate: one order can be charged at most once, even on
  // retry/replay with a fresh transaction id.
  const existing = Object.values(m.transactions).find((t) => t.order_id === String(cmd.order_id) || (cmd.txn_id && t.txn_id === cmd.txn_id));
  if (existing) {
    return merchantRefuse(s, now, 'DUPLICATE_CHARGE',
      `Order ${cmd.order_id} was already charged as ${existing.txn_id}; second charge blocked, customer debited \u20B90 again.`,
      409, { amount_paise: cmd.amount_paise, receipt_type: 'MERCHANT_DUPLICATE_BLOCKED', event_type: 'MERCHANT_DUPLICATE_BLOCKED',
        liability: LIABILITY.MERCHANT, receipt_fields: { order_id: String(cmd.order_id), original_txn_id: existing.txn_id, dispute_path: 'Customer can dispute from the original receipt; the duplicate never debited.' } });
  }
  const sig = cmd.signals ?? {};
  const reasons = [];
  const typical = m.typical_txn_paise;
  const multiple = s.config.merchant_suspicious_multiple ?? 10;
  if (typical && cmd.amount_paise > typical * multiple) reasons.push('AMOUNT_ANOMALY');
  if (sig.velocity_burst || cmd.velocity_burst) reasons.push('VELOCITY_BURST');
  if (sig.settlement_redirect_attempt || cmd.settlement_redirect_attempt) reasons.push('SETTLEMENT_REDIRECT_ATTEMPT');
  const frozen = m.status === 'FROZEN' && mNow < (m.freeze_until_ms ?? 0);
  if (frozen) reasons.push('MERCHANT_FROZEN');
  const suspicious = reasons.some((r) => ['AMOUNT_ANOMALY', 'VELOCITY_BURST', 'SETTLEMENT_REDIRECT_ATTEMPT'].includes(r));
  s.counters.merchant_txn += 1;
  const txn = {
    txn_id: cmd.txn_id ?? `mtxn_${s.counters.merchant_txn}`, order_id: String(cmd.order_id),
    amount_paise: cmd.amount_paise, customer_ref: cmd.customer_ref ?? 'customer (simulated)',
    source_ref: cmd.source_ref ?? 'customer-original-source', state: 'RECEIVED',
    verdict: 'GREEN', reasons: [], simulated: true, created_at: iso(mNow),
  };
  if (suspicious || frozen) {
    txn.state = 'QUARANTINED'; txn.verdict = 'QUARANTINED'; txn.reasons = reasons;
    if (suspicious && !frozen) {
      m.status = 'FROZEN';
      m.freeze_until_ms = mNow + (s.config.merchant_cooldown_ms ?? 24 * 60 * 60 * 1000);
      m.freeze_reasons = reasons;
    }
    m.transactions[txn.txn_id] = txn;
    appendEvent(s, now, 'MERCHANT_TXN_QUARANTINED', { txn_id: txn.txn_id, order_id: txn.order_id, merchant_amount_paise: txn.amount_paise, reasons, freeze_until: iso(m.freeze_until_ms) });
    const receipt = merchantReceipt(s, now, {
      type: 'MERCHANT_QUARANTINED', outcome: 'QUARANTINED', txn_id: txn.txn_id, order_id: txn.order_id,
      amount_paise: txn.amount_paise, reasons, freeze_until: iso(m.freeze_until_ms), liability: LIABILITY.MERCHANT_QUARANTINE,
    });
    txn.receipt_id = receipt.receipt_id;
    return ok(s, { transaction: clone(txn), receipt, merchant: merchantSummary(s), simulated: true }, 201);
  }
  m.transactions[txn.txn_id] = txn;
  appendEvent(s, now, 'MERCHANT_TXN_RECEIVED', { txn_id: txn.txn_id, order_id: txn.order_id, merchant_amount_paise: txn.amount_paise });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_RECEIPT', outcome: 'RECEIVED', txn_id: txn.txn_id, order_id: txn.order_id,
    amount_paise: txn.amount_paise, customer_ref: txn.customer_ref, reasons: ['MERCHANT_VERIFIED_BANK_OK'],
    liability: LIABILITY.PAYTM,
  });
  txn.receipt_id = receipt.receipt_id;
  return ok(s, { transaction: clone(txn), receipt, merchant: merchantSummary(s), simulated: true }, 201);
}

export function disputeMerchantTxn(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s);
  const txn = m.transactions[cmd.txn_id] ?? Object.values(m.transactions).find((t) => t.order_id === String(cmd.order_id ?? ''));
  if (!txn) return merchantRefuse(s, now, 'MERCHANT_TXN_NOT_FOUND', 'Unknown merchant transaction.', 404);
  if (txn.state === 'DISPUTED') return merchantRefuse(s, now, 'DISPUTE_ALREADY_OPEN', 'A dispute is already open on this transaction.', 409, { amount_paise: txn.amount_paise });
  if (!['RECEIVED', 'QUARANTINED'].includes(txn.state)) {
    return merchantRefuse(s, now, 'DISPUTE_NOT_ALLOWED', `Cannot dispute a transaction in state ${txn.state} in this demo; settled disputes recover from future settlements (roadmap).`, 409, { amount_paise: txn.amount_paise });
  }
  s.counters.merchant_dispute += 1;
  const dispute = {
    dispute_id: cmd.dispute_id ?? `mdispute_${s.counters.merchant_dispute}`, txn_id: txn.txn_id,
    order_id: txn.order_id, amount_paise: txn.amount_paise, reason: cmd.reason ?? 'double_charge',
    state: 'OPEN', provisional_credit_paise: txn.amount_paise, simulated: true, opened_at: iso(merchantNow(s, now)),
  };
  txn.state = 'DISPUTED'; txn.dispute_id = dispute.dispute_id;
  m.disputes[dispute.dispute_id] = dispute;
  appendEvent(s, now, 'MERCHANT_DISPUTE_OPENED', { dispute_id: dispute.dispute_id, txn_id: txn.txn_id, merchant_amount_paise: -txn.amount_paise, reason: dispute.reason });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_DISPUTE_OPENED', outcome: 'DISPUTED', dispute_id: dispute.dispute_id, txn_id: txn.txn_id,
    order_id: txn.order_id, amount_paise: txn.amount_paise, reasons: ['DISPUTE_HOLD'],
    provisional_credit_paise: txn.amount_paise, liability: LIABILITY.MERCHANT,
  });
  dispute.receipt_id = receipt.receipt_id;
  return ok(s, { dispute: clone(dispute), receipt, merchant: merchantSummary(s), simulated: true }, 201);
}

export function resolveMerchantDispute(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s);
  const dispute = m.disputes[cmd.dispute_id] ?? Object.values(m.disputes).find((d) => d.txn_id === cmd.txn_id && d.state === 'OPEN');
  if (!dispute || dispute.state !== 'OPEN') return merchantRefuse(s, now, 'DISPUTE_NOT_OPEN', 'No open dispute to resolve.', 409);
  const txn = m.transactions[dispute.txn_id];
  if (cmd.outcome === 'confirmed_double_charge') {
    const destination = cmd.refund_destination_id ?? txn.source_ref;
    if (destination !== txn.source_ref) {
      return merchantRefuse(s, now, 'REFUND_REDIRECT', 'Dispute refund goes only to the customer\u2019s original source, never a new account.', 403,
        { amount_paise: txn.amount_paise, liability: LIABILITY.MERCHANT, receipt_fields: { dispute_id: dispute.dispute_id, txn_id: txn.txn_id } });
    }
    dispute.state = 'RESOLVED_MERCHANT_BEARS'; dispute.resolved_at = iso(merchantNow(s, now));
    txn.state = 'REFUNDED';
    appendEvent(s, now, 'MERCHANT_DISPUTE_RESOLVED', { dispute_id: dispute.dispute_id, txn_id: txn.txn_id, merchant_amount_paise: -txn.amount_paise, refund_destination_id: destination });
    const receipt = merchantReceipt(s, now, {
      type: 'MERCHANT_DISPUTE_RESOLVED', outcome: 'REFUNDED_TO_ORIGINAL_SOURCE', dispute_id: dispute.dispute_id,
      txn_id: txn.txn_id, order_id: txn.order_id, amount_paise: txn.amount_paise,
      reasons: ['REFUND_TO_ORIGINAL_SOURCE'], refund_destination_id: destination, liability: LIABILITY.MERCHANT,
    });
    return ok(s, { dispute: clone(dispute), receipt, merchant: merchantSummary(s), simulated: true });
  }
  if (cmd.outcome === 'merchant_evidence_valid') {
    dispute.state = 'RESOLVED_MERCHANT_EVIDENCE_VALID'; dispute.resolved_at = iso(merchantNow(s, now));
    txn.state = 'RECEIVED';
    appendEvent(s, now, 'MERCHANT_DISPUTE_RESOLVED', { dispute_id: dispute.dispute_id, txn_id: txn.txn_id, merchant_amount_paise: txn.amount_paise });
    const receipt = merchantReceipt(s, now, {
      type: 'MERCHANT_DISPUTE_RESOLVED', outcome: 'HOLD_RELEASED', dispute_id: dispute.dispute_id,
      txn_id: txn.txn_id, order_id: txn.order_id, amount_paise: txn.amount_paise, reasons: [], liability: LIABILITY.PAYTM,
    });
    return ok(s, { dispute: clone(dispute), receipt, merchant: merchantSummary(s), simulated: true });
  }
  return merchantRefuse(s, now, 'INVALID_DISPUTE_OUTCOME', 'outcome must be confirmed_double_charge or merchant_evidence_valid.', 422, { amount_paise: txn.amount_paise });
}

export function settleMerchant(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s); const mNow = merchantNow(s, now);
  const available = merchantSummary(s).available_paise;
  if (m.status === 'UNVERIFIED') return merchantRefuse(s, now, 'MERCHANT_NOT_ONBOARDED', 'Onboard the merchant before settlement.', 409, { amount_paise: available });
  if (!cmd.destination_bank_id || cmd.destination_bank_id !== m.verified_bank_id) {
    return merchantRefuse(s, now, 'SETTLEMENT_NOT_OWN_BANK',
      'Settlement only to the merchant\u2019s own verified bank. That destination is not it; \u20B90 settled.',
      403, { amount_paise: available, receipt_type: 'MERCHANT_SETTLEMENT_REFUSED', event_type: 'MERCHANT_SETTLEMENT_REFUSED' });
  }
  if (m.status === 'FROZEN' && mNow < (m.freeze_until_ms ?? 0)) {
    return merchantRefuse(s, now, 'SETTLEMENT_FROZEN',
      `Merchant is frozen/quarantined until ${iso(m.freeze_until_ms)} (simulated clock). Settlement blocked during cooldown.`,
      423, { amount_paise: available, receipt_type: 'MERCHANT_SETTLEMENT_REFUSED', event_type: 'MERCHANT_SETTLEMENT_REFUSED',
        liability: LIABILITY.MERCHANT_QUARANTINE, receipt_fields: { freeze_until: iso(m.freeze_until_ms), cooldown_remaining_ms: m.freeze_until_ms - mNow } });
  }
  if (available <= 0) return merchantRefuse(s, now, 'NOTHING_TO_SETTLE', 'No available (non-quarantined, non-disputed) merchant balance to settle.', 422);
  if (cmd.amount_paise !== undefined && cmd.amount_paise !== available) {
    return merchantRefuse(s, now, 'SETTLEMENT_AMOUNT_MISMATCH', `Settlement batch is the full available balance ${available} paise; partial batches are out of demo scope.`, 422, { amount_paise: available });
  }
  const settledTxns = Object.values(m.transactions).filter((t) => t.state === 'RECEIVED');
  for (const t of settledTxns) t.state = 'SETTLED';
  s.counters.merchant_settlement += 1;
  const settlement = {
    settlement_id: cmd.settlement_id ?? `msettlement_${s.counters.merchant_settlement}`,
    amount_paise: available, destination_bank_id: m.verified_bank_id,
    txn_ids: settledTxns.map((t) => t.txn_id), simulated: true, at: iso(mNow),
  };
  m.settlements[settlement.settlement_id] = settlement;
  appendEvent(s, now, 'MERCHANT_SETTLED', { settlement_id: settlement.settlement_id, merchant_amount_paise: -available, destination_bank_id: m.verified_bank_id, txn_ids: settlement.txn_ids });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_SETTLEMENT', outcome: 'SETTLED_TO_OWN_VERIFIED_BANK', settlement_id: settlement.settlement_id,
    amount_paise: available, destination_bank_id: m.verified_bank_id, txn_ids: settlement.txn_ids,
    reasons: ['MERCHANT_VERIFIED_BANK_OK'], liability: LIABILITY.PAYTM,
  });
  settlement.receipt_id = receipt.receipt_id;
  return ok(s, { settlement: clone(settlement), receipt, merchant: merchantSummary(s), simulated: true });
}

export function advanceMerchantDemoClock(state, cmd = {}) {
  // SIMULATED demo clock only: lets judges cross the 24h cooldown in seconds.
  // It moves no money and is itself receipted so the audit trail shows it.
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s);
  if (!Number.isInteger(cmd.advance_ms) || cmd.advance_ms <= 0 || cmd.advance_ms > 7 * 24 * 60 * 60 * 1000) {
    return fail(s, 'INVALID_CLOCK_ADVANCE', 'advance_ms must be a positive integer up to 7 days (simulated demo clock).');
  }
  m.demo_clock_offset_ms += cmd.advance_ms;
  appendEvent(s, now, 'MERCHANT_DEMO_CLOCK_ADVANCED', { advance_ms: cmd.advance_ms, demo_clock_offset_ms: m.demo_clock_offset_ms });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_DEMO_CLOCK_ADVANCED', outcome: 'SIMULATED_CLOCK_ADVANCED', amount_paise: 0,
    advance_ms: cmd.advance_ms, liability: LIABILITY.NONE,
  });
  return ok(s, { merchant: merchantSummary(s), merchant_now: iso(merchantNow(s, now)), receipt, simulated: true });
}

export function releaseMerchantQuarantine(state, cmd = {}) {
  const s = clone(state); const now = nowOf(s, cmd); s.last_now = Math.max(s.last_now, now);
  const m = ensureMerchant(s); const mNow = merchantNow(s, now);
  if (m.status !== 'FROZEN') return merchantRefuse(s, now, 'MERCHANT_NOT_FROZEN', 'Merchant is not frozen; nothing to release.', 409);
  if (mNow < (m.freeze_until_ms ?? 0)) {
    return merchantRefuse(s, now, 'COOLDOWN_ACTIVE',
      `Cooldown runs until ${iso(m.freeze_until_ms)} (simulated clock); quarantine cannot be released early.`,
      423, { liability: LIABILITY.MERCHANT_QUARANTINE, receipt_fields: { freeze_until: iso(m.freeze_until_ms), cooldown_remaining_ms: m.freeze_until_ms - mNow } });
  }
  if (cmd.reviewed !== true) {
    return merchantRefuse(s, now, 'REVIEW_REQUIRED', 'Cooldown elapsed, but release still needs a recorded review (invoice + customer verified, simulated).', 422);
  }
  const released = Object.values(m.transactions).filter((t) => t.state === 'QUARANTINED');
  for (const t of released) { t.state = 'RECEIVED'; t.verdict = 'GREEN'; }
  const releasedPaise = released.reduce((a, t) => a + t.amount_paise, 0);
  m.status = 'ACTIVE'; m.freeze_until_ms = null; m.freeze_reasons = [];
  appendEvent(s, now, 'MERCHANT_QUARANTINE_RELEASED', { merchant_amount_paise: releasedPaise, txn_ids: released.map((t) => t.txn_id) });
  const receipt = merchantReceipt(s, now, {
    type: 'MERCHANT_QUARANTINE_RELEASED', outcome: 'RELEASED_AFTER_COOLDOWN_AND_REVIEW',
    amount_paise: releasedPaise, txn_ids: released.map((t) => t.txn_id), reasons: [], liability: LIABILITY.PAYTM,
  });
  return ok(s, { released_txn_ids: released.map((t) => t.txn_id), released_paise: releasedPaise, receipt, merchant: merchantSummary(s), simulated: true });
}


// ---------- chain verification ----------
export function verifyChains(state) {
  const errors = [];
  let prev = GENESIS_HASH; let balance = 0; const paid = new Set();
  for (const e of state.ledger) {
    if (e.prev_hash !== prev) errors.push(`ledger seq ${e.seq}: prev_hash fork/gap`);
    const { hash, ...rest } = e;
    if (sha256Hex(canonicalJson(rest)) !== hash) errors.push(`ledger seq ${e.seq}: hash mismatch (tampered)`);
    balance += e.delta_paise || 0;
    if (balance < 0) errors.push(`ledger seq ${e.seq}: negative balance`);
    if (e.balance_after_paise !== balance) errors.push(`ledger seq ${e.seq}: balance_after mismatch`);
    if (e.type === 'PAYMENT') {
      const k = [state.household_id, e.biller_id, e.period, e.bill_id].join('|');
      if (paid.has(k)) errors.push(`duplicate payment for ${k}`);
      paid.add(k);
    }
    prev = hash;
  }
  prev = GENESIS_HASH; const seenPrev = new Set();
  for (const r of state.receipts) {
    if (r.prev_receipt_hash !== prev) errors.push(`receipt ${r.receipt_id}: prev_receipt_hash fork/gap`);
    if (seenPrev.has(r.prev_receipt_hash)) errors.push(`receipt ${r.receipt_id}: prev_receipt_hash not unique`);
    seenPrev.add(r.prev_receipt_hash);
    const { receipt_hash, ...rest } = r;
    if (sha256Hex(canonicalJson(rest)) !== receipt_hash) errors.push(`receipt ${r.receipt_id}: hash mismatch (tampered)`);
    prev = receipt_hash;
  }
  // Merchant buckets: partition of gross, duplicate orders, own-bank settlement.
  const m = state.merchant;
  if (m) {
    const sum = merchantSummary(state);
    const parts = sum.available_paise + sum.quarantined_paise + sum.disputed_paise + sum.settled_paise + sum.refunded_paise;
    if (parts !== sum.gross_paise) errors.push('merchant buckets do not partition gross');
    const orders = new Set();
    for (const t of Object.values(m.transactions)) {
      if (orders.has(t.order_id)) errors.push(`duplicate merchant order ${t.order_id}`);
      orders.add(t.order_id);
      if (!Number.isInteger(t.amount_paise) || t.amount_paise <= 0) errors.push(`merchant txn ${t.txn_id}: bad amount`);
    }
    for (const st of Object.values(m.settlements)) {
      if (st.destination_bank_id !== m.verified_bank_id) errors.push(`settlement ${st.settlement_id}: not own verified bank`);
    }
    for (const e of state.ledger) {
      if (e.type.startsWith('MERCHANT_') && (e.delta_paise || 0) !== 0) errors.push(`ledger seq ${e.seq}: merchant event moved purse`);
    }
  }
  return { ok: errors.length === 0, errors, balance_paise: balance, merchant: merchantSummary(state) };
}
