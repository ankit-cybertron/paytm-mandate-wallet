// Merchant API journey through the real Worker entry (SIMULATED money only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { __resetMemoryForTests } from '../src/index.js';

let seq = 0, TOKEN = null;
async function auth() { if (!TOKEN) { const lr = await worker.fetch(new Request('http://demo.test/api/auth/login', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'business@lifafa.in', demo: true }) }), {});
  TOKEN = (await lr.json()).data.token; } return TOKEN; }
async function post(path, body, { key } = {}) {
  const res = await worker.fetch(new Request(`http://demo.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + await auth(), 'idempotency-key': key ?? `mkey-${++seq}` },
    body: JSON.stringify({ household_id: 'household-merchant-test', ...body }),
  }), {});
  return { status: res.status, body: await res.json() };
}
async function get(path) {
  const res = await worker.fetch(new Request(`http://demo.test${path}`, { headers: { authorization: 'Bearer ' + await auth() } }), {});
  return { status: res.status, body: await res.json() };
}

test('merchant API: onboard → receipts → duplicate → dispute → settle own bank only → freeze/cooldown → release → ledger chain', async () => {
  __resetMemoryForTests();
  let r = await post('/api/merchant/txn', { order_id: 'ORD-1', amount_paise: 85_000 });
  assert.equal(r.body.error.code, 'MERCHANT_NOT_ONBOARDED');

  r = await post('/api/merchant/onboard', {
    merchant_id: 'merchant-demo-1', display_name: 'Kirana demo store (simulated)',
    merchant_kyc_state: 'VERIFIED', verified_bank_id: 'merchant-own-bank', typical_txn_paise: 85_000,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.data.merchant.status, 'ACTIVE');

  for (const [txn_id, order_id, amount_paise] of [
    ['mtxn-1', 'ORD-KIRANA-101', 85_000], ['mtxn-2', 'ORD-KIRANA-102', 124_000], ['mtxn-3', 'ORD-KIRANA-103', 49_900],
  ]) {
    r = await post('/api/merchant/txn', { txn_id, order_id, amount_paise, customer_ref: 'cust-****4821', source_ref: 'cust-bank-4821' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.receipt.type, 'MERCHANT_RECEIPT');
  }
  // Idempotent replay of the same sale: same key + body, no second receivable.
  const replayBody = { txn_id: 'mtxn-9', order_id: 'ORD-KIRANA-109', amount_paise: 10_000, source_ref: 'cust-bank-4821' };
  r = await post('/api/merchant/txn', replayBody, { key: 'sale-once' });
  assert.equal(r.body.data.merchant.available_paise, 268_900);
  r = await post('/api/merchant/txn', replayBody, { key: 'sale-once' });
  assert.equal(r.body.data.replayed, true);
  r = await get('/api/merchant?household_id=household-merchant-test');
  assert.equal(r.body.data.merchant.available_paise, 268_900, 'replay did not double-count');

  // Double-charge attempt with a fresh key/id still blocked by order gate.
  r = await post('/api/merchant/txn', { txn_id: 'mtxn-dup', order_id: 'ORD-KIRANA-102', amount_paise: 124_000 });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'DUPLICATE_CHARGE');
  assert.equal(r.body.data.receipt.type, 'MERCHANT_DUPLICATE_BLOCKED');

  // Dispute the ₹499 sale as a double-charge; refund to original source only.
  r = await post('/api/merchant/dispute', { txn_id: 'mtxn-3', reason: 'double_charge' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const disputeId = r.body.data.dispute.dispute_id;
  assert.equal(r.body.data.merchant.available_paise, 219_000);
  r = await post('/api/merchant/dispute/resolve', { dispute_id: disputeId, outcome: 'confirmed_double_charge', refund_destination_id: 'attacker-upi' });
  assert.equal(r.body.error.code, 'REFUND_REDIRECT');
  r = await post('/api/merchant/dispute/resolve', { dispute_id: disputeId, outcome: 'confirmed_double_charge' });
  assert.equal(r.body.data.receipt.refund_destination_id, 'cust-bank-4821');
  assert.match(r.body.data.receipt.liability, /merchant bears/);

  // Settlement: wrong bank refused, own verified bank settles available only.
  r = await post('/api/merchant/settle', { destination_bank_id: 'someone-elses-bank' });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'SETTLEMENT_NOT_OWN_BANK');
  r = await post('/api/merchant/settle', { destination_bank_id: 'merchant-own-bank' });
  assert.equal(r.body.data.settlement.amount_paise, 219_000, '₹850+₹1,240+₹100 available; ₹499 refunded');
  assert.equal(r.body.data.merchant.available_paise, 0);

  // Suspicious ₹48,000 with settlement-redirect signal: quarantine + freeze.
  r = await post('/api/merchant/txn', {
    txn_id: 'mtxn-4', order_id: 'ORD-KIRANA-104', amount_paise: 4_800_000,
    source_ref: 'cust-bank-4821', signals: { settlement_redirect_attempt: true, velocity_burst: true },
  });
  assert.equal(r.body.data.transaction.state, 'QUARANTINED');
  assert.equal(r.body.data.merchant.status, 'FROZEN');
  assert.equal(r.body.data.merchant.quarantined_paise, 4_800_000);
  r = await post('/api/merchant/settle', { destination_bank_id: 'merchant-own-bank' });
  assert.equal(r.status, 423); assert.equal(r.body.error.code, 'SETTLEMENT_FROZEN');
  r = await post('/api/merchant/quarantine/release', { reviewed: true });
  assert.equal(r.body.error.code, 'COOLDOWN_ACTIVE');
  r = await post('/api/merchant/clock/advance', { advance_ms: 25 * 60 * 60 * 1000 });
  assert.equal(r.body.ok, true);
  r = await post('/api/merchant/quarantine/release', { reviewed: true });
  assert.equal(r.body.data.released_paise, 4_800_000);
  assert.equal(r.body.data.merchant.status, 'ACTIVE');

  // Ledger: one hash chain across personal + merchant, purse untouched.
  r = await get('/api/ledger?household_id=household-merchant-test');
  assert.equal(r.body.data.chain.ok, true, JSON.stringify(r.body.data.chain.errors));
  assert.equal(r.body.data.balance_paise, 0);
  assert.equal(r.body.data.merchant.settled_paise, 219_000);
  assert.ok(r.body.data.receipts.every((x) => x.simulated && x.label === 'SIMULATED'));
  assert.ok(r.body.data.events.some((e) => e.type === 'MERCHANT_SETTLED'));
});

test('merchant mutating routes require Idempotency-Key', async () => {
  const res = await worker.fetch(new Request('http://demo.test/api/merchant/settle', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + await auth() },
    body: JSON.stringify({ household_id: 'household-merchant-test', destination_bank_id: 'merchant-own-bank' }),
  }), {});
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
});
