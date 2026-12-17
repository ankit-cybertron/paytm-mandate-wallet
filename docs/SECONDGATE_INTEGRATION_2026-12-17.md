# SecondGate integrated into Paytm Lifafa (17 Dec 2026)

Every merchant-simulator mandate request now runs Ankit's SecondGate
architecture (github.com/ankit-cybertron/secondgate-agent-action-firewall):

1. **16 deterministic hard gates** (`worker/src/secondgate.js`): schema,
   positive integer amount, named biller, payee cap, monthly cap, duplicate
   period, refund-destination-original, settlement identity, injection text,
   velocity hard limit, extreme amount ratio, period, bill id, merchant
   identity, target account, mandate-active consent. Any failure = BLOCK
   (BLACK, or BLOCKED_DUPLICATE), no approve path, risk model never runs.
2. **Risk model on gate-survivors only** (logistic over amount ratio, cap
   utilisation, velocity, structuring, arrears).
3. **Conformal abstention at alpha = 2%**: PASS (GREEN) only below the
   threshold calibrated on unsafe survivor scores; BLOCK (BLACK) at
   risk >= 0.90; otherwise ESCALATE (AMBER) to human review. Fail closed.

Batch: `POST /api/simulators/run-all` runs all 10 merchant simulators
(honest + fraudulent) and returns a summary; UI button "Run all 10".
Every run writes audit entries with gate counts, failed gates, risk,
alpha and threshold.

## Real-data model evaluation (IEEE-CIS, local only)

Dataset present locally (`~/workspace/razorpay-ai-builder/data/`, Kaggle
competition rules: **never committed or pushed**). Re-ran training/eval
17 Dec 2026 (`python3 -m app.ieee_evaluation`, 67s):

- 590,540 transactions, 3.499% fraud, time-ordered 60/20/20 split,
  leak-free features fitted on train only, logistic regression.
- ROC-AUC **0.8518**, PR-AUC 0.4139.
- Alpha = 2%: threshold 0.005073, automation 20.97%, **fraud auto-passed
  2.95% — the 2% bound did NOT hold under time drift**; precision flagged
  0.0423, recall flagged 0.9705.
- Caveat: Vesta e-commerce card transactions, not UPI/mandates/agent
  actions. This validates risk scoring + abstention on real transactions;
  Lifafa's in-product calibration remains a labelled synthetic set until
  real labelled mandate data exists. Recalibrate as data drifts.
