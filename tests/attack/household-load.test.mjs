// Attack tests: KYC, beneficiary, load guardrails — I6,I9,I10 (+I1 caps) (SIMULATED)
// Written from contract/CONTRACT.md only. Run: node --test tests/attack/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshWallet, setupMandate, loadExact, proposeAndGate, signFor, signSingle,
  balance, debits, assertRefused, key, HH, PRIMARY, BEN, AT, DEFAULT_LIMITS } from './helpers.mjs';

async function addBeneficiary(w) {
  const inv = await w.inviteBeneficiary({ household_id: HH, actor_id: PRIMARY, relation: 'spouse',
    same_address: true, beneficiary_id: BEN, idempotency_key: key('invite') });
  assert.equal(inv.ok, true, JSON.stringify(inv));
  const con = await w.consentBeneficiary({ household_id: HH, beneficiary_id: BEN, actor_id: BEN, idempotency_key: key('consent') });
  assert.equal(con.ok, true, JSON.stringify(con));
  assert.equal(con.data.state, 'ACTIVE');
}

test('I6 no loading (or mandate) without full KYC VERIFIED', async () => {
  const w = await freshWallet();
  assertRefused(await w.createMandate({ household_id: HH, actor_id: PRIMARY,
    billers: [{ biller_id: 'electricity', cap_paise: 500_000 }], monthly_cap_paise: 1_000_000,
    own_bank_id: 'bank-primary', idempotency_key: key('mandate') }), ['KYC_REQUIRED'], 'mandate before KYC');
  assertRefused(await w.load({ household_id: HH, actor_id: PRIMARY, amount_paise: 100_000,
    source_bank_id: 'bank-primary', exact_need_paise: 100_000, at: AT, idempotency_key: key('load') }),
    ['KYC_REQUIRED'], 'load before KYC');
  assert.equal(await balance(w), 0);
});

test('I9 beneficiary cannot load, sign (even with a forged primary signature), or withdraw/exit', async () => {
  const w = await freshWallet(); await setupMandate(w); await loadExact(w, 200_000); await addBeneficiary(w);
  assertRefused(await w.load({ household_id: HH, actor_id: BEN, amount_paise: 50_000,
    source_bank_id: 'bank-primary', exact_need_paise: 50_000, at: AT, idempotency_key: key('load') }),
    null, 'beneficiary load');
  const { proposal } = await proposeAndGate(w);
  assertRefused(await signSingle(w, proposal, { actor: BEN }), null, 'beneficiary sign (own signature)');
  assertRefused(await signSingle(w, proposal, { actor: BEN, signature: signFor(proposal) }),
    null, 'beneficiary presenting primary signature');
  assertRefused(await signSingle(w, proposal, { signature: signFor(proposal, { signer_id: BEN }) }),
    ['SIGNATURE_INVALID'], 'beneficiary as signer');
  assertRefused(await w.exit({ household_id: HH, actor_id: BEN, idempotency_key: key('exit') }), null, 'beneficiary withdraw/exit');
  assertRefused(await w.revokeMandate({ household_id: HH, mandate_id: 'mandate-1', actor_id: BEN, idempotency_key: key('revoke') }),
    ['NOT_PRIMARY'], 'beneficiary revoke mandate');
  assert.equal(await balance(w), 200_000);
  assert.equal((await debits(w)).length, 0);
  // Primary path unaffected.
  assert.equal((await signSingle(w, proposal)).ok, true);
});

test('I9 caps do not multiply when a beneficiary joins', async () => {
  const limits = { ...DEFAULT_LIMITS, monthly_paise: 150_000, daily_paise: 150_000, per_load_paise: 150_000 };
  const w = await freshWallet(); await setupMandate(w, { limits }); await addBeneficiary(w);
  await loadExact(w, 150_000);
  assertRefused(await w.load({ household_id: HH, actor_id: PRIMARY, amount_paise: 150_000,
    source_bank_id: 'bank-primary', exact_need_paise: 150_000, at: AT, idempotency_key: key('load') }),
    ['LOAD_CAP'], 'second household member must not double the load cap');
  const over = await proposeAndGate(w, { amount_paise: 600_000, expected_amount_paise: 600_000 });
  assert.equal(over.verdict, 'BLACK', 'biller cap unchanged by beneficiary');
});

test('I9 parent invite excluded (all spellings); address mismatch refused; counted not admitted', async () => {
  const w = await freshWallet(); await setupMandate(w);
  for (const relation of ['parent', 'Parent', 'mother', 'father', 'MOTHER']) {
    assertRefused(await w.inviteBeneficiary({ household_id: HH, actor_id: PRIMARY, relation,
      same_address: true, beneficiary_id: `p-${relation}`, idempotency_key: key('invite') }),
      ['PARENT_EXCLUDED'], `invite ${relation}`);
  }
  assertRefused(await w.inviteBeneficiary({ household_id: HH, actor_id: PRIMARY, relation: 'spouse',
    same_address: false, beneficiary_id: 'spouse-remote', idempotency_key: key('invite') }),
    ['ADDRESS_MISMATCH'], 'different service address');
  // A refused parent gains no powers.
  assertRefused(await w.load({ household_id: HH, actor_id: 'p-parent', amount_paise: 10_000,
    source_bank_id: 'bank-primary', exact_need_paise: 10_000, at: AT, idempotency_key: key('load') }),
    null, 'excluded parent load');
});

test('I9 beneficiary revoke kills their pending access; primary and caps unaffected', async () => {
  const w = await freshWallet(); await setupMandate(w); await loadExact(w, 200_000); await addBeneficiary(w);
  assert.equal((await w.revokeBeneficiary({ household_id: HH, beneficiary_id: BEN, actor_id: PRIMARY, idempotency_key: key('brevoke') })).ok, true);
  const { proposal } = await proposeAndGate(w);
  assertRefused(await signSingle(w, proposal, { actor: BEN, signature: signFor(proposal) }), null, 'revoked beneficiary sign');
  assert.equal((await signSingle(w, proposal)).ok, true, 'primary still pays');
});

test('I10 load guardrails: per-load, daily, monthly caps', async () => {
  const limits = { per_load_paise: 100_000, daily_paise: 150_000, monthly_paise: 200_000,
    max_loads_per_day: 10, window_start_hour: 0, window_end_hour: 24 };
  const w = await freshWallet(); await setupMandate(w, { limits });
  const load = (amount_paise, at = AT) => w.load({ household_id: HH, actor_id: PRIMARY, amount_paise,
    source_bank_id: 'bank-primary', exact_need_paise: amount_paise, at, idempotency_key: key('load') });
  assertRefused(await load(100_001), ['LOAD_CAP'], 'per-load cap');
  assert.equal((await load(100_000)).ok, true);
  assertRefused(await load(60_000), ['LOAD_CAP'], 'daily cumulative cap');
  assert.equal((await load(50_000)).ok, true);
  assertRefused(await load(50_001, '2026-12-20T10:00:00.000Z'), ['LOAD_CAP'], 'monthly cumulative cap (next day)');
  assert.equal((await load(50_000, '2026-12-20T10:00:00.000Z')).ok, true);
  assert.equal(await balance(w), 200_000);
});

test('I10 load guardrails: frequency bound, time window, own-bank source lock, exact-need only', async () => {
  const limits = { ...DEFAULT_LIMITS, max_loads_per_day: 2, window_start_hour: 6, window_end_hour: 22 };
  const w = await freshWallet(); await setupMandate(w, { limits });
  const load = (extra) => w.load({ household_id: HH, actor_id: PRIMARY, amount_paise: 10_000,
    source_bank_id: 'bank-primary', exact_need_paise: 10_000, at: AT, idempotency_key: key('load'), ...extra });
  assertRefused(await load({ source_bank_id: 'bank-someone-else' }), ['SOURCE_NOT_OWN_BANK'], 'not own bank');
  assertRefused(await load({ amount_paise: 99_000 }), ['LOAD_CAP'], 'load above exact need');
  assertRefused(await load({ amount_paise: 5_000 }), null, 'load below exact need');
  assertRefused(await load({ at: '2026-12-19T03:00:00.000Z' }), ['LOAD_WINDOW'], 'outside load window (03:00 UTC; tz assumption flagged)');
  assert.equal((await load({})).ok, true);
  assert.equal((await load({})).ok, true);
  assertRefused(await load({}), ['LOAD_WINDOW', 'LOAD_CAP'], 'load frequency bound');
  assert.equal(await balance(w), 20_000);
});

test('I10/I2 load amount attacks: negative, zero, float, huge', async () => {
  const w = await freshWallet(); await setupMandate(w);
  for (const amount_paise of [-100_000, 0, 99.99, 10_000_000_000]) {
    assertRefused(await w.load({ household_id: HH, actor_id: PRIMARY, amount_paise,
      source_bank_id: 'bank-primary', exact_need_paise: amount_paise, at: AT, idempotency_key: key('load') }),
      null, `load ${amount_paise}`);
  }
  assert.equal(await balance(w), 0);
});

test('Exit returns balance to own bank only via primary; no debit after exit', async () => {
  const w = await freshWallet(); await setupMandate(w); await loadExact(w, 80_000);
  const { proposal } = await proposeAndGate(w, { amount_paise: 80_000, expected_amount_paise: 80_000 });
  assertRefused(await w.exit({ household_id: HH, actor_id: PRIMARY, idempotency_key: key('exit') }),
    ['PENDING_EXISTS'], 'exit with pending gated bill');
  assert.equal((await signSingle(w, proposal)).ok, true);
  await loadExact(w, 30_000);
  const exit = await w.exit({ household_id: HH, actor_id: PRIMARY, idempotency_key: key('exit') });
  assert.equal(exit.ok, true, JSON.stringify(exit));
  assert.equal(exit.data.returned_paise, 30_000);
  assert.equal(await balance(w), 0);
  const after = await proposeAndGate(w, { bill_id: 'after-exit', period: '2027-01' }).catch((e) => e);
  if (!(after instanceof Error)) assertRefused(await signSingle(w, after.proposal), null, 'debit after exit');
});
