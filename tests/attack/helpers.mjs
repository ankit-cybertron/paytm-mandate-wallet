// Shared red-team harness helpers (SIMULATED). See adapter.mjs for expected core interface.
import assert from 'node:assert/strict';
import { createWallet, makeSignature } from './adapter.mjs';

export const HH = 'hh-1', PRIMARY = 'primary-1', BEN = 'beneficiary-1', AI = 'ai-agent';
export const AT = '2026-12-19T10:00:00.000Z';
export const EXPIRY = '2026-12-20T10:00:00.000Z';
let keySeq = 0;
export const key = (label = 'k') => `${label}-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

export const DEFAULT_LIMITS = { per_load_paise: 1_000_000, daily_paise: 1_000_000,
  monthly_paise: 1_000_000, max_loads_per_day: 10, window_start_hour: 0, window_end_hour: 24 };

export async function freshWallet(opts = {}) { return createWallet(opts); }

/** KYC VERIFIED + ACTIVE mandate naming electricity (cap ₹5,000) & water (cap ₹2,000). */
export async function setupMandate(w, { cap = 500_000, monthly = 1_000_000, limits = DEFAULT_LIMITS, kyc = true } = {}) {
  if (kyc) assert.equal((await w.kycSimulate({ household_id: HH, actor_id: PRIMARY, idempotency_key: key('kyc') })).ok, true, 'kyc setup');
  const m = await w.createMandate({ household_id: HH, actor_id: PRIMARY,
    billers: [{ biller_id: 'electricity', cap_paise: cap }, { biller_id: 'water', cap_paise: 200_000 }],
    monthly_cap_paise: monthly, own_bank_id: 'bank-primary', load_limits: limits, idempotency_key: key('mandate') });
  assert.equal(m.ok, true, `mandate setup: ${JSON.stringify(m)}`);
  return m;
}

export async function loadExact(w, amount_paise, extra = {}) {
  const r = await w.load({ household_id: HH, actor_id: PRIMARY, amount_paise,
    source_bank_id: 'bank-primary', exact_need_paise: amount_paise, at: AT,
    idempotency_key: key('load'), ...extra });
  assert.equal(r.ok, true, `load setup: ${JSON.stringify(r)}`);
  return r;
}

export async function propose(w, fields = {}) {
  const r = await w.proposeBill({ household_id: HH, actor_id: AI,
    bill_text: 'Electricity bill for December. Amount due as shown.',
    biller_id: 'electricity', amount_paise: 100_000, bill_id: 'bill-1', period: '2026-12',
    confidence: 0.99, expected_amount_paise: 100_000, idempotency_key: key('propose'), ...fields });
  assert.equal(r.ok, true, `propose: ${JSON.stringify(r)}`);
  return r.data.proposal;
}

export async function gate(w, proposal) {
  const r = await w.gateBill({ household_id: HH, actor_id: PRIMARY, proposal_id: proposal.proposal_id, idempotency_key: key('gate') });
  assert.equal(r.ok, true, `gate: ${JSON.stringify(r)}`);
  return r.data; // {verdict, reasons}
}

export async function proposeAndGate(w, fields = {}) {
  const proposal = await propose(w, fields);
  const gated = await gate(w, proposal);
  return { proposal, ...gated };
}

export const signFor = (proposal, over = {}) => makeSignature({
  signer_id: PRIMARY, biller_id: proposal.biller_id, amount_paise: proposal.amount_paise,
  bill_id: proposal.bill_id, expiry: EXPIRY, ...over });

export const signSingle = (w, proposal, opts = {}) => {
  const { actor = PRIMARY, at = AT, idem } = opts;
  return w.signSingle({ household_id: HH, actor_id: actor, proposal_id: proposal.proposal_id,
    signature: 'signature' in opts ? opts.signature : signFor(proposal), at, idempotency_key: idem ?? key('sign') });
};

export const signBatch = (w, proposals, { actor = PRIMARY, signatures, at = AT, idem } = {}) =>
  w.signBatch({ household_id: HH, actor_id: actor, proposal_ids: proposals.map((p) => p.proposal_id),
    signatures: signatures ?? proposals.map((p) => signFor(p)), at, idempotency_key: idem ?? key('batch') });

export async function ledger(w) {
  const r = await w.ledger({ household_id: HH });
  assert.equal(r.ok, true, `ledger: ${JSON.stringify(r)}`);
  return r.data;
}
export const balance = async (w) => (await ledger(w)).balance_paise;
export const debits = async (w) => (await ledger(w)).events.filter((e) => e.type === 'DEBIT' || e.type === 'PAID');

export function assertRefused(r, codes, label = '') {
  assert.equal(r.ok, false, `${label} expected refusal, got ${JSON.stringify(r)}`);
  if (codes) assert.ok(codes.includes(r.error?.code),
    `${label} expected code in [${codes}], got ${r.error?.code} (${JSON.stringify(r)})`);
}
