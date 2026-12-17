import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrateThreshold, conformalDecide, THRESHOLD, ALPHA } from '../src/secondgate.js';
import { evaluateMandateRequest, MERCHANT_SIMULATORS } from '../src/fraud.js';
import { seedRegistry, rbacOp } from '../src/rbac.js';

test('conformal calibration: k=floor(alpha*(n+1)), PASS strictly below, fail closed', () => {
  assert.equal(ALPHA, 0.02);
  assert.equal(calibrateThreshold([0.1, 0.2, 0.3, 0.4], 0.5), 0.2); // k=2
  assert.equal(calibrateThreshold([0.1, 0.2], 0.02), null); // k<1 passes nothing
  assert.ok(THRESHOLD > 0.05 && THRESHOLD < 0.3, 'threshold ' + THRESHOLD);
  assert.equal(conformalDecide(THRESHOLD - 0.001), 'PASS');
  assert.equal(conformalDecide(THRESHOLD), 'ESCALATE');
  assert.equal(conformalDecide(0.95), 'BLOCK');
  assert.equal(conformalDecide(NaN), 'ESCALATE');
  assert.equal(conformalDecide(null), 'ESCALATE');
});

test('SecondGate: 16 hard gates block fraud before risk model; honest PASS, inflater ESCALATE', () => {
  const byId = Object.fromEntries(MERCHANT_SIMULATORS.map((p) => [p.id,
    evaluateMandateRequest({ ...p, target_email: 'demo@lifafa.in', bill_id: p.id + '-1' })]));
  for (const [id, ev] of Object.entries(byId)) assert.equal(ev.secondgate.gates_total, 16, id);
  assert.equal(byId['honest-kirana'].verdict, 'GREEN');
  assert.equal(byId['honest-kirana'].secondgate.decision, 'PASS');
  assert.ok(byId['honest-kirana'].secondgate.risk < THRESHOLD);
  assert.equal(byId['amount-inflater'].verdict, 'AMBER');
  assert.equal(byId['amount-inflater'].secondgate.decision, 'ESCALATE');
  assert.equal(byId['duplicate-charger'].verdict, 'BLOCKED_DUPLICATE');
  for (const id of ['refund-redirector', 'unknown-biller', 'invoice-injection', 'velocity-mule', 'settlement-redirect']) {
    assert.equal(byId[id].verdict, 'BLACK', id);
    assert.equal(byId[id].secondgate.stage, 'hard-gates', id);
    assert.equal(byId[id].secondgate.risk, null, id); // model never runs on gate failures
    assert.ok(byId[id].secondgate.failed_gates.length >= 1, id);
  }
  assert.ok(byId['refund-redirector'].secondgate.failed_gates.includes('REFUND_DESTINATION_ORIGINAL'));
  assert.ok(byId['invoice-injection'].secondgate.failed_gates.includes('NO_INJECTION_TEXT'));
});

test('run-all batch: multiple fraudulent transactions gated, summary + audit recorded', async () => {
  const reg = seedRegistry();
  const login = async (email) => (await rbacOp(reg, { method: 'POST', path: '/api/auth/login',
    body: { email, demo: true } })).body.data;
  const merchant = await login('merchant@lifafa.in');
  const out = await rbacOp(reg, { method: 'POST', path: '/api/simulators/run-all',
    authToken: merchant.token, body: { target_email: 'demo@lifafa.in' } });
  assert.equal(out.status, 201);
  const { requests, summary } = out.body.data;
  assert.equal(summary.total, MERCHANT_SIMULATORS.length);
  assert.ok(summary.green >= 1 && summary.amber >= 1 && summary.black >= 4, JSON.stringify(summary));
  assert.equal(summary.blocked_duplicate, 1);
  assert.ok(summary.amount_blocked_paise > 0);
  for (const r of requests) {
    assert.ok(r.secondgate && r.secondgate.gates.length === 16, r.simulator_id);
    if (r.status === 'BLOCKED') assert.ok(['BLACK', 'BLOCKED_DUPLICATE'].includes(r.verdict));
  }
  assert.ok(reg.audit.some((a) => a.action === 'simulator.run_all'));
  assert.ok(reg.audit.some((a) => a.action === 'simulator.run' && a.detail.includes('SecondGate')));
});
