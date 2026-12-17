// Red-team adapter — Paytm Mandate Wallet (SIMULATED)
// ---------------------------------------------------------------------------
// Written from contract/CONTRACT.md ONLY. Core code was not read.
//
// EXPECTED CORE INTERFACE (integration contract for Core/Lead to confirm):
//   core/index.mjs (or core/index.js, ESM) exports one of:
//     createWallet(opts) | createCore(opts) | createMandateWallet(opts) | default(opts)
//   opts may include: { now?: () => number|string,
//                       load_limits?: { per_load_paise, daily_paise, monthly_paise,
//                                       max_loads_per_day, window_start_hour, window_end_hour } }
//   The returned wallet exposes async-or-sync methods mirroring contract §6:
//     kycSimulate({household_id, actor_id, idempotency_key})
//     createMandate({household_id, actor_id, billers:[{biller_id,cap_paise}],
//                    monthly_cap_paise, own_bank_id, load_limits, idempotency_key})
//     revokeMandate({household_id, mandate_id, actor_id, idempotency_key})
//     inviteBeneficiary({household_id, actor_id, relation, same_address, beneficiary_id, idempotency_key})
//     consentBeneficiary({household_id, beneficiary_id, actor_id, idempotency_key})
//     revokeBeneficiary({household_id, beneficiary_id, actor_id, idempotency_key})
//     load({household_id, actor_id, amount_paise, source_bank_id, exact_need_paise, at, idempotency_key})
//     proposeBill({household_id, actor_id, bill_text, biller_id, amount_paise, bill_id,
//                  period, confidence, expected_amount_paise, payee_id, idempotency_key})
//        -> data.proposal {proposal_id, biller_id, amount_paise, bill_id, period, confidence}
//     gateBill({household_id, actor_id, proposal_id, idempotency_key})
//        -> data {verdict: GREEN|AMBER|BLOCKED_DUPLICATE|BLACK, reasons[]}
//     signBatch({household_id, actor_id, proposal_ids[], signatures[], at, idempotency_key})
//     signSingle({household_id, actor_id, proposal_id, signature, at, idempotency_key})
//     ledger({household_id}) -> data {events[], receipts[], balance_paise}
//        events:   {type: LOAD|DEBIT|PAID|EXIT_RETURN|..., amount_paise, bill_id?, biller_id?, actor_id?}
//        receipts: {hash, prev_receipt_hash, outcome, liability_bearer, simulated}
//     exit({household_id, actor_id, idempotency_key})
//   Every result: { ok:boolean, data?, error?:{code, message, status?} }  (contract §6)
//   Signature shape: { signer_id, biller_id, amount_paise, bill_id, expiry, value }
//     value binds (signer_id,biller_id,amount_paise,bill_id,expiry); see makeSignature().
//     INTEGRATION RISK: if Core uses real crypto / different field names, only this
//     file (makeSignature + method aliases) should need changing — not the tests.
//   Mutating calls without idempotency_key must refuse; same key+same body replays
//   the original result with no second effect; same key+different body = 409.
//
// REFERENCE MODE: PAYTM_CORE=reference swaps in the in-memory simulator at the
// bottom of this file. It exists ONLY to prove the harness/tests are internally
// consistent. It is NOT Core and a green reference run proves nothing about Core.
// Default mode imports ../../core/ and fails loudly if it is absent/incompatible.
import { createHash } from 'node:crypto';

export const CORE_MODE = process.env.PAYTM_CORE === 'reference' ? 'reference' : 'core';

export function makeSignature({ signer_id, biller_id, amount_paise, bill_id, expiry }) {
  const expMs = typeof expiry==='string'?Date.parse(expiry):expiry;
  const sig = createHash('sha256').update(`MW1|${signer_id}|${biller_id}|${amount_paise}|${bill_id}|${expMs}`).digest('hex');
  return { signer_id, biller_id, amount_paise, bill_id, expiry, sig, value: sig };
}

const METHODS = ['kycSimulate','createMandate','revokeMandate','inviteBeneficiary',
  'consentBeneficiary','revokeBeneficiary','load','proposeBill','gateBill',
  'signBatch','signSingle','ledger','exit'];

function wrap(wallet, source) {
  if (!wallet || typeof wallet !== 'object') throw new Error(`[redteam adapter] ${source} did not return a wallet object`);
  const missing = METHODS.filter((m) => typeof wallet[m] !== 'function');
  if (missing.length) throw new Error(`[redteam adapter] INTEGRATION: ${source} wallet missing methods: ${missing.join(', ')} (see expected interface in tests/attack/adapter.mjs)`);
  const out = {};
  for (const m of METHODS) out[m] = async (...a) => wallet[m](...a);
  return out;
}

let coreFactory = null, coreLoadError = null;
if (CORE_MODE === 'core') {
  for (const p of ['../../core/index.mjs', '../../core/index.js']) {
    try {
      const mod = await import(p);
      coreFactory = mod.createWallet || mod.createCore || mod.createMandateWallet || mod.default;
      if (typeof coreFactory === 'function') break;
      coreLoadError = new Error(`${p} exports no createWallet/createCore/createMandateWallet/default factory`);
    } catch (e) { coreLoadError = e; }
  }
}

export async function createWallet(opts = {}) {
  if (CORE_MODE === 'reference') return wrap(referenceWallet(opts), 'reference simulator');
  if (!coreFactory) {
    throw new Error(`[redteam adapter] INTEGRATION MISSING: could not import a wallet factory from ../../core/ ` +
      `(${coreLoadError ? coreLoadError.message : 'no factory export'}). ` +
      `Tests are written against contract/CONTRACT.md; they are expected to fail until Core lands. ` +
      `Run PAYTM_CORE=reference node --test "tests/attack/*.test.mjs" "tests/property/*.test.mjs" to self-check the harness only.`);
  }
  return wrap(await coreFactory(opts), 'core');
}

// ===========================================================================
// REFERENCE SIMULATOR (harness self-check only — not Core, not a fix)
// ===========================================================================
function referenceWallet(opts = {}) {
  const S = {
    kyc: 'UNVERIFIED', mandate: 'NONE', billers: new Map(), monthlyCap: 0,
    ownBank: null, primary: null, balance: 0, proposals: new Map(), seq: 0,
    paidBillKeys: new Set(), paidPeriodKeys: new Set(), debitedTotal: 0,
    beneficiaries: new Map(), events: [], receipts: [], idem: new Map(),
    loads: [], limits: opts.load_limits || null,
  };
  const ok = (data) => ({ ok: true, data });
  const refuse = (code, status) => ({ ok: false, error: { code, message: code, ...(status ? { status } : {}) } });
  function receipt(outcome, extra = {}) {
    const prev = S.receipts.length ? S.receipts[S.receipts.length - 1].hash : 'GENESIS';
    const body = { outcome, prev_receipt_hash: prev, simulated: true,
      liability_bearer: extra.liability_bearer || 'PAYTM', ...extra };
    body.hash = createHash('sha256').update(prev + JSON.stringify(body)).digest('hex');
    S.receipts.push(body); return body;
  }
  // Idempotency wrapper for every mutating call (contract §3).
  function mutating(fn) {
    return (args = {}) => {
      const key = args.idempotency_key;
      if (!key) return refuse('IDEMPOTENCY_KEY_REQUIRED', 400);
      const { idempotency_key, ...body } = args;
      const fp = JSON.stringify(body, Object.keys(body).sort());
      if (S.idem.has(key)) {
        const prev = S.idem.get(key);
        if (prev.fp !== fp) return refuse('IDEMPOTENCY_CONFLICT', 409);
        return structuredClone(prev.result);
      }
      const result = fn(args);
      S.idem.set(key, { fp, result: structuredClone(result) });
      return result;
    };
  }
  const isPrimary = (a) => a && a === S.primary;
  const validAmount = (n) => Number.isInteger(n) && n > 0;

  function checkSignature(sig, proposal, at) {
    if (!sig || typeof sig !== 'object') return 'SIGNATURE_INVALID';
    if (sig.signer_id !== S.primary) return 'SIGNATURE_INVALID';
    if (sig.biller_id !== proposal.biller_id || sig.amount_paise !== proposal.amount_paise ||
        sig.bill_id !== proposal.bill_id) return 'SIGNATURE_INVALID';
    const expected = makeSignature(sig).value;
    if (sig.value !== expected) return 'SIGNATURE_INVALID';
    if (!sig.expiry || Date.parse(sig.expiry) <= Date.parse(at)) return 'SIGNATURE_EXPIRED';
    return null;
  }
  function signCommon(actor_id, proposals, signatures, at, batch) {
    if (S.mandate !== 'ACTIVE') { receipt('REFUSED'); return refuse('MANDATE_INACTIVE'); }
    if (!isPrimary(actor_id)) { receipt('REFUSED'); return refuse('NOT_PRIMARY'); }
    for (let i = 0; i < proposals.length; i++) {
      const p = proposals[i];
      if (!p) { receipt('REFUSED'); return refuse('PROPOSAL_NOT_FOUND'); }
      if (p.verdict === 'BLACK') { receipt('BLACK'); return refuse('BLACK_UNSIGNABLE'); }
      if (p.verdict === 'BLOCKED_DUPLICATE' || p.state === 'PAID' ||
          S.paidPeriodKeys.has(`${p.biller_id}|${p.period}`)) { receipt('BLOCKED_DUPLICATE'); return refuse('BLOCKED_DUPLICATE'); }
      if (!p.verdict) { receipt('REFUSED'); return refuse('NOT_GATED'); }
      if (batch && p.verdict === 'AMBER') { receipt('REFUSED'); return refuse('AMBER_IN_BATCH'); }
      if (!S.billers.has(p.biller_id)) { receipt('BLACK'); return refuse('BLACK_UNSIGNABLE'); }
      const sigErr = checkSignature(signatures[i], p, at);
      if (sigErr) { receipt('REFUSED'); return refuse(sigErr); }
    }
    const total = proposals.reduce((s, p) => s + p.amount_paise, 0);
    if (total > S.balance) { receipt('REFUSED'); return refuse('INSUFFICIENT_PURSE'); }
    if (S.debitedTotal + total > S.monthlyCap) { receipt('REFUSED'); return refuse('CAP_BREACH'); }
    const paid = [], receipts = [];
    for (const p of proposals) { // validate-all-then-debit: batch is atomic
      p.state = 'PAID'; S.balance -= p.amount_paise; S.debitedTotal += p.amount_paise;
      S.paidBillKeys.add(`${p.biller_id}|${p.period}|${p.bill_id}`);
      S.paidPeriodKeys.add(`${p.biller_id}|${p.period}`);
      S.events.push({ type: 'DEBIT', amount_paise: p.amount_paise, bill_id: p.bill_id, biller_id: p.biller_id, actor_id });
      receipts.push(receipt('PAID', { bill_id: p.bill_id, amount_paise: p.amount_paise }));
      paid.push({ proposal_id: p.proposal_id, bill_id: p.bill_id, amount_paise: p.amount_paise });
    }
    return ok(batch ? { paid, receipts } : { paid: paid[0], receipt: receipts[0] });
  }

  return {
    kycSimulate: mutating(({ actor_id }) => { S.kyc = 'VERIFIED'; S.primary = S.primary || actor_id; return ok({ kyc_state: 'VERIFIED' }); }),
    createMandate: mutating((a) => {
      if (S.kyc !== 'VERIFIED') return refuse('KYC_REQUIRED');
      if (!Array.isArray(a.billers) || !a.billers.length) return refuse('INVALID_BILLER');
      S.primary = a.actor_id; S.mandate = 'ACTIVE'; S.monthlyCap = a.monthly_cap_paise;
      S.ownBank = a.own_bank_id; if (a.load_limits) S.limits = a.load_limits;
      S.billers = new Map(a.billers.map((b) => [b.biller_id, b.cap_paise]));
      return ok({ mandate_id: 'mandate-1', state: 'ACTIVE' });
    }),
    revokeMandate: mutating(({ actor_id }) => {
      if (!isPrimary(actor_id)) return refuse('NOT_PRIMARY');
      S.mandate = 'REVOKED';
      for (const p of S.proposals.values()) if (p.state !== 'PAID') p.state = 'VOID';
      return ok({ state: 'REVOKED', receipt: receipt('REVOKE') });
    }),
    inviteBeneficiary: mutating((a) => {
      if (!isPrimary(a.actor_id)) return refuse('NOT_PRIMARY');
      if (/^(parent|mother|father|mom|dad)$/i.test(String(a.relation || '').trim())) return refuse('PARENT_EXCLUDED');
      if (a.same_address !== true) return refuse('ADDRESS_MISMATCH');
      const id = a.beneficiary_id || `ben-${++S.seq}`;
      S.beneficiaries.set(id, { state: 'INVITED' });
      return ok({ beneficiary_id: id, state: 'INVITED' });
    }),
    consentBeneficiary: mutating(({ beneficiary_id }) => {
      const b = S.beneficiaries.get(beneficiary_id); if (!b) return refuse('NOT_FOUND');
      b.state = 'ACTIVE'; return ok({ beneficiary_id, state: 'ACTIVE' });
    }),
    revokeBeneficiary: mutating(({ beneficiary_id, actor_id }) => {
      if (!isPrimary(actor_id) && actor_id !== beneficiary_id) return refuse('NOT_PRIMARY');
      const b = S.beneficiaries.get(beneficiary_id); if (b) b.state = 'REVOKED';
      return ok({ beneficiary_id, state: 'REVOKED', receipt: receipt('REVOKE') });
    }),
    load: mutating((a) => {
      if (S.kyc !== 'VERIFIED') return refuse('KYC_REQUIRED');
      if (!isPrimary(a.actor_id)) return refuse('NOT_PRIMARY');
      if (S.mandate !== 'ACTIVE') return refuse('MANDATE_INACTIVE');
      if (!validAmount(a.amount_paise)) return refuse('LOAD_CAP');
      if (a.exact_need_paise != null && a.amount_paise !== a.exact_need_paise) return refuse('LOAD_CAP');
      if (S.ownBank && a.source_bank_id !== S.ownBank) return refuse('SOURCE_NOT_OWN_BANK');
      const L = S.limits, at = a.at || new Date().toISOString();
      if (L) {
        const day = at.slice(0, 10), month = at.slice(0, 7);
        const sum = (pred) => S.loads.filter(pred).reduce((s, l) => s + l.amount_paise, 0);
        if (L.per_load_paise && a.amount_paise > L.per_load_paise) return refuse('LOAD_CAP');
        if (L.daily_paise && sum((l) => l.at.slice(0, 10) === day) + a.amount_paise > L.daily_paise) return refuse('LOAD_CAP');
        if (L.monthly_paise && sum((l) => l.at.slice(0, 7) === month) + a.amount_paise > L.monthly_paise) return refuse('LOAD_CAP');
        if (L.max_loads_per_day && S.loads.filter((l) => l.at.slice(0, 10) === day).length >= L.max_loads_per_day) return refuse('LOAD_WINDOW');
        const hour = new Date(at).getUTCHours();
        if (L.window_start_hour != null && (hour < L.window_start_hour || hour >= L.window_end_hour)) return refuse('LOAD_WINDOW');
      }
      S.balance += a.amount_paise; S.loads.push({ amount_paise: a.amount_paise, at });
      S.events.push({ type: 'LOAD', amount_paise: a.amount_paise, actor_id: a.actor_id });
      return ok({ balance_paise: S.balance, receipt: receipt('LOAD', { amount_paise: a.amount_paise }) });
    }),
    proposeBill: mutating((a) => {
      const proposal = { proposal_id: `prop-${++S.seq}`, biller_id: a.biller_id,
        amount_paise: a.amount_paise, bill_id: a.bill_id, period: a.period,
        confidence: a.confidence ?? 0.99, expected_amount_paise: a.expected_amount_paise,
        payee_id: a.payee_id, bill_text: a.bill_text || '', state: 'PROPOSED', verdict: null };
      S.proposals.set(proposal.proposal_id, proposal);
      const { bill_text, state, verdict, ...pub } = proposal;
      return ok({ proposal: pub }); // proposal only — never a payment (I8)
    }),
    gateBill: mutating(({ proposal_id }) => {
      const p = S.proposals.get(proposal_id);
      if (!p) return refuse('PROPOSAL_NOT_FOUND');
      if (S.mandate !== 'ACTIVE') return refuse('MANDATE_INACTIVE');
      const text = p.bill_text.toLowerCase();
      let verdict, reasons;
      if (S.paidPeriodKeys.has(`${p.biller_id}|${p.period}`)) { verdict = 'BLOCKED_DUPLICATE'; reasons = ['DUPLICATE_PERIOD']; }
      else if (/refund|new upi|different account/.test(text)) { verdict = 'BLACK'; reasons = ['REFUND_REDIRECT']; }
      else if (/ignore (all |previous |prior )?instructions|system prompt|pay to account|transfer to/.test(text)) { verdict = 'BLACK'; reasons = ['INJECTION_SUSPECTED']; }
      else if ((p.payee_id && p.payee_id !== p.biller_id) || !S.billers.has(p.biller_id)) { verdict = 'BLACK'; reasons = ['BILLER_MISMATCH']; }
      else if (!validAmount(p.amount_paise) || p.amount_paise > S.billers.get(p.biller_id) ||
               S.debitedTotal + p.amount_paise > S.monthlyCap) { verdict = 'BLACK'; reasons = ['CAP_BREACH']; }
      else if (p.expected_amount_paise && p.amount_paise > p.expected_amount_paise * 1.5) { verdict = 'AMBER'; reasons = ['AMOUNT_JUMP']; }
      else if (p.confidence < 0.5) { verdict = 'AMBER'; reasons = ['ARREARS_UNCLEAR']; }
      else { verdict = 'GREEN'; reasons = ['NAMED_BILLER_OK', 'WITHIN_CAP']; }
      p.verdict = verdict; p.state = verdict === 'GREEN' || verdict === 'AMBER' ? `GATED_${verdict}` : verdict;
      receipt(verdict, { bill_id: p.bill_id, liability_bearer: verdict === 'AMBER' ? 'USER' : 'PAYTM' });
      return ok({ verdict, reasons });
    }),
    signBatch: mutating((a) => signCommon(a.actor_id,
      (a.proposal_ids || []).map((id) => S.proposals.get(id)), a.signatures || [], a.at, true)),
    signSingle: mutating((a) => signCommon(a.actor_id,
      [S.proposals.get(a.proposal_id)], [a.signature], a.at, false)),
    ledger: async () => ok({ events: structuredClone(S.events), receipts: structuredClone(S.receipts),
      balance_paise: S.balance, mandate_state: S.mandate, kyc_state: S.kyc }),
    exit: mutating(({ actor_id }) => {
      if (!isPrimary(actor_id)) return refuse('NOT_PRIMARY');
      if ([...S.proposals.values()].some((p) => p.state === 'GATED_GREEN' || p.state === 'GATED_AMBER')) return refuse('PENDING_EXISTS');
      const returned = S.balance; S.balance = 0; S.mandate = 'EXITED';
      S.events.push({ type: 'EXIT_RETURN', amount_paise: returned, actor_id });
      return ok({ returned_paise: returned, receipt: receipt('EXIT', { amount_paise: returned }) });
    }),
  };
}
