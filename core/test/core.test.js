import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../index.js';

const T0 = Date.parse('2026-12-19T10:00:00+05:30');
let tick = 0;
const now = () => T0 + (++tick) * 1000;

// Ready household: KYC VERIFIED, mandate electricity/water/broadband, own bank locked.
function ready() { tick = 0; return C.seedDemoState({ mode: 'ready', now: T0 }); }
function load(s, amt = 283_900, extra = {}) {
  const r = C.loadPurse(s, { now: now(), amount_paise: amt, source_bank_id: 'own-bank', ...extra });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.state;
}
function proposeGate(s, bill) {
  const p = C.proposeBill(s, { now: now(), period: '2026-12', ...bill });
  assert.equal(p.ok, true, JSON.stringify(p.error));
  const g = C.gateProposal(p.state, { now: now(), proposal_id: p.data.proposal.proposal_id });
  return { state: g.state, id: p.data.proposal.proposal_id, gate: g };
}
function sign(s, id, extra = {}) {
  const prep = C.prepareSigning(s, { now: now(), proposal_id: id });
  assert.equal(prep.ok, true, JSON.stringify(prep.error));
  return C.createSignature({ ...prep.data.signing_payload, ...extra });
}
const elec = { biller_id: 'electricity', amount_paise: 145_000, bill_id: 'ELEC-DEC-1' };
const water = { biller_id: 'water', amount_paise: 39_900, bill_id: 'WAT-DEC-1' };
const bb = { biller_id: 'broadband', amount_paise: 99_000, bill_id: 'BB-DEC-1' };

test('hash: sha256 known vectors', () => {
  assert.equal(C.sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(C.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('happy path: exact load ₹2,839, 3 GREEN batch sign, balance 0, chains verify', () => {
  let s = load(ready());
  const ids = [];
  for (const b of [elec, water, bb]) {
    const r = proposeGate(s, b); s = r.state; ids.push(r.id);
    assert.equal(r.gate.data.verdict, 'GREEN');
    assert.deepEqual(r.gate.data.reasons, ['NAMED_BILLER_OK', 'WITHIN_CAP']);
  }
  const sigs = ids.map((id) => sign(s, id));
  const paid = C.signBatch(s, { now: now(), proposal_ids: ids, signatures: sigs });
  assert.equal(paid.ok, true, JSON.stringify(paid.error));
  assert.equal(paid.data.paid.length, 3);
  assert.equal(paid.data.balance_paise, 0);
  assert.equal(C.verifyChains(paid.state).ok, true, C.verifyChains(paid.state).errors.join(';'));
  assert.ok(paid.data.receipts.every((r) => r.simulated && r.receipt_hash && r.prev_receipt_hash));
});

test('I1 no debit without valid signature + active mandate naming biller within cap', () => {
  let s = load(ready());
  const r = proposeGate(s, elec); s = r.state;
  const noSig = C.signSingle(s, { now: now(), proposal_id: r.id, signature: null });
  assert.equal(noSig.ok, false); assert.equal(C.balancePaise(noSig.state), 283_900);
  const unnamed = proposeGate(s, { biller_id: 'unknown-shop', amount_paise: 100, bill_id: 'X1' });
  assert.equal(unnamed.gate.data.verdict, 'BLACK');
  assert.ok(unnamed.gate.data.reasons.includes('NEW_BILLER'));
  const overCap = proposeGate(s, { biller_id: 'water', amount_paise: 90_001, bill_id: 'W-OVER' });
  assert.equal(overCap.gate.data.verdict, 'BLACK');
  assert.ok(overCap.gate.data.reasons.includes('CAP_BREACH'));
});

test('I2 purse never negative: insufficient purse refuses whole batch atomically', () => {
  let s = load(ready(), 100_000);
  const a = proposeGate(s, elec); s = a.state;
  const b = proposeGate(s, water); s = b.state;
  const r = C.signBatch(s, { now: now(), proposal_ids: [a.id, b.id], signatures: [sign(s, a.id), sign(s, b.id)] });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INSUFFICIENT_PURSE');
  assert.equal(C.balancePaise(r.state), 100_000); // no partial debit
});

test('I3 duplicate paid at most once: re-propose same bill BLOCKED, re-sign refused', () => {
  let s = load(ready());
  const a = proposeGate(s, elec); s = a.state;
  s = C.signSingle(s, { now: now(), proposal_id: a.id, signature: sign(s, a.id) }).state;
  const bal = C.balancePaise(s);
  const dup = proposeGate(s, elec); s = dup.state;
  assert.equal(dup.gate.data.verdict, 'BLOCKED_DUPLICATE');
  assert.ok(dup.gate.data.receipt.dispute_path);
  const forged = C.createSignature({ signer_id: 'primary-demo', biller_id: 'electricity', amount_paise: 145_000, bill_id: 'ELEC-DEC-1', expiry: now() + 60_000 });
  const resign = C.signSingle(s, { now: now(), proposal_id: a.id, signature: forged });
  const signDup = C.signSingle(s, { now: now(), proposal_id: dup.id, signature: forged });
  assert.equal(signDup.ok, false);
  assert.equal(resign.ok, false);
  assert.equal(C.balancePaise(resign.state), bal);
});

test('I4 AMBER amount jump: never in batch, separate sign works, user-bears receipt', () => {
  let s = load(ready(), 283_900);
  const jump = proposeGate(s, { biller_id: 'electricity', amount_paise: 350_001, bill_id: 'ELEC-JUMP' });
  // over cap is BLACK; within-cap jump below is AMBER:
  assert.equal(jump.gate.data.verdict, 'BLACK');
  const amber = proposeGate(jump.state, { biller_id: 'broadband', amount_paise: 119_000, bill_id: 'BB-JUMP', expected_paise: 60_000 });
  s = amber.state;
  assert.equal(amber.gate.data.verdict, 'AMBER');
  assert.ok(amber.gate.data.reasons.includes('AMOUNT_JUMP'));
  const batch = C.signBatch(s, { now: now(), proposal_ids: [amber.id], signatures: [sign(s, amber.id)] });
  assert.equal(batch.ok, false); assert.equal(batch.error.code, 'AMBER_IN_BATCH');
  const single = C.signSingle(batch.state, { now: now(), proposal_id: amber.id, signature: sign(batch.state, amber.id) });
  assert.equal(single.ok, true, JSON.stringify(single.error));
  assert.match(single.data.receipt.liability, /user bears/);
});

test('I5 BLACK cannot be signed: refund redirect / injection / mismatch, no API path', () => {
  let s = load(ready());
  for (const signals of [{ refund_redirect: true }, { injection_suspected: true }, { biller_mismatch: true }]) {
    const r = proposeGate(s, { ...water, bill_id: 'W-' + Object.keys(signals)[0], signals });
    s = r.state;
    assert.equal(r.gate.data.verdict, 'BLACK');
    const prep = C.prepareSigning(s, { now: now(), proposal_id: r.id });
    assert.equal(prep.ok, false); assert.equal(prep.error.code, 'BLACK_UNSIGNABLE');
    const forged = C.createSignature({ signer_id: 'primary-demo', biller_id: 'water', amount_paise: 39_900, bill_id: r.state.proposals[r.id].bill_id, expiry: now() + 60_000 });
    const attempt = C.signSingle(s, { now: now(), proposal_id: r.id, signature: forged });
    assert.equal(attempt.ok, false); assert.equal(attempt.error.code, 'BLACK_UNSIGNABLE');
    const batchAttempt = C.signBatch(s, { now: now(), proposal_ids: [r.id], signatures: [forged] });
    assert.equal(batchAttempt.ok, false);
  }
  assert.equal(C.balancePaise(s), 283_900);
});

test('I6 no loading without full KYC', () => {
  const fresh = C.seedDemoState({ mode: 'fresh', now: T0 });
  const r = C.loadPurse(fresh, { now: now(), amount_paise: 1000, source_bank_id: 'own-bank' });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'KYC_REQUIRED');
  const incomplete = C.simulateKyc(fresh, { now: now(), complete: false });
  assert.equal(incomplete.error.code, 'KYC_INCOMPLETE');
  assert.equal(incomplete.state.kyc_state, 'KYC_PENDING');
  const suspended = C.suspendKyc(ready(), { now: now() });
  assert.equal(C.loadPurse(suspended.state, { now: now(), amount_paise: 1000, source_bank_id: 'own-bank' }).error.code, 'KYC_REQUIRED');
});

test('I7 revoke kills pending, no debit after revoke/exit', () => {
  let s = load(ready());
  const a = proposeGate(s, elec); s = a.state;
  const sig = sign(s, a.id);
  const rev = C.revokeMandate(s, { now: now() });
  assert.equal(rev.ok, true); assert.deepEqual(rev.data.voided_proposal_ids, [a.id]);
  const attempt = C.signSingle(rev.state, { now: now(), proposal_id: a.id, signature: sig });
  assert.equal(attempt.ok, false); assert.equal(attempt.error.code, 'MANDATE_INACTIVE');
  assert.equal(C.loadPurse(rev.state, { now: now(), amount_paise: 100, source_bank_id: 'own-bank' }).ok, false);
  const exit = C.exitHousehold(rev.state, { now: now() });
  assert.equal(exit.ok, true); assert.equal(exit.data.returned_paise, 283_900);
  assert.equal(C.balancePaise(exit.state), 0);
});

test('exit blocked while pending exists', () => {
  let s = load(ready());
  const a = proposeGate(s, elec); s = a.state;
  const r = C.exitHousehold(s, { now: now() });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'PENDING_EXISTS');
});

test('I8 AI proposal has no direct path to payment (ungated sign refused)', () => {
  let s = load(ready());
  const p = C.proposeBill(s, { now: now(), ...elec, period: '2026-12', source: 'AI_PROPOSAL' });
  s = p.state;
  assert.equal(C.balancePaise(s), 283_900); // proposing never debits
  const forged = C.createSignature({ signer_id: 'primary-demo', biller_id: 'electricity', amount_paise: 145_000, bill_id: 'ELEC-DEC-1', expiry: now() + 60_000 });
  const r = C.signSingle(s, { now: now(), proposal_id: p.data.proposal.proposal_id, signature: forged });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'NOT_GATED');
});

test('I9 beneficiary cannot load/sign/withdraw; parents excluded; caps do not multiply', () => {
  let s = load(ready());
  const parent = C.inviteBeneficiary(s, { now: now(), relation: 'mother', same_address: true });
  assert.equal(parent.ok, false); assert.equal(parent.error.code, 'PARENT_EXCLUDED');
  assert.equal(parent.state.excluded_parent_count, 1);
  s = parent.state;
  const inv = C.inviteBeneficiary(s, { now: now(), relation: 'spouse', same_address: true });
  assert.equal(inv.ok, true); s = inv.state;
  const bid = inv.data.beneficiary_id;
  assert.equal(C.inviteBeneficiary(s, { now: now(), relation: 'partner', same_address: false }).error.code, 'ADDRESS_MISMATCH');
  s = C.consentBeneficiary(s, { now: now(), beneficiary_id: bid }).state;
  assert.equal(C.loadPurse(s, { now: now(), actor_id: bid, amount_paise: 100, source_bank_id: 'own-bank' }).error.code, 'NOT_PRIMARY');
  assert.equal(C.exitHousehold(s, { now: now(), actor_id: bid }).error.code, 'NOT_PRIMARY');
  const a = proposeGate(s, elec); s = a.state;
  assert.equal(C.prepareSigning(s, { now: now(), actor_id: bid, proposal_id: a.id }).error.code, 'NOT_PRIMARY');
  const benSig = C.createSignature({ signer_id: bid, biller_id: 'electricity', amount_paise: 145_000, bill_id: 'ELEC-DEC-1', expiry: now() + 60_000 });
  assert.equal(C.signSingle(s, { now: now(), actor_id: bid, proposal_id: a.id, signature: benSig }).ok, false);
  // caps unchanged after adding beneficiary: purse cap still monthly cap
  const capBefore = s.mandate.monthly_cap_paise;
  const rev = C.revokeBeneficiary(s, { now: now(), beneficiary_id: bid });
  assert.equal(rev.state.mandate.monthly_cap_paise, capBefore);
  assert.equal(rev.data.caps_unchanged, true);
});

test('I10 load guardrails: caps, source lock, exact-need, frequency, window, float money', () => {
  const s = ready();
  assert.equal(C.loadPurse(s, { now: now(), amount_paise: 100.5, source_bank_id: 'own-bank' }).error.code, 'INVALID_AMOUNT');
  assert.equal(C.loadPurse(s, { now: now(), amount_paise: 1000, source_bank_id: 'someone-elses-bank' }).error.code, 'SOURCE_NOT_OWN_BANK');
  assert.equal(C.loadPurse(s, { now: now(), amount_paise: 500_001, source_bank_id: 'own-bank' }).error.code, 'LOAD_CAP');
  assert.equal(C.loadPurse(s, { now: now(), amount_paise: 1000, exact_need_paise: 2000, source_bank_id: 'own-bank' }).error.code, 'EXACT_NEED_MISMATCH');
  // exact-need against gated bills
  let s2 = proposeGate(ready(), elec).state;
  assert.equal(C.loadPurse(s2, { now: now(), amount_paise: 1000, source_bank_id: 'own-bank' }).error.code, 'EXACT_NEED_MISMATCH');
  assert.equal(C.loadPurse(s2, { now: now(), amount_paise: 145_000, source_bank_id: 'own-bank' }).ok, true);
  // frequency bound
  let s3 = C.createHousehold({ own_bank_id: 'b', config: { max_loads_per_day: 2, per_load_cap_paise: 10_000, daily_load_cap_paise: 10_000 } });
  s3 = C.simulateKyc(s3, { now: now() }).state;
  s3 = C.createMandate(s3, { now: now(), monthly_cap_paise: 100_000, billers: [{ biller_id: 'water', cap_paise: 50_000 }] }).state;
  s3 = C.loadPurse(s3, { now: now(), amount_paise: 100, source_bank_id: 'b' }).state;
  s3 = C.loadPurse(s3, { now: now(), amount_paise: 100, source_bank_id: 'b' }).state;
  assert.equal(C.loadPurse(s3, { now: now(), amount_paise: 100, source_bank_id: 'b' }).error.code, 'LOAD_WINDOW');
  // time window (IST hour at T0 is 10; window 22..23 excludes it)
  let s4 = C.createHousehold({ own_bank_id: 'b', config: { load_window_start_hour_ist: 22, load_window_end_hour_ist: 23 } });
  s4 = C.simulateKyc(s4, { now: T0 }).state;
  s4 = C.createMandate(s4, { now: T0, monthly_cap_paise: 100_000, billers: [{ biller_id: 'water', cap_paise: 50_000 }] }).state;
  assert.equal(C.loadPurse(s4, { now: T0, amount_paise: 100, source_bank_id: 'b' }).error.code, 'LOAD_WINDOW');
});

test('I11 every outcome emits hash-chained liability receipt; tamper/fork detected', () => {
  let s = load(ready());
  const g = proposeGate(s, elec); s = g.state;
  const d = proposeGate(s, { ...water, signals: { injection_suspected: true } }); s = d.state;
  const paid = C.signSingle(s, { now: now(), proposal_id: g.id, signature: sign(s, g.id) }); s = paid.state;
  const rev = C.revokeMandate(s, { now: now() }); s = rev.state;
  const outcomes = s.receipts.map((r) => r.outcome);
  for (const o of ['LOADED', 'GREEN', 'BLACK', 'PAID', 'REVOKED']) assert.ok(outcomes.includes(o), o);
  assert.equal(C.verifyChains(s).ok, true);
  const tampered = JSON.parse(JSON.stringify(s));
  tampered.receipts[1].amount_paise += 1;
  assert.equal(C.verifyChains(tampered).ok, false);
  const forked = JSON.parse(JSON.stringify(s));
  forked.receipts.push({ ...forked.receipts[forked.receipts.length - 1] });
  assert.equal(C.verifyChains(forked).ok, false);
});

test('I12 signature expiry + altered fields refused, no debit', () => {
  let s = load(ready());
  const a = proposeGate(s, elec); s = a.state;
  const prep = C.prepareSigning(s, { now: T0, proposal_id: a.id });
  const sig = C.createSignature(prep.data.signing_payload);
  const expired = C.signSingle(s, { now: prep.data.signing_payload.expiry + 1, proposal_id: a.id, signature: sig });
  assert.equal(expired.ok, false); assert.equal(expired.error.code, 'SIGNATURE_EXPIRED');
  const alteredAmt = C.signSingle(s, { now: now(), proposal_id: a.id, signature: { ...sig, amount_paise: 1 } });
  assert.equal(alteredAmt.error.code, 'SIGNATURE_INVALID');
  const alteredBiller = C.signSingle(s, { now: now(), proposal_id: a.id, signature: { ...sig, biller_id: 'water' } });
  assert.equal(alteredBiller.error.code, 'SIGNATURE_INVALID');
  const resignedWrongAmt = C.createSignature({ ...prep.data.signing_payload, amount_paise: 1 });
  assert.equal(C.signSingle(s, { now: now(), proposal_id: a.id, signature: resignedWrongAmt }).error.code, 'SIGNATURE_INVALID');
  assert.equal(C.balancePaise(s), 283_900);
});

test('idempotency: same key+body replays no second debit; diff body 409; missing key 400', () => {
  let s = load(ready());
  const a = proposeGate(s, elec); s = a.state;
  const body = { proposal_id: a.id };
  const cmd = (st) => C.signSingle(st, { now: now(), proposal_id: a.id, signature: sign(st, a.id) });
  // signature differs per call inside cmd, but idempotency stores first response
  const first = C.executeIdempotent(s, 'key-1', body, cmd);
  assert.equal(first.ok, true);
  const replay = C.executeIdempotent(first.state, 'key-1', body, cmd);
  assert.equal(replay.replayed, true);
  assert.equal(C.balancePaise(replay.state), 283_900 - 145_000);
  const conflict = C.executeIdempotent(first.state, 'key-1', { proposal_id: 'other' }, cmd);
  assert.equal(conflict.ok, false); assert.equal(conflict.status, 409);
  assert.equal(C.executeIdempotent(s, null, body, cmd).status, 400);
});

test('purity: input state never mutated', () => {
  const s = ready();
  const snapshot = JSON.stringify(s);
  load(s);
  proposeGate(s, elec);
  assert.equal(JSON.stringify(s), snapshot);
});
