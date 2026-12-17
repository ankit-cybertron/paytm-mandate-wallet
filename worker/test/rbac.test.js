import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedRegistry, rbacOp, authorizeCore, can } from '../src/rbac.js';

const login = async (reg, email, extra = {}) =>
  (await rbacOp(reg, { method: 'POST', path: '/api/auth/login', body: { email, demo: true, ...extra } })).body.data;

test('separate accounts/sessions: merchant and household get distinct tokens/workspaces', async () => {
  const reg = seedRegistry();
  const m = await login(reg, 'merchant@lifafa.in');
  const h = await login(reg, 'demo@lifafa.in');
  assert.notEqual(m.token, h.token);
  assert.equal(m.account.role, 'merchant');
  assert.equal(h.account.role, 'household');
  assert.notEqual(m.account.account_id, h.account.account_id);
  const m2 = await login(reg, 'merchant@lifafa.in', { label: 'second browser' });
  assert.notEqual(m2.token, m.token); // same account, separate session
});

test('permissions enforced per role on core routes', async () => {
  const reg = seedRegistry();
  const viewer = await login(reg, 'viewer@lifafa.in');
  const merchant = await login(reg, 'merchant@lifafa.in');
  const household = await login(reg, 'demo@lifafa.in');
  assert.ok((await authorizeCore(reg, { method: 'POST', path: '/api/load', authToken: viewer.token })).error);
  assert.ok((await authorizeCore(reg, { method: 'POST', path: '/api/load', authToken: merchant.token })).error);
  assert.ok((await authorizeCore(reg, { method: 'POST', path: '/api/merchant/settle', authToken: merchant.token })).session);
  assert.ok((await authorizeCore(reg, { method: 'POST', path: '/api/load', authToken: household.token })).session);
  assert.ok((await authorizeCore(reg, { method: 'POST', path: '/api/load', authToken: null })).error);
  assert.equal(can('operator', 'batch:sign'), false);
  assert.equal(can('admin', 'anything'), true);
});

test('self-signup cannot escalate to admin; admin assigns roles; audit records it', async () => {
  const reg = seedRegistry();
  const sneaky = await login(reg, 'sneaky@example.com', { role: 'admin' });
  assert.equal(sneaky.account.role, 'household');
  const denied = await rbacOp(reg, { method: 'POST', path: '/api/admin/role', body: { email: 'sneaky@example.com', role: 'admin' }, authToken: sneaky.token });
  assert.equal(denied.status, 403);
  const admin = await login(reg, 'admin@lifafa.in');
  const okRes = await rbacOp(reg, { method: 'POST', path: '/api/admin/role', body: { email: 'sneaky@example.com', role: 'operator' }, authToken: admin.token });
  assert.equal(okRes.body.data.account.role, 'operator');
  const log = await rbacOp(reg, { method: 'GET', path: '/api/audit-log', authToken: admin.token });
  assert.ok(log.body.data.audit.some((r) => r.action === 'admin.role' && r.result === 'ok'));
  assert.ok(log.body.data.audit.some((r) => r.action === 'admin.role' && r.result === 'denied'));
});

test('logout revokes only that session', async () => {
  const reg = seedRegistry();
  const a = await login(reg, 'merchant@lifafa.in');
  const b = await login(reg, 'merchant@lifafa.in');
  await rbacOp(reg, { method: 'POST', path: '/api/auth/logout', authToken: a.token });
  assert.ok((await authorizeCore(reg, { method: 'GET', path: '/api/state', authToken: a.token })).error);
  assert.ok((await authorizeCore(reg, { method: 'GET', path: '/api/state', authToken: b.token })).session);
});

test('consumer -> merchant transfer between separate accounts, merchant settles', async () => {
  const reg = seedRegistry();
  const consumer = await login(reg, 'demo@lifafa.in');
  const merchant = await login(reg, 'merchant@lifafa.in');
  const viewer = await login(reg, 'viewer@lifafa.in');
  const denied = await rbacOp(reg, { method: 'POST', path: '/api/transfer', body: { amount_paise: 49900 }, authToken: viewer.token });
  assert.equal(denied.status, 403);
  const paid = await rbacOp(reg, { method: 'POST', path: '/api/transfer', body: { to_email: 'merchant@lifafa.in', amount_paise: 49900, note: 'Kirana #1042', idempotency_key: 'k1' }, authToken: consumer.token });
  assert.equal(paid.status, 201);
  assert.equal(paid.body.data.transfer.status, 'RECEIVED');
  const replay = await rbacOp(reg, { method: 'POST', path: '/api/transfer', body: { to_email: 'merchant@lifafa.in', amount_paise: 49900, idempotency_key: 'k1' }, authToken: consumer.token });
  assert.equal(replay.body.data.replayed, true);
  const inbox = await rbacOp(reg, { method: 'GET', path: '/api/transfer/inbox', authToken: merchant.token });
  assert.equal(inbox.body.data.total_received_paise, 49900);
  const settled = await rbacOp(reg, { method: 'POST', path: '/api/transfer/settle', body: { id: paid.body.data.transfer.id }, authToken: merchant.token });
  assert.equal(settled.body.data.transfer.status, 'SETTLED');
  const outbox = await rbacOp(reg, { method: 'GET', path: '/api/transfer/outbox', authToken: consumer.token });
  assert.equal(outbox.body.data.transfers[0].status, 'SETTLED');
});

test('role transaction rules: consumer starts ₹100,000, spouse shares it under a smaller cap', async () => {
  const reg = seedRegistry();
  const consumer = await login(reg, 'demo@lifafa.in');
  const spouse = await login(reg, 'spouse@lifafa.in');
  assert.equal(consumer.account.balance_paise, 10_000_000);
  assert.equal(spouse.account.balance_paise, 10_000_000); // same shared account
  assert.equal(spouse.account.shared_with, 'demo@lifafa.in');
  assert.equal(spouse.account.account_id, consumer.account.account_id);
  const tooBig = await rbacOp(reg, { method: 'POST', path: '/api/transfer', authToken: spouse.token,
    body: { to_email: 'merchant@lifafa.in', amount_paise: 300_000 } });
  assert.equal(tooBig.status, 422); assert.equal(tooBig.body.error.code, 'ROLE_TXN_CAP');
  const paid = await rbacOp(reg, { method: 'POST', path: '/api/transfer', authToken: spouse.token,
    body: { to_email: 'merchant@lifafa.in', amount_paise: 150_000, idempotency_key: 'sp1' } });
  assert.equal(paid.status, 201);
  assert.equal(paid.body.data.account.balance_paise, 10_000_000 - 150_000);
  const me = await rbacOp(reg, { method: 'GET', path: '/api/auth/me', authToken: consumer.token });
  assert.equal(me.body.data.account.balance_paise, 10_000_000 - 150_000); // primary sees spouse debit
  const merchant = await login(reg, 'merchant@lifafa.in');
  assert.equal(merchant.account.balance_paise, 150_000);
  assert.equal(merchant.account.pending_paise, 150_000);
  const merchantPay = await rbacOp(reg, { method: 'POST', path: '/api/transfer', authToken: merchant.token,
    body: { to_email: 'business@lifafa.in', amount_paise: 100 } });
  assert.equal(merchantPay.status, 403); // merchant receive/settle only
  const admin = await login(reg, 'admin@lifafa.in');
  const adminPay = await rbacOp(reg, { method: 'POST', path: '/api/transfer', authToken: admin.token,
    body: { to_email: 'merchant@lifafa.in', amount_paise: 100 } });
  assert.equal(adminPay.status, 403); // admin cannot move money
});

test('merchant simulators: honest GREEN approvable, fraud gated BLACK/AMBER/duplicate, realtime version moves', async () => {
  const reg = seedRegistry();
  const consumer = await login(reg, 'demo@lifafa.in');
  const spouse = await login(reg, 'spouse@lifafa.in');
  const merchant = await login(reg, 'merchant@lifafa.in');
  const run = async (id, token = merchant.token) => (await rbacOp(reg, { method: 'POST', path: '/api/simulators/run',
    authToken: token, body: { simulator_id: id, target_email: 'demo@lifafa.in' } })).body.data;
  const honest = await run('honest-kirana');
  assert.equal(honest.request.verdict, 'GREEN'); assert.equal(honest.request.status, 'PENDING_APPROVAL');
  const dup = await run('duplicate-charger');
  assert.equal(dup.request.verdict, 'BLOCKED_DUPLICATE'); assert.equal(dup.request.status, 'BLOCKED');
  const amber = await run('amount-inflater');
  assert.equal(amber.request.verdict, 'AMBER');
  const spouseAmber = await rbacOp(reg, { method: 'POST', path: '/api/mandate-requests/decide',
    authToken: spouse.token, body: { id: amber.request.id, decision: 'approve' } });
  assert.equal(spouseAmber.status, 403); assert.equal(spouseAmber.body.error.code, 'AMBER_PRIMARY_ONLY');
  for (const id of ['refund-redirector', 'unknown-biller', 'invoice-injection', 'velocity-mule', 'settlement-redirect']) {
    const r = await run(id);
    assert.equal(r.request.verdict, 'BLACK', id);
    assert.equal(r.request.status, 'BLOCKED', id);
    assert.ok(r.request.risk_score >= 45, id);
  }
  const before = (await rbacOp(reg, { method: 'GET', path: '/api/realtime', authToken: merchant.token })).body.data;
  const approved = await rbacOp(reg, { method: 'POST', path: '/api/mandate-requests/decide',
    authToken: spouse.token, body: { id: honest.request.id, decision: 'approve' } });
  assert.equal(approved.body.data.request.status, 'PAID');
  assert.equal(approved.body.data.account.balance_paise, 10_000_000 - 99_900);
  const after = (await rbacOp(reg, { method: 'GET', path: '/api/realtime', authToken: merchant.token,
    query: { since: before.version } })).body.data;
  assert.equal(after.changed, true); // merchant browser sees consumer/spouse action realtime
  assert.ok(after.inbox.some((t) => t.id === approved.body.data.transfer.id));
  assert.equal(after.account.pending_paise, 99_900);
});
