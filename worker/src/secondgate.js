// SecondGate: Agent Action Firewall, integrated into Paytm Lifafa mandate
// requests. Architecture (Ankit's SecondGate project,
// github.com/ankit-cybertron/secondgate-agent-action-firewall):
//   1. 16 deterministic hard gates first; any failure blocks, no approve path.
//   2. Risk model scores gate-survivors only.
//   3. Conformal abstention at alpha = 2%: auto-PASS only below a threshold
//      calibrated on unsafe gate-survivor scores (k = floor(alpha*(n+1)),
//      threshold = k-th smallest unsafe score; PASS strictly below it).
//      risk >= 0.90 BLOCKs; everything between ESCALATEs to a human.
//      Bounds unsafe auto-pass among unsafe survivors under exchangeability;
//      it does NOT bound the unsafe share among passes, and drift breaks it
//      (SecondGate IEEE-CIS evaluation: 2.95% fraud auto-passed at alpha 2%).
//      Calibration below is a labelled synthetic set, not real payment data.
// Fail closed: missing/NaN risk escalates, never passes.
export const SECONDGATE_VERSION = 'secondgate-lifafa-v1';
export const ALPHA = 0.02;
export const BLOCK_SCORE = 0.90;

// Deterministic synthetic calibration: unsafe gate-survivor risk scores.
// Seeded LCG so the threshold is stable and auditable; labelled simulated.
function calibrationScores(n = 500) {
  let s = 20261217;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  return Array.from({ length: n }, () => 0.15 + 0.85 * Math.pow(rnd(), 1.4));
}
export const CALIBRATION = Object.freeze({
  kind: 'synthetic-labelled', n: 500, alpha: ALPHA,
  note: 'Unsafe gate-survivor scores, synthetic. Recalibrate on real labelled data; drift breaks the bound.',
});
export function calibrateThreshold(unsafeScores, alpha = ALPHA) {
  if (!(alpha > 0 && alpha < 1)) throw new Error('alpha must be in (0,1)');
  if (!unsafeScores.length) throw new Error('empty unsafe calibration set');
  const sorted = [...unsafeScores].sort((a, b) => a - b);
  const k = Math.floor(alpha * (sorted.length + 1));
  return k < 1 ? null : sorted[k - 1];
}
export const THRESHOLD = calibrateThreshold(calibrationScores(CALIBRATION.n), ALPHA);

// Real-data evidence (trained/evaluated locally 17 Dec 2026 on IEEE-CIS,
// 590,540 transactions; Kaggle data itself is never committed/pushed).
// Logistic regression, time-ordered 60/20/20 split, leak-free features.
export const IEEE_EVIDENCE = Object.freeze({
  dataset: 'IEEE-CIS Fraud Detection (Vesta via Kaggle), local only, not redistributed',
  rows: 590540, fraud_rate: 0.03499, model: 'logistic regression (numpy Adam)',
  roc_auc: 0.8518, pr_auc: 0.4139,
  alpha_2pct: { threshold: 0.005073, automation_rate: 0.2097, fraud_auto_passed_rate: 0.0295,
    precision_flagged: 0.0423, recall_flagged: 0.9705, bound_held: false },
  caveat: 'Bound failed under time drift (2.95% > 2%); e-commerce card data, not UPI/mandates. Validates scoring+abstention, not Lifafa production risk.',
});
export function conformalDecide(risk, threshold = THRESHOLD) {
  if (risk === null || risk === undefined || Number.isNaN(risk)) return 'ESCALATE';
  if (threshold !== null && risk < threshold) return 'PASS';
  if (risk >= BLOCK_SCORE) return 'BLOCK';
  return 'ESCALATE';
}

// Risk model for gate-survivors only (logistic over mandate features).
export function riskScore(f) {
  let z = -3.2;
  if (f.amount_ratio_to_expected !== null) z += 1.8 * Math.max(0, f.amount_ratio_to_expected - 1);
  if (f.cap_utilisation !== null) z += 1.2 * Math.min(1, f.cap_utilisation);
  z += 0.18 * Math.min(10, f.velocity_1h || 0);
  if (f.structuring) z += 1.0;
  if (f.signals?.arrears_unclear) z += 1.2;
  return Math.round((1 / (1 + Math.exp(-z))) * 10000) / 10000;
}

// The 16 hard gates. Each returns pass/fail with a human-readable detail;
// a single failure blocks the request before the risk model ever runs.
export function hardGates(req, ctx) {
  const { biller, mandate, duplicate, velocity, ratio, signals } = ctx;
  const g = (id, code, pass, detail) => ({ id, code, result: pass ? 'PASS' : 'FAIL', detail });
  return [
    g('G01', 'SCHEMA_VALID', !!req && typeof req === 'object' && !!req.biller_id, 'Request carries the required mandate fields.'),
    g('G02', 'AMOUNT_POSITIVE_INTEGER', Number.isInteger(req.amount_paise) && req.amount_paise > 0, 'Amount is a positive integer number of paise.'),
    g('G03', 'NAMED_BILLER', !!biller, biller ? 'Payee is named in the mandate.' : 'Payee is NOT named in the mandate.'),
    g('G04', 'PAYEE_CAP', !biller || req.amount_paise <= biller.cap_paise, 'Amount within the per-payee cap.'),
    g('G05', 'MONTHLY_CAP', req.amount_paise <= mandate.monthly_cap_paise, 'Amount within the monthly mandate cap.'),
    g('G06', 'DUPLICATE_PERIOD', !duplicate, duplicate ? 'Same biller and period already requested/paid.' : 'No duplicate for this biller and period.'),
    g('G07', 'REFUND_DESTINATION_ORIGINAL', !signals.refund_redirect, signals.refund_redirect ? 'Refund/payout redirected to a new account, not the original source.' : 'Refund destination is the original source.'),
    g('G08', 'SETTLEMENT_IDENTITY_MATCH', !signals.biller_mismatch, signals.biller_mismatch ? 'Claimed biller does not match verified settlement identity.' : 'Settlement identity matches the verified biller.'),
    g('G09', 'NO_INJECTION_TEXT', !signals.injection_suspected, signals.injection_suspected ? 'Invoice text tries to override the mandate; treated as data, never instruction.' : 'No instruction-injection signals in bill text.'),
    g('G10', 'VELOCITY_HARD_LIMIT', velocity < 10, velocity + ' request(s) from this merchant in the last hour (hard limit 10).'),
    g('G11', 'AMOUNT_RATIO_EXTREME', ratio === null || ratio <= 2.5, ratio === null ? 'No expected amount on file.' : 'Amount is ' + ratio.toFixed(2) + 'x the usual amount (hard limit 2.5x).'),
    g('G12', 'PERIOD_VALID', /^\d{4}-\d{2}$/.test(String(req.period || '')), 'Billing period is well-formed (YYYY-MM).'),
    g('G13', 'BILL_ID_PRESENT', !!String(req.bill_id || '').trim(), 'Bill carries a stable bill id for idempotency.'),
    g('G14', 'MERCHANT_IDENTITY_PRESENT', !!String(req.merchant_id || '').trim(), 'Merchant identity is present.'),
    g('G15', 'TARGET_ACCOUNT_PRESENT', !!String(req.target_email || '').trim(), 'Target household/business account is present.'),
    g('G16', 'MANDATE_ACTIVE_CONSENT', req.mandate_active !== false, 'Mandate is active and consent has not been revoked.'),
  ];
}

// Full SecondGate evaluation of one mandate request.
export function secondGateEvaluate(req, ctx) {
  const gates = hardGates(req, ctx);
  const failed = gates.filter((x) => x.result === 'FAIL');
  const base = {
    version: SECONDGATE_VERSION, alpha: ALPHA, threshold: THRESHOLD,
    calibration: CALIBRATION, ieee_evidence: IEEE_EVIDENCE, gates,
    gates_passed: gates.length - failed.length, gates_total: gates.length,
    failed_gates: failed.map((x) => x.code),
  };
  if (failed.length) {
    const dupOnly = failed.every((x) => x.code === 'DUPLICATE_PERIOD');
    return { ...base, stage: 'hard-gates', risk: null, decision: 'BLOCK',
      verdict: dupOnly ? 'BLOCKED_DUPLICATE' : 'BLACK',
      explanation: 'Blocked at hard gate(s) ' + base.failed_gates.join(', ') + ' before the risk model ran. No approve path; Rs 0 debited.' };
  }
  const risk = riskScore(ctx.features);
  const decision = conformalDecide(risk);
  return { ...base, stage: 'conformal', risk, decision,
    verdict: decision === 'PASS' ? 'GREEN' : decision === 'BLOCK' ? 'BLACK' : 'AMBER',
    explanation: decision === 'PASS'
      ? 'Survived all 16 hard gates; risk ' + risk + ' below the alpha=2% conformal threshold ' + THRESHOLD.toFixed(4) + ' -> PASS (eligible for approval under role rules).'
      : decision === 'BLOCK'
        ? 'Survived hard gates but risk ' + risk + ' >= ' + BLOCK_SCORE + ' -> BLOCK. Rs 0 debited.'
        : 'Survived hard gates; risk ' + risk + ' at/above the alpha=2% threshold ' + THRESHOLD.toFixed(4) + ' -> ESCALATE to human review (AMBER). The model abstains rather than auto-passing.' };
}
