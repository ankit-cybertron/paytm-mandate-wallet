// Merchant lane tests (19 Dec demo, SIMULATED): receipts, own-verified-bank
// settlement, suspicious freeze/quarantine cooldown, dispute/double-charge,
// liability receipts on the same hash chain as the personal purse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../index.js';

const NOW = Date.parse('2026-12-19T10:00:00.000Z');
const onboard = (s = C.seedDemoState({ now: NOW })) => {
  const r = C.onboardMerchant(s, {
    now: NOW, merchant_id: 'merchant-demo-1', display_name: 'Kirana demo store (simulated)',
    merchant_kyc_state: 'VERIFIED', verified_bank_id: 'merchant-own-bank', typical_txn_paise: 85_000,
  });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.state;
};
const sale = (s, txn_id, order_id, amount_paise, extra = {}) => {
  const r = C.recordMerchantTxn(s, { now: NOW, txn_id, order_id, amount_paise, customer_ref: 'cust-****4821', source_ref: 'cust-bank-4821', ...extra });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r;
};

test('merchant onboarding gates: KYC + own verified bank required, receipt emitted', () => {
  const s0 = C.seedDemoState({ now: NOW });
  const noKyc = C.onboardMerchant(s0, { now: NOW, verified_bank_id: 'merchant-own-bank' });
  assert.equal(noKyc.ok, false); assert.equal(noKyc.error.code, 'MERCHANT_KYC_REQUIRED');
  assert.ok(noKyc.data.receipt.receipt_hash);
  const noBank = C.onboardMerchant(s0, { now: NOW, merchant_kyc_state: 'VERIFIED' });
  assert.equal(noBank.error.code, 'VERIFIED_BANK_REQUIRED');
  const early = C.recordMerchantTxn(s0, { now: NOW, order_id: 'ORD-1', amount_paise: 85_000 });
  assert.equal(early.error.code, 'MERCHANT_NOT_ONBOARDED');
  const s = onboard();
  assert.equal(C.merchantSummary(s).status, 'ACTIVE');
  assert.equal(C.onboardMerchant(s, { now: NOW, merchant_kyc_state: 'VERIFIED', verified_bank_id: 'x' }).error.code, 'MERCHANT_EXISTS');
});

test('merchant receipts: normal sales available, purse untouched, liability = Paytm', () => {
  let s = onboard();
  const purseBefore = C.balancePaise(s);
  for (const [id, ord, amt] of [['mtxn-1', 'ORD-101', 85_000], ['mtxn-2', 'ORD-102', 124_000], ['mtxn-3', 'ORD-103', 49_900]]) {
    const r = sale(s, id, ord, amt); s = r.state;
    assert.equal(r.data.transaction.state, 'RECEIVED');
    assert.equal(r.data.receipt.type, 'MERCHANT_RECEIPT');
    assert.match(r.data.receipt.liability, /Paytm bears/);
    assert.equal(r.data.receipt.simulated, true);
  }
  const sum = C.merchantSummary(s);
  assert.equal(sum.available_paise, 258_900);
  assert.equal(sum.gross_paise, 258_900);
  assert.equal(C.balancePaise(s), purseBefore, 'merchant money never moves the household purse');
  assert.equal(C.verifyChains(s).ok, true, JSON.stringify(C.verifyChains(s).errors));
  const float = C.recordMerchantTxn(s, { now: NOW, order_id: 'ORD-F', amount_paise: 10.5 });
  assert.equal(float.error.code, 'INVALID_MERCHANT_TXN');
});

test('double-charge: same order presented again blocked, ₹0 second debit, receipt', () => {
  let s = onboard();
  s = sale(s, 'mtxn-2', 'ORD-102', 124_000).state;
  const dup = C.recordMerchantTxn(s, { now: NOW, txn_id: 'mtxn-2-retry', order_id: 'ORD-102', amount_paise: 124_000 });
  assert.equal(dup.ok, false); assert.equal(dup.error.code, 'DUPLICATE_CHARGE');
  assert.equal(dup.data.receipt.type, 'MERCHANT_DUPLICATE_BLOCKED');
  assert.match(dup.data.receipt.liability, /merchant bears/);
  assert.equal(C.merchantSummary(dup.state).available_paise, 124_000, 'no second receivable');
  assert.equal(Object.keys(dup.state.merchant.transactions).length, 1);
});

test('dispute/double-charge: hold + provisional credit, refund only to original source, merchant bears', () => {
  let s = onboard();
  s = sale(s, 'mtxn-1', 'ORD-101', 85_000).state;
  s = sale(s, 'mtxn-3', 'ORD-103', 49_900).state;
  const d = C.disputeMerchantTxn(s, { now: NOW, txn_id: 'mtxn-3', reason: 'double_charge' });
  assert.equal(d.ok, true, JSON.stringify(d.error)); s = d.state;
  assert.equal(d.data.dispute.provisional_credit_paise, 49_900);
  assert.equal(C.merchantSummary(s).available_paise, 85_000, 'disputed amount held out of settlement');
  assert.equal(C.merchantSummary(s).disputed_paise, 49_900);
  const redirect = C.resolveMerchantDispute(s, { now: NOW, dispute_id: d.data.dispute.dispute_id, outcome: 'confirmed_double_charge', refund_destination_id: 'attacker-upi' });
  assert.equal(redirect.ok, false); assert.equal(redirect.error.code, 'REFUND_REDIRECT');
  const resolved = C.resolveMerchantDispute(redirect.state, { now: NOW, dispute_id: d.data.dispute.dispute_id, outcome: 'confirmed_double_charge' });
  assert.equal(resolved.ok, true, JSON.stringify(resolved.error));
  assert.equal(resolved.data.receipt.outcome, 'REFUNDED_TO_ORIGINAL_SOURCE');
  assert.equal(resolved.data.receipt.refund_destination_id, 'cust-bank-4821');
  assert.match(resolved.data.receipt.liability, /merchant bears/);
  const sum = C.merchantSummary(resolved.state);
  assert.equal(sum.refunded_paise, 49_900); assert.equal(sum.disputed_paise, 0);
  assert.equal(C.verifyChains(resolved.state).ok, true);
});

test('settlement only to own verified bank; other bank refused ₹0 with receipt', () => {
  let s = onboard();
  s = sale(s, 'mtxn-1', 'ORD-101', 85_000).state;
  s = sale(s, 'mtxn-2', 'ORD-102', 124_000).state;
  const wrong = C.settleMerchant(s, { now: NOW, destination_bank_id: 'someone-elses-bank' });
  assert.equal(wrong.ok, false); assert.equal(wrong.error.code, 'SETTLEMENT_NOT_OWN_BANK');
  assert.equal(wrong.data.receipt.type, 'MERCHANT_SETTLEMENT_REFUSED');
  assert.equal(C.merchantSummary(wrong.state).available_paise, 209_000, 'nothing settled to wrong bank');
  const partial = C.settleMerchant(wrong.state, { now: NOW, destination_bank_id: 'merchant-own-bank', amount_paise: 100 });
  assert.equal(partial.error.code, 'SETTLEMENT_AMOUNT_MISMATCH');
  const settled = C.settleMerchant(partial.state, { now: NOW, destination_bank_id: 'merchant-own-bank' });
  assert.equal(settled.ok, true, JSON.stringify(settled.error));
  assert.equal(settled.data.settlement.amount_paise, 209_000);
  assert.equal(settled.data.settlement.destination_bank_id, 'merchant-own-bank');
  assert.deepEqual(settled.data.settlement.txn_ids.sort(), ['mtxn-1', 'mtxn-2']);
  assert.match(settled.data.receipt.liability, /Paytm bears/);
  assert.equal(C.merchantSummary(settled.state).available_paise, 0);
  assert.equal(C.settleMerchant(settled.state, { now: NOW, destination_bank_id: 'merchant-own-bank' }).error.code, 'NOTHING_TO_SETTLE');
  assert.equal(C.verifyChains(settled.state).ok, true);
});

test('suspicious freeze/quarantine cooldown: quarantined, settlement blocked, early release refused, release after cooldown+review', () => {
  let s = onboard();
  s = sale(s, 'mtxn-1', 'ORD-101', 85_000).state;
  const bad = sale(s, 'mtxn-4', 'ORD-104', 4_800_000, { signals: { settlement_redirect_attempt: true, velocity_burst: true } });
  s = bad.state;
  assert.equal(bad.data.transaction.state, 'QUARANTINED');
  assert.ok(bad.data.transaction.reasons.includes('AMOUNT_ANOMALY'));
  assert.ok(bad.data.transaction.reasons.includes('SETTLEMENT_REDIRECT_ATTEMPT'));
  assert.equal(bad.data.receipt.type, 'MERCHANT_QUARANTINED');
  let sum = C.merchantSummary(s);
  assert.equal(sum.status, 'FROZEN'); assert.equal(sum.quarantined_paise, 4_800_000);
  assert.equal(sum.available_paise, 85_000, 'quarantined money is not available');
  // New normal sale during freeze is quarantined too, not available.
  const during = sale(s, 'mtxn-5', 'ORD-105', 60_000); s = during.state;
  assert.equal(during.data.transaction.state, 'QUARANTINED');
  // Settlement blocked during cooldown even to the right bank.
  const settle = C.settleMerchant(s, { now: NOW, destination_bank_id: 'merchant-own-bank' });
  assert.equal(settle.ok, false); assert.equal(settle.error.code, 'SETTLEMENT_FROZEN'); s = settle.state;
  // Early release refused.
  const early = C.releaseMerchantQuarantine(s, { now: NOW, reviewed: true });
  assert.equal(early.error.code, 'COOLDOWN_ACTIVE');
  assert.ok(early.data.receipt.cooldown_remaining_ms > 0); s = early.state;
  // Cross the cooldown on the labelled simulated clock; review still required.
  const advanced = C.advanceMerchantDemoClock(s, { now: NOW, advance_ms: 25 * 60 * 60 * 1000 });
  assert.equal(advanced.ok, true); s = advanced.state;
  assert.equal(C.releaseMerchantQuarantine(s, { now: NOW }).error.code, 'REVIEW_REQUIRED');
  const released = C.releaseMerchantQuarantine(s, { now: NOW, reviewed: true });
  assert.equal(released.ok, true, JSON.stringify(released.error));
  sum = C.merchantSummary(released.state);
  assert.equal(sum.status, 'ACTIVE'); assert.equal(sum.quarantined_paise, 0);
  assert.equal(sum.available_paise, 85_000 + 4_800_000 + 60_000);
  assert.equal(released.data.receipt.type, 'MERCHANT_QUARANTINE_RELEASED');
  assert.equal(C.verifyChains(released.state).ok, true, JSON.stringify(C.verifyChains(released.state).errors));
});

test('full merchant demo sequence: receipts → duplicate → dispute → settle own bank → freeze → release, one chain', () => {
  let s = onboard();
  s = sale(s, 'mtxn-1', 'ORD-KIRANA-101', 85_000).state;
  s = sale(s, 'mtxn-2', 'ORD-KIRANA-102', 124_000).state;
  s = sale(s, 'mtxn-3', 'ORD-KIRANA-103', 49_900).state;
  s = C.recordMerchantTxn(s, { now: NOW, txn_id: 'mtxn-dup', order_id: 'ORD-KIRANA-102', amount_paise: 124_000 }).state;
  const d = C.disputeMerchantTxn(s, { now: NOW, txn_id: 'mtxn-3', reason: 'double_charge' }); s = d.state;
  s = C.resolveMerchantDispute(s, { now: NOW, dispute_id: d.data.dispute.dispute_id, outcome: 'confirmed_double_charge' }).state;
  s = C.settleMerchant(s, { now: NOW, destination_bank_id: 'other-bank' }).state;
  const settled = C.settleMerchant(s, { now: NOW, destination_bank_id: 'merchant-own-bank' }); s = settled.state;
  assert.equal(settled.data.settlement.amount_paise, 209_000, '₹2,589 sales − ₹499 refund = ₹2,090 settled');
  s = sale(s, 'mtxn-4', 'ORD-KIRANA-104', 4_800_000, { signals: { settlement_redirect_attempt: true } }).state;
  s = C.settleMerchant(s, { now: NOW, destination_bank_id: 'merchant-own-bank' }).state;
  s = C.advanceMerchantDemoClock(s, { now: NOW, advance_ms: 25 * 60 * 60 * 1000 }).state;
  s = C.releaseMerchantQuarantine(s, { now: NOW, reviewed: true }).state;
  const sum = C.merchantSummary(s);
  assert.equal(sum.settled_paise, 209_000); assert.equal(sum.refunded_paise, 49_900);
  assert.equal(sum.available_paise, 4_800_000); assert.equal(sum.gross_paise, 209_000 + 49_900 + 4_800_000);
  assert.ok(s.receipts.every((r) => r.simulated && r.label === 'SIMULATED'));
  assert.ok(s.receipts.some((r) => r.type === 'MERCHANT_RECEIPT'));
  assert.ok(s.receipts.some((r) => r.type === 'MERCHANT_SETTLEMENT'));
  assert.equal(C.verifyChains(s).ok, true, JSON.stringify(C.verifyChains(s).errors));
  assert.equal(C.balancePaise(s), 0, 'purse never touched by merchant lane');
});

test('declared revision of a paid bill is AMBER; undeclared same-period bill stays duplicate-blocked', () => {
  let s = C.seedDemoState({ mode: 'ready', now: NOW });
  s = C.loadPurse(s, { now: NOW, amount_paise: 124_000, source_bank_id: 'own-bank' }).state;
  const p1 = C.proposeBill(s, { now: NOW, biller_id: 'electricity', amount_paise: 124_000, bill_id: 'ELEC-DEC26-8841', period: '2026-12' });
  s = C.gateProposal(p1.state, { now: NOW, proposal_id: p1.data.proposal.proposal_id }).state;
  const prep = C.prepareSigning(s, { now: NOW, proposal_id: p1.data.proposal.proposal_id });
  s = C.signSingle(s, { now: NOW, proposal_id: p1.data.proposal.proposal_id, signature: C.createSignature(prep.data.signing_payload) }).state;
  const sneaky = C.proposeBill(s, { now: NOW, biller_id: 'electricity', amount_paise: 298_000, bill_id: 'ELEC-DEC26-9999', period: '2026-12', signals: { arrears_unclear: true } });
  assert.equal(C.gateProposal(sneaky.state, { now: NOW, proposal_id: sneaky.data.proposal.proposal_id }).data.verdict, 'BLOCKED_DUPLICATE');
  const revised = C.proposeBill(s, { now: NOW, biller_id: 'electricity', amount_paise: 298_000, bill_id: 'ELEC-DEC26-8841-R1', period: '2026-12', revision_of: 'ELEC-DEC26-8841', signals: { arrears_unclear: true } });
  const gated = C.gateProposal(revised.state, { now: NOW, proposal_id: revised.data.proposal.proposal_id });
  assert.equal(gated.data.verdict, 'AMBER', JSON.stringify(gated.data));
});
