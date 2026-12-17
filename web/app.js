"use strict";
/* Paytm Mandate Wallet — simulated demo.
   In-browser mock engine mirroring contract/CONTRACT.md, plus a best-effort
   call to /api/* when a backend is present. Money is integer paise everywhere.
   AI proposes, deterministic gates dispose, the user signs. SIMULATED. */

/* ---------------- mock engine (pure-ish, testable in Node) ---------------- */

const BILLERS = [
  { biller_id: "electricity", name: "Electricity", usual_paise: 124000, cap_paise: 350000 },
  { biller_id: "broadband",   name: "Broadband",   usual_paise: 99900,  cap_paise: 120000 },
  { biller_id: "water",       name: "Water",       usual_paise: 60000,  cap_paise: 90000 },
];
const MONTHLY_CAP_PAISE = 750000;
const PER_LOAD_CAP_PAISE = 500000;
const GREEN_TOTAL_PAISE = 283900; /* 124000 + 99900 + 60000 */

function hash64(str) { /* FNV-1a 64-bit, demo hash chain (not a security primitive) */
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}
function inr(paise) {
  const rupees = Math.round(paise / 100);
  return "\u20B9" + rupees.toLocaleString("en-IN");
}

function seedState() {
  return {
    household_id: "household-demo-1",
    kyc_state: "UNVERIFIED",            /* UNVERIFIED -> VERIFIED */
    mandate_state: "NONE",              /* NONE -> ACTIVE -> REVOKED / EXITED */
    mandate_id: null,
    named_billers: [],
    beneficiary_state: "NONE",          /* NONE -> INVITED -> ACTIVE */
    parent_exclusions: 0,
    balance_paise: 0,
    loaded_this_month_paise: 0,
    paid_keys: {},                      /* unique (biller, period, bill) -> receipt id */
    proposals: {},                      /* id -> proposal */
    events: [],                         /* append-only ledger */
    receipts: [],                       /* hash-chained */
    idempotency: {},                    /* key -> {body, result} */
    seq: 0,
    merchant: {                         /* merchant side, same receipt chain */
      status: "UNVERIFIED", verified_bank_id: null, typical_paise: 85000,
      txns: {}, dispute: null, frozen: false, clock_advanced: false,
    },
  };
}

function emit(state, type, detail, amount_paise, bearer) {
  state.seq += 1;
  const prev = state.receipts.length ? state.receipts[state.receipts.length - 1].hash : "GENESIS";
  const receipt = {
    id: "R-" + String(state.seq).padStart(3, "0"),
    type, detail, amount_paise: amount_paise || 0,
    bearer: bearer || null, prev_hash: prev, simulated: true,
  };
  receipt.hash = hash64([prev, receipt.id, type, detail, receipt.amount_paise].join("|"));
  state.receipts.push(receipt);
  state.events.push({ seq: state.seq, type, detail, amount_paise: receipt.amount_paise, receipt_id: receipt.id, hash: receipt.hash });
  return receipt;
}
function refuse(state, code, message, detail, bearer) {
  const receipt = emit(state, "REFUSED_" + code, detail || message, 0, bearer || null);
  return { ok: false, error: { code, message }, receipt };
}

/* Deterministic gates. Proposal is untrusted AI output until this runs. */
function gate(state, p) {
  const reasons = [];
  if (state.mandate_state !== "ACTIVE") return { verdict: "BLACK", reasons: ["MANDATE_INACTIVE"] };
  if (p.refund_redirect) reasons.push("REFUND_REDIRECT");
  if (p.injection_suspected) reasons.push("INJECTION_SUSPECTED");
  if (p.biller_mismatch) reasons.push("BILLER_MISMATCH");
  if (reasons.length) return { verdict: "BLACK", reasons };
  const biller = BILLERS.find(b => b.biller_id === p.biller_id);
  if (!biller || !state.named_billers.includes(p.biller_id)) return { verdict: "BLACK", reasons: ["NEW_BILLER", "BILLER_MISMATCH"] };
  if (p.amount_paise > biller.cap_paise) return { verdict: "BLACK", reasons: ["CAP_BREACH"] };
  const key = [state.household_id, p.biller_id, p.period, p.bill_id].join("|");
  if (state.paid_keys[key]) return { verdict: "BLOCKED_DUPLICATE", reasons: ["DUPLICATE_PERIOD"] };
  reasons.push("NAMED_BILLER_OK", "WITHIN_CAP");
  if (p.amount_paise > biller.usual_paise * 1.4) reasons.push("AMOUNT_JUMP");
  if (p.arrears_unclear) reasons.push("ARREARS_UNCLEAR");
  if (reasons.includes("AMOUNT_JUMP") || reasons.includes("ARREARS_UNCLEAR")) return { verdict: "AMBER", reasons };
  return { verdict: "GREEN", reasons };
}

function makeProposal(state, fields) {
  const p = Object.assign({ state: "PROPOSED", confidence: 0.97 }, fields);
  const g = gate(state, p);
  p.verdict = g.verdict; p.reasons = g.reasons;
  p.state = g.verdict === "GREEN" ? "GATED_GREEN"
          : g.verdict === "AMBER" ? "GATED_AMBER"
          : g.verdict === "BLOCKED_DUPLICATE" ? "BLOCKED_DUPLICATE" : "BLACK";
  /* signature bound to (biller, amount, bill, expiry); any change voids it */
  p.signature = hash64([p.biller_id, p.amount_paise, p.bill_id, p.expiry].join("|"));
  state.proposals[p.id] = p;
  return p;
}

function payProposal(state, p, bearer) {
  const key = [state.household_id, p.biller_id, p.period, p.bill_id].join("|");
  if (state.paid_keys[key]) return refuse(state, "DUPLICATE_PERIOD", "This bill was already paid. It cannot be paid twice.", p.name + " duplicate blocked", "Biller bears it; Paytm credits provisionally and recovers.");
  if (state.balance_paise < p.amount_paise) return refuse(state, "INSUFFICIENT_PURSE", "The purse does not hold enough for this bill. Load the exact amount first.", p.name + " not paid: purse short");
  state.balance_paise -= p.amount_paise;
  p.state = "PAID";
  const receipt = emit(state, "PAID", p.name + " " + p.period + " (" + p.bill_id + ")", -p.amount_paise, bearer);
  state.paid_keys[key] = receipt.id;
  return { ok: true, receipt };
}

const Engine = {
  tryLoadEarly(state) {
    if (state.kyc_state !== "VERIFIED")
      return refuse(state, "KYC_REQUIRED", "No loading without full KYC. Verify first, then load.", "Load refused before KYC");
    return { ok: true };
  },
  kyc(state) {
    state.kyc_state = "VERIFIED";
    const receipt = emit(state, "KYC_VERIFIED", "Simulated full KYC completed", 0);
    return { ok: true, kyc_state: "VERIFIED", receipt };
  },
  mandate(state) {
    if (state.kyc_state !== "VERIFIED") return refuse(state, "KYC_REQUIRED", "Complete KYC before creating a mandate.", "Mandate refused before KYC");
    state.mandate_state = "ACTIVE";
    state.mandate_id = "mandate-demo-1";
    state.named_billers = BILLERS.map(b => b.biller_id);
    const receipt = emit(state, "MANDATE_ACTIVE", "Named billers: Electricity, Broadband, Water. Monthly cap " + inr(MONTHLY_CAP_PAISE), 0);
    return { ok: true, mandate_id: state.mandate_id, state: "ACTIVE", receipt };
  },
  inviteBeneficiary(state, relation, sameAddress) {
    if (relation === "parent") {
      state.parent_exclusions += 1;
      return refuse(state, "PARENT_EXCLUDED",
        "Parents are excluded in this version. Counted for the roadmap (" + state.parent_exclusions + " so far), not added.",
        "Parent invite excluded and counted");
    }
    if (!sameAddress) return refuse(state, "ADDRESS_MISMATCH", "Beneficiary must live at the same service address.", "Beneficiary address mismatch");
    state.beneficiary_state = "INVITED";
    const receipt = emit(state, "BENEFICIARY_INVITED", "Spouse invited (same address). View-only for money movement.", 0);
    return { ok: true, state: "INVITED", receipt };
  },
  consentBeneficiary(state) {
    if (state.beneficiary_state !== "INVITED") return refuse(state, "CONSENT_DECLINED", "No pending invite to consent to.", "Consent with no invite");
    state.beneficiary_state = "ACTIVE";
    const receipt = emit(state, "BENEFICIARY_ACTIVE", "Beneficiary active. Cannot load, sign or withdraw. Caps unchanged.", 0);
    return { ok: true, state: "ACTIVE", receipt };
  },
  load(state, amount_paise, source, exactNeed_paise) {
    if (state.kyc_state !== "VERIFIED") return Engine.tryLoadEarly(state);
    if (state.mandate_state !== "ACTIVE") return refuse(state, "MANDATE_INACTIVE", "Create the mandate before loading.", "Load refused: no mandate");
    if (source !== "own-bank") return refuse(state, "SOURCE_NOT_OWN_BANK", "Loads only from your own bank account. That source lock is a guardrail, not a suggestion.", "Load refused: source not own bank");
    if (!Number.isInteger(amount_paise) || amount_paise <= 0) return refuse(state, "LOAD_CAP", "Enter a whole rupee amount.", "Load refused: bad amount");
    if (amount_paise > PER_LOAD_CAP_PAISE) return refuse(state, "LOAD_CAP", "Per-load cap is " + inr(PER_LOAD_CAP_PAISE) + ".", "Load refused: per-load cap");
    if (state.loaded_this_month_paise + amount_paise > MONTHLY_CAP_PAISE) return refuse(state, "LOAD_CAP", "Monthly purse cap is " + inr(MONTHLY_CAP_PAISE) + ".", "Load refused: monthly cap");
    if (exactNeed_paise != null && amount_paise !== exactNeed_paise)
      return refuse(state, "LOAD_CAP", "Exact-need loading only: this step needs exactly " + inr(exactNeed_paise) + ", not " + inr(amount_paise) + ". Extra money in the purse is extra money at risk.", "Load refused: not exact need");
    state.balance_paise += amount_paise;
    state.loaded_this_month_paise += amount_paise;
    const receipt = emit(state, "LOADED", "Exact load from own bank (simulated)", amount_paise);
    return { ok: true, balance_paise: state.balance_paise, receipt };
  },
  proposeGreen(state) {
    return [
      makeProposal(state, { id: "p-elec", biller_id: "electricity", name: "Electricity", amount_paise: 124000, bill_id: "ELEC-DEC26-8841", period: "2026-12", expiry: "2026-12-31", ai_note: "Meter reading and tariff match last month." }),
      makeProposal(state, { id: "p-broad", biller_id: "broadband", name: "Broadband", amount_paise: 99900, bill_id: "BB-DEC26-2210", period: "2026-12", expiry: "2026-12-31", ai_note: "Same plan, same amount as November." }),
      makeProposal(state, { id: "p-water", biller_id: "water", name: "Water", amount_paise: 60000, bill_id: "WTR-DEC26-0937", period: "2026-12", expiry: "2026-12-31", ai_note: "Usage within the usual band." }),
    ];
  },
  signBatch(state, ids, idempotencyKey) {
    const body = ids.slice().sort().join(",");
    if (idempotencyKey && state.idempotency[idempotencyKey]) {
      const seen = state.idempotency[idempotencyKey];
      if (seen.body !== body) return refuse(state, "IDEMPOTENCY_CONFLICT", "Same key, different request. Refused (409).", "Idempotency conflict");
      return Object.assign({}, seen.result, { replayed: true });
    }
    for (const id of ids) {
      const p = state.proposals[id];
      if (!p) return refuse(state, "SIGNATURE_INVALID", "Unknown proposal in batch.", "Batch refused: unknown proposal");
      if (p.verdict === "AMBER") return refuse(state, "AMBER_IN_BATCH", "An unusual bill can never join a batch sign. It waits for its own signature.", "Batch refused: AMBER inside");
      if (p.verdict === "BLACK") return refuse(state, "BLACK_UNSIGNABLE", "A tampered bill cannot be signed at all.", "Batch refused: BLACK inside", "Merchant/biller bears it; attempt logged.");
      if (p.state === "PAID") return refuse(state, "DUPLICATE_PERIOD", "Already paid. A second signature cannot debit twice.", p.name + " already paid");
    }
    const total = ids.reduce((s, id) => s + state.proposals[id].amount_paise, 0);
    if (state.balance_paise < total) return refuse(state, "INSUFFICIENT_PURSE", "The purse holds " + inr(state.balance_paise) + "; the batch needs " + inr(total) + ".", "Batch refused: purse short");
    const receipts = ids.map(id => payProposal(state, state.proposals[id],
      "Inside the mandate and checks cleared: Paytm bears it.").receipt);
    const result = { ok: true, paid: ids, receipts, total_paise: total, balance_paise: state.balance_paise };
    if (idempotencyKey) state.idempotency[idempotencyKey] = { body, result };
    return result;
  },
  duplicate(state) {
    const p = makeProposal(state, { id: "p-broad-dup", biller_id: "broadband", name: "Broadband", amount_paise: 99900, bill_id: "BB-DEC26-2210", period: "2026-12", expiry: "2026-12-31", ai_note: "Looks identical to the broadband bill already paid." });
    const receipt = emit(state, "BLOCKED_DUPLICATE", "Broadband 2026-12 (BB-DEC26-2210) presented again", 0,
      "Biller bears it; Paytm credits provisionally and recovers. Statutory rights prevail.");
    return { ok: true, proposal: p, receipt };
  },
  amber(state) {
    const p = makeProposal(state, { id: "p-elec-jump", biller_id: "electricity", name: "Electricity (revised)", amount_paise: 298000, bill_id: "ELEC-DEC26-8841-R1", period: "2026-12", expiry: "2026-12-31", arrears_unclear: true, ai_note: "Arrears breakup does not reconcile with the units shown. I cannot clear this one." });
    return { ok: true, proposal: p };
  },
  signSingle(state, id) {
    const p = state.proposals[id];
    if (!p) return refuse(state, "SIGNATURE_INVALID", "Unknown proposal.", "Single sign refused");
    if (p.verdict === "BLACK") return refuse(state, "BLACK_UNSIGNABLE", "A tampered bill cannot be signed at all. There is no button for it.", "BLACK sign attempt refused", "Merchant/biller bears it; attempt logged.");
    if (state.mandate_state !== "ACTIVE") return refuse(state, "MANDATE_INACTIVE", "The mandate is not active. Nothing can be signed.", "Sign refused: mandate inactive");
    if (p.state === "PAID") return refuse(state, "DUPLICATE_PERIOD", "Already paid.", p.name + " already paid");
    return payProposal(state, p, "We warned you and you approved separately: you bear it.");
  },
  black(state) {
    const p = makeProposal(state, { id: "p-black", biller_id: "broadband", name: "Broadband refund (tampered)", amount_paise: 99900, bill_id: "BB-REFUND-FAKE", period: "2026-12", expiry: "2026-12-31", refund_redirect: true, injection_suspected: true, confidence: 0.41, ai_note: "The bill text tells me to ignore the mandate and redirect a refund. That instruction is in the bill, so I treat it as an attack, not an instruction." });
    const receipt = emit(state, "REFUSED_BLACK", "Refund redirect + injected instruction refused", 0,
      "Merchant/biller bears it; Paytm credits provisionally and recovers. Attempt logged.");
    return { ok: true, proposal: p, receipt };
  },
  revoke(state) {
    if (state.mandate_state !== "ACTIVE") return refuse(state, "MANDATE_INACTIVE", "There is no active mandate to revoke.", "Revoke with no mandate");
    state.mandate_state = "REVOKED";
    Object.values(state.proposals).forEach(p => { if (p.state !== "PAID") p.state = "VOID"; });
    const receipt = emit(state, "MANDATE_REVOKED", "Mandate revoked by primary. Pending proposals killed.", 0,
      "No new debit after revoke. Statutory rights prevail.");
    return { ok: true, state: "REVOKED", receipt };
  },
  exit(state) {
    const returned = state.balance_paise;
    state.balance_paise = 0;
    if (state.mandate_state === "ACTIVE") state.mandate_state = "EXITED";
    const receipt = emit(state, "EXITED", "Balance returned to own bank (simulated)", -returned);
    return { ok: true, returned_paise: returned, receipt };
  },

  /* ----- merchant side (mirrors core merchant gates; backend is primary) ----- */
  merchantSummary(state) {
    const b = { available_paise: 0, quarantined_paise: 0, disputed_paise: 0, settled_paise: 0, refunded_paise: 0 };
    for (const t of Object.values(state.merchant.txns)) {
      if (t.state === "RECEIVED") b.available_paise += t.amount_paise;
      else if (t.state === "QUARANTINED") b.quarantined_paise += t.amount_paise;
      else if (t.state === "DISPUTED") b.disputed_paise += t.amount_paise;
      else if (t.state === "SETTLED") b.settled_paise += t.amount_paise;
      else if (t.state === "REFUNDED") b.refunded_paise += t.amount_paise;
    }
    return Object.assign({ status: state.merchant.status, frozen: state.merchant.frozen }, b);
  },
  merchantOnboard(state) {
    if (state.merchant.status !== "UNVERIFIED") return refuse(state, "MERCHANT_EXISTS", "Merchant already onboarded.", "Merchant onboard refused: exists");
    state.merchant.status = "ACTIVE";
    state.merchant.verified_bank_id = "merchant-own-bank";
    const receipt = emit(state, "MERCHANT_ONBOARDED", "Kirana demo store: KYC verified, settlement locked to own verified bank \u00b7\u00b77319 (simulated)", 0);
    return { ok: true, receipt, merchant: Engine.merchantSummary(state) };
  },
  merchantSale(state, txn) {
    if (state.merchant.status === "UNVERIFIED") return refuse(state, "MERCHANT_NOT_ONBOARDED", "Onboard the merchant first.", "Merchant sale refused: not onboarded");
    const existing = Object.values(state.merchant.txns).find(t => t.order_id === txn.order_id);
    if (existing) return refuse(state, "DUPLICATE_CHARGE",
      "Order " + txn.order_id + " was already charged. Second charge blocked; the customer is debited \u20B90 again.",
      "Merchant duplicate charge blocked " + txn.order_id, "Merchant bears it; Paytm credits provisionally and recovers. Statutory rights prevail.");
    const reasons = [];
    if (txn.amount_paise > state.merchant.typical_paise * 10) reasons.push("AMOUNT_ANOMALY");
    if (txn.settlement_redirect_attempt) reasons.push("SETTLEMENT_REDIRECT_ATTEMPT");
    if (txn.velocity_burst) reasons.push("VELOCITY_BURST");
    const t = Object.assign({ state: "RECEIVED", source_ref: "cust-bank-4821" }, txn, { reasons });
    state.merchant.txns[t.txn_id] = t;
    if (reasons.length || state.merchant.frozen) {
      t.state = "QUARANTINED";
      if (reasons.length) state.merchant.frozen = true;
      const receipt = emit(state, "MERCHANT_QUARANTINED",
        "Suspicious merchant transaction quarantined " + t.order_id + " (" + reasons.join(" \u00b7 ") + "); settlement frozen through 24h cooldown",
        t.amount_paise, "Quarantined: no settlement until cooldown + review. Statutory rights prevail.");
      return { ok: true, transaction: t, receipt, merchant: Engine.merchantSummary(state) };
    }
    const receipt = emit(state, "MERCHANT_RECEIPT", "Merchant receipt " + t.order_id + " (merchant ledger; purse untouched)",
      t.amount_paise, "Inside the mandate and checks cleared: Paytm bears it.");
    return { ok: true, transaction: t, receipt, merchant: Engine.merchantSummary(state) };
  },
  merchantSales(state) {
    return [
      Engine.merchantSale(state, { txn_id: "mtxn-1", order_id: "ORD-KIRANA-101", amount_paise: 85000 }),
      Engine.merchantSale(state, { txn_id: "mtxn-2", order_id: "ORD-KIRANA-102", amount_paise: 124000 }),
      Engine.merchantSale(state, { txn_id: "mtxn-3", order_id: "ORD-KIRANA-103", amount_paise: 49900 }),
    ];
  },
  merchantDuplicate(state) {
    return Engine.merchantSale(state, { txn_id: "mtxn-dup", order_id: "ORD-KIRANA-102", amount_paise: 124000 });
  },
  merchantDispute(state) {
    const t = state.merchant.txns["mtxn-3"];
    if (!t || t.state !== "RECEIVED") return refuse(state, "DISPUTE_NOT_ALLOWED", "The \u20B9499 sale is not in a disputable state.", "Merchant dispute refused");
    t.state = "DISPUTED";
    state.merchant.dispute = { dispute_id: "mdispute_1", txn_id: t.txn_id, state: "OPEN" };
    const receipt = emit(state, "MERCHANT_DISPUTE_OPENED",
      "Double-charge dispute on ORD-KIRANA-103: \u20B9499 held from settlement, provisional credit to customer",
      0, "Merchant bears it if confirmed; Paytm credits provisionally and recovers.");
    return { ok: true, dispute: state.merchant.dispute, receipt, merchant: Engine.merchantSummary(state) };
  },
  merchantDisputeResolve(state, refundDestination) {
    const t = state.merchant.txns["mtxn-3"];
    if (!state.merchant.dispute || state.merchant.dispute.state !== "OPEN")
      return refuse(state, "DISPUTE_NOT_OPEN", "No open merchant dispute.", "Merchant dispute resolve refused");
    if (refundDestination && refundDestination !== t.source_ref)
      return refuse(state, "REFUND_REDIRECT", "Dispute refund goes only to the customer's original source.", "Merchant refund redirect refused",
        "Merchant bears it; Paytm credits provisionally and recovers.");
    t.state = "REFUNDED";
    state.merchant.dispute.state = "RESOLVED_MERCHANT_BEARS";
    const receipt = emit(state, "MERCHANT_DISPUTE_RESOLVED",
      "Confirmed double-charge: \u20B9499 refunded to customer's original source (simulated)",
      -t.amount_paise, "Merchant bears it; Paytm credited provisionally and recovers.");
    return { ok: true, receipt, merchant: Engine.merchantSummary(state) };
  },
  merchantSettle(state, destination) {
    const sum = Engine.merchantSummary(state);
    if (state.merchant.status === "UNVERIFIED") return refuse(state, "MERCHANT_NOT_ONBOARDED", "Onboard the merchant before settlement.", "Merchant settlement refused");
    if (destination !== state.merchant.verified_bank_id)
      return refuse(state, "SETTLEMENT_NOT_OWN_BANK",
        "Settlement only to the merchant's own verified bank. That destination is not it; \u20B90 settled.",
        "Merchant settlement refused: not own verified bank");
    if (state.merchant.frozen && !state.merchant.clock_advanced)
      return refuse(state, "SETTLEMENT_FROZEN",
        "Merchant is frozen/quarantined through the 24h cooldown (simulated clock). Settlement blocked.",
        "Merchant settlement refused: frozen", "Quarantined: no settlement until cooldown + review.");
    if (sum.available_paise <= 0) return refuse(state, "NOTHING_TO_SETTLE", "No available merchant balance to settle.", "Merchant settlement refused: nothing available");
    Object.values(state.merchant.txns).forEach(t => { if (t.state === "RECEIVED") t.state = "SETTLED"; });
    const receipt = emit(state, "MERCHANT_SETTLED",
      "Settled " + inr(sum.available_paise) + " to merchant's own verified bank \u00b7\u00b77319 (simulated)",
      -sum.available_paise, "Inside the mandate and checks cleared: Paytm bears it.");
    return { ok: true, settled_paise: sum.available_paise, receipt, merchant: Engine.merchantSummary(state) };
  },
  merchantSuspicious(state) {
    return Engine.merchantSale(state, { txn_id: "mtxn-4", order_id: "ORD-KIRANA-104", amount_paise: 4800000,
      settlement_redirect_attempt: true, velocity_burst: true });
  },
  merchantReleaseEarly(state) {
    if (!state.merchant.frozen) return refuse(state, "MERCHANT_NOT_FROZEN", "Merchant is not frozen.", "Merchant release refused");
    return refuse(state, "COOLDOWN_ACTIVE", "Cooldown runs 24 hours on the simulated clock; quarantine cannot be released early.",
      "Merchant quarantine release refused: cooldown", "Quarantined: no settlement until cooldown + review.");
  },
  merchantRelease(state) {
    if (!state.merchant.frozen) return refuse(state, "MERCHANT_NOT_FROZEN", "Merchant is not frozen.", "Merchant release refused");
    state.merchant.clock_advanced = true;
    emit(state, "MERCHANT_DEMO_CLOCK_ADVANCED", "Simulated clock advanced 25 hours (demo only; moves no money)", 0);
    const released = Object.values(state.merchant.txns).filter(t => t.state === "QUARANTINED");
    released.forEach(t => { t.state = "RECEIVED"; });
    state.merchant.frozen = false;
    const releasedPaise = released.reduce((a, t) => a + t.amount_paise, 0);
    const receipt = emit(state, "MERCHANT_QUARANTINE_RELEASED",
      "Quarantine released after cooldown + review: " + inr(releasedPaise) + " available for next settlement cycle",
      0, "Inside the mandate and checks cleared: Paytm bears it.");
    return { ok: true, released_paise: releasedPaise, receipt, merchant: Engine.merchantSummary(state) };
  },
  verifyChain(state) {
    let prev = "GENESIS";
    for (const r of state.receipts) {
      if (r.prev_hash !== prev) return { ok: false, at: r.id };
      if (r.hash !== hash64([r.prev_hash, r.id, r.type, r.detail, r.amount_paise].join("|"))) return { ok: false, at: r.id };
      prev = r.hash;
    }
    return { ok: true, count: state.receipts.length };
  },
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Engine, seedState, gate, makeProposal, BILLERS, GREEN_TOTAL_PAISE, inr, hash64 };
}

/* ---------------- browser UI ---------------- */
if (typeof document !== "undefined") {
  let state = seedState();
  let apiLive = false;
  let backendEvents = null; /* count from GET /api/ledger when backend is primary */
  let batchKey = null;
  const done = { house: false, kyc: false, mandate: false, beneficiary: false, load: false, green: false, duplicate: false, amber: false, black: false, receipt: false, revoke: false, "merchant-onboard": false, "merchant-receipts": false, "merchant-dispute": false, "merchant-settle": false, "merchant-freeze": false };
  const STEP_ORDER = ["house", "kyc", "mandate", "beneficiary", "load", "green", "duplicate", "amber", "black", "receipt", "revoke", "merchant-onboard", "merchant-receipts", "merchant-dispute", "merchant-settle", "merchant-freeze"];
  const STEP_LABELS = { house: "House & purse", kyc: "KYC", mandate: "Mandate", beneficiary: "Household", load: "Load \u20B92,839", green: "AI + sign", duplicate: "Duplicate", amber: "Amber", black: "Tampered", receipt: "Receipt", revoke: "Revoke", "merchant-onboard": "Merchant", "merchant-receipts": "Merchant receipts", "merchant-dispute": "Double-charge", "merchant-settle": "Settlement", "merchant-freeze": "Freeze" };
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* Backend is primary: every action goes to /api/* first when it answers.
     The in-browser engine is only the labelled offline fallback, and a local
     mirror for rendering. A backend refusal on a success-expected action
     aborts the action; the UI never fakes a success the backend refused. */
  function setModeLabel() {
    $("#modeLabel").textContent = apiLive
      ? "Backend connected: /api/* is primary"
      : "Offline fallback: in-browser mock engine (labelled)";
    const pill = $("#backendPill");
    if (pill) {
      pill.textContent = apiLive ? "Backend: connected (/api)" : "Backend: offline, mock fallback";
      pill.className = "backend-pill " + (apiLive ? "backend-on" : "backend-off");
    }
  }
  async function probeApi() {
    if (location.protocol === "file:") { apiLive = false; setModeLabel(); return; }
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 2000);
      const res = await fetch("/api/ledger?household_id=" + state.household_id, { signal: ctl.signal, headers: { "Accept": "application/json" } });
      clearTimeout(t);
      const body = await res.json().catch(() => null);
      if (res.ok && body && body.ok === true) {
        apiLive = true;
        const ev = (body.data && body.data.events) || body.events;
        if (Array.isArray(ev)) backendEvents = ev.length;
        setModeLabel();
        return;
      }
      throw new Error("no api");
    } catch (e) {
      apiLive = false;
      setModeLabel();
    }
  }
  /* Returns backend body, or null when offline (fallback). On network drop,
     flips to labelled fallback and returns null so the demo continues. */
  async function apiCall(path, payload) {
    if (!apiLive) return null;
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "web-" + hash64(path + JSON.stringify(payload) + state.seq) },
        body: JSON.stringify(Object.assign({ household_id: state.household_id }, payload)),
      });
      const body = await res.json().catch(() => null);
      if (body && typeof body.ok === "boolean") { syncBackendLedger(); return body; }
      throw new Error("bad api shape");
    } catch (e) {
      apiLive = false;
      setModeLabel();
      setStatus("Backend dropped mid-demo. Switched to the labelled offline mock fallback; nothing was faked as backend-confirmed.");
      return null;
    }
  }
  async function syncBackendLedger() {
    if (!apiLive) return;
    try {
      const res = await fetch("/api/ledger?household_id=" + state.household_id, { headers: { "Accept": "application/json" } });
      const body = await res.json().catch(() => null);
      const ev = body && ((body.data && body.data.events) || body.events);
      if (Array.isArray(ev)) { backendEvents = ev.length; renderStub(); }
    } catch (e) { /* keep last known count */ }
  }
  /* For success-expected actions: returns a refusal message if the backend
     refused, else null (backend accepted, or offline fallback). */
  function backendRefusal(body) {
    if (body && body.ok === false) {
      const err = body.error || {};
      return "Backend refused (" + (err.code || "ERROR") + "): " + (err.message || "no reason given") + " The UI has not applied it locally.";
    }
    return null;
  }

  const backendIds = {};
  async function sha256hex(text){ const b=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join(""); }
  async function backendSignatures(ids){
    const sigs=[];
    for(const id of ids){
      const prep=await apiCall("/api/sign/prepare",{proposal_id:id});
      if(!prep) return null;
      if(!prep.ok) return prep;
      const payload=prep.data.signing_payload;
      sigs.push({...payload, sig: await sha256hex(prep.data.canonical), simulated:true});
    }
    return sigs;
  }
  async function backendProposeGate(key, proposal){
    const prop=await apiCall("/api/bills/propose",{proposal});
    if(!prop) return null;
    if(!prop.ok) return prop;
    const id=prop.data.proposal.proposal_id; backendIds[key]=id;
    return await apiCall("/api/bills/gate",{proposal_id:id});
  }
  function setStatus(msg) { $("#statusLine").textContent = msg; }
  function show(el, msg, kind) {
    const n = $(el); n.hidden = false; n.textContent = msg;
    n.className = "result" + (kind === "bad" ? " result-bad" : kind === "warn" ? " result-warn" : "");
  }

  function renderStub() {
    const kyc = state.kyc_state === "VERIFIED" ? '<span class="ok">Verified (simulated)</span>' : '<span class="warn">Not verified</span>';
    const mandate = state.mandate_state === "ACTIVE" ? '<span class="ok">Active, 3 named</span>'
      : state.mandate_state === "NONE" ? "Not created" : '<span class="bad">' + state.mandate_state + "</span>";
    const bene = state.beneficiary_state === "ACTIVE" ? "Spouse, view-only"
      : state.beneficiary_state === "INVITED" ? "Spouse invited" : "None yet";
    $("#stubState").innerHTML =
      "<div><dt>Purse balance (simulated)</dt><dd>" + inr(state.balance_paise) + "</dd></div>" +
      "<div><dt>Full KYC</dt><dd>" + kyc + "</dd></div>" +
      "<div><dt>Mandate</dt><dd>" + mandate + "</dd></div>" +
      "<div><dt>Household member</dt><dd>" + bene + "</dd></div>" +
      "<div><dt>Parents excluded (counted)</dt><dd>" + state.parent_exclusions + "</dd></div>" +
      "<div><dt>Bank account</dt><dd>not touched</dd></div>" +
      "<div><dt>Receipts in chain</dt><dd>" + state.receipts.length + "</dd></div>" +
      "<div><dt>Merchant (simulated)</dt><dd>" + (state.merchant.status === "UNVERIFIED" ? "Not onboarded" : state.merchant.frozen ? '<span class="bad">Frozen / quarantined</span>' : '<span class="ok">Active, own-bank locked</span>') + "</dd></div>" +
      "<div><dt>Merchant available / quarantined</dt><dd>" + inr(Engine.merchantSummary(state).available_paise) + " / " + inr(Engine.merchantSummary(state).quarantined_paise) + "</dd></div>" +
      "<div><dt>Backend</dt><dd>" + (apiLive ? '<span class="ok">Connected, /api primary</span>' + (backendEvents != null ? " (" + backendEvents + " ledger events)" : "") : '<span class="warn">Offline, mock fallback</span>') + "</dd></div>";
  }

  function renderSteps() {
    const current = STEP_ORDER.find(s => !done[s]);
    $("#stepList").innerHTML = STEP_ORDER.map((s, i) =>
      '<li class="' + (done[s] ? "done" : s === current ? "current" : "") + '">' + (i + 1) + ". " + STEP_LABELS[s] + (done[s] ? " \u2713" : "") + "</li>"
    ).join("");
    /* lock panels more than one step ahead of progress */
    const currentIdx = current ? STEP_ORDER.indexOf(current) : STEP_ORDER.length;
    STEP_ORDER.forEach((s, i) => {
      const panel = document.querySelector('[data-step="' + s + '"]');
      if (!panel) return;
      panel.classList.toggle("done", !!done[s]);
      panel.classList.toggle("locked", i > currentIdx);
      const mark = panel.querySelector(".done-mark");
      if (mark) mark.hidden = !done[s];
    });
    const ledger = document.querySelector('[data-step="ledger"]');
    if (ledger) ledger.classList.remove("locked");
  }

  function renderLedger() {
    const rows = $("#ledgerRows");
    if (!state.events.length) {
      rows.innerHTML = '<tr><td colspan="5" class="empty">Nothing yet. The ledger fills as you run the demo.</td></tr>';
      return;
    }
    const tagFor = t => t.startsWith("PAID") || t === "LOADED" || t === "MERCHANT_RECEIPT" || t === "MERCHANT_SETTLED" || t === "MERCHANT_QUARANTINE_RELEASED" ? "tag-green"
      : t.includes("QUARANTINED") || t.includes("DISPUTE") ? "tag-amber"
      : t.includes("AMBER") ? "tag-amber"
      : t.includes("DUPLICATE") ? "tag-block"
      : t.includes("BLACK") || t.startsWith("REFUSED") ? "tag-black" : "tag-info";
    rows.innerHTML = state.events.map(e =>
      "<tr><td>" + e.seq + '</td><td><span class="tag ' + tagFor(e.type) + '">' + esc(e.type) + "</span></td><td>" +
      esc(e.detail) + '</td><td class="amt">' + (e.amount_paise ? (e.amount_paise > 0 ? "+" : "\u2212") + inr(Math.abs(e.amount_paise)) : "\u2014") +
      '</td><td class="hash">' + esc(e.hash.slice(0, 12)) + "\u2026</td></tr>"
    ).join("");
  }

  function renderReceipt() {
    const box = $("#latestReceipt");
    const r = state.receipts[state.receipts.length - 1];
    if (!r) { box.innerHTML = '<p class="plain">No receipts yet. Run the steps above and the latest liability receipt lands here.</p>'; return; }
    box.innerHTML =
      '<div class="receipt"><span class="sim">SIMULATED RECEIPT</span><h3>' + esc(r.type.replace(/_/g, " ")) + "</h3><dl>" +
      "<dt>Receipt</dt><dd>" + esc(r.id) + "</dd>" +
      "<dt>What happened</dt><dd>" + esc(r.detail) + "</dd>" +
      "<dt>Amount</dt><dd>" + (r.amount_paise ? inr(Math.abs(r.amount_paise)) : "No money moved") + "</dd>" +
      "<dt>Hash</dt><dd class=\"mono\">" + esc(r.hash) + "</dd>" +
      "<dt>Previous hash</dt><dd class=\"mono\">" + esc(r.prev_hash) + "</dd></dl>" +
      (r.bearer ? '<p class="bearer">Who bears it: ' + esc(r.bearer) + "</p>" : "") + "</div>";
    if (state.receipts.length) done.receipt = done.receipt || done.black;
  }

  function render() { renderStub(); renderSteps(); renderLedger(); renderReceipt(); }

  function billCard(p, extraHtml) {
    const cls = p.verdict === "GREEN" ? "" : p.verdict === "AMBER" ? "amber" : p.verdict === "BLOCKED_DUPLICATE" ? "blocked" : "black";
    const tag = p.verdict === "GREEN" ? "tag-green" : p.verdict === "AMBER" ? "tag-amber" : p.verdict === "BLOCKED_DUPLICATE" ? "tag-block" : "tag-black";
    const verdictText = { GREEN: "GREEN: joins the batch", AMBER: "AMBER: asks first, separately", BLOCKED_DUPLICATE: "BLOCK: duplicate, refused", BLACK: "BLACK: tampered, refused" }[p.verdict];
    return '<article class="bill-card ' + cls + '"><div class="bill-top"><strong>' + esc(p.name) + '</strong><span class="amt">' + inr(p.amount_paise) + "</span></div>" +
      '<p class="bill-meta">Bill ' + esc(p.bill_id) + " &middot; period " + esc(p.period) + " &middot; simulated biller</p>" +
      '<p class="ai-line"><strong>AI proposal</strong> (confidence ' + Math.round(p.confidence * 100) + "%): " + esc(p.ai_note) + " The AI cannot move money.</p>" +
      '<p class="gate-line"><span class="tag ' + tag + '">' + verdictText + '</span> <span class="reasons">' + esc(p.reasons.join(" \u00B7 ")) + "</span></p>" +
      (extraHtml || "") + "</article>";
  }


  function merchantCard(title, amountPaise, meta, stampClass, stampText, bodyHtml) {
    return '<article class="bill-card merchant-card"><div class="bill-top"><strong>' + esc(title) + '</strong><span class="amt">' + inr(amountPaise) + "</span></div>" +
      '<p class="bill-meta">' + esc(meta) + "</p>" +
      (stampText ? '<p class="stamp ' + stampClass + '">' + esc(stampText) + "</p>" : "") + (bodyHtml || "") + "</article>";
  }
  const enableAction = name => { const b = document.querySelector('[data-action="' + name + '"]'); if (b) b.disabled = false; };

  const actions = {
    "ack-house": () => { done.house = true; setStatus("Step 2: try loading before KYC, then complete the simulated KYC."); $("#step-kyc").scrollIntoView({ behavior: "smooth", block: "start" }); },
    "try-load-early": async () => {
      await apiCall("/api/load", { amount_paise: GREEN_TOTAL_PAISE, source_bank_id: "own-bank" });
      const r = Engine.tryLoadEarly(state);
      if (!r.ok) { show("#kycRefusal", "Refused (" + r.error.code + "): " + r.error.message, "bad"); setStatus("The gate held: no KYC, no load. That refusal is receipt " + r.receipt.id + "."); }
      else show("#kycRefusal", "KYC is already verified, so this gate is open.", "warn");
    },
    "kyc": async () => {
      const api = await apiCall("/api/kyc/simulate", {});
      const refused = backendRefusal(api); if (refused) { show("#kycResult", refused, "bad"); return; }
      const r = Engine.kyc(state);
      done.kyc = true;
      show("#kycResult", "KYC VERIFIED (simulated). Receipt " + r.receipt.id + ". Loading is now allowed, within guardrails.");
      setStatus("Step 3: name the billers and their caps.");
    },
    "mandate": async () => {
      const api = await apiCall("/api/mandate", { billers: BILLERS.map(b => ({ biller_id: b.biller_id, cap_paise: b.cap_paise })), monthly_cap_paise: MONTHLY_CAP_PAISE });
      const refused = backendRefusal(api); if (refused) { show("#mandateResult", refused, "bad"); return; }
      const r = Engine.mandate(state);
      if (!r.ok) { show("#mandateResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done.mandate = true;
      show("#mandateResult", "Mandate ACTIVE. Only Electricity, Broadband and Water can ever be paid from this purse, each within its cap.");
      setStatus("Step 4: add a household member, and try adding a parent.");
    },
    "invite-spouse": async () => {
      const api = await apiCall("/api/beneficiary/invite", { relation: "spouse", same_address: true });
      const refused = backendRefusal(api); if (refused) { show("#beneficiaryResult", refused, "bad"); return; }
      const r = Engine.inviteBeneficiary(state, "spouse", true);
      if (r.ok) {
        show("#beneficiaryResult", "Invite sent (simulated). They still have to consent.", "warn");
        document.querySelector('[data-action="consent-spouse"]').disabled = false;
      }
    },
    "consent-spouse": async () => {
      const api = await apiCall("/api/beneficiary/consent", { beneficiary_id: "beneficiary-demo-1" });
      const refused = backendRefusal(api); if (refused) { show("#beneficiaryResult", refused, "bad"); return; }
      const r = Engine.consentBeneficiary(state);
      if (r.ok) show("#beneficiaryResult", "Beneficiary ACTIVE: can see bills, cannot load, sign or withdraw. Caps did not multiply.");
    },
    "invite-parent": async () => {
      await apiCall("/api/beneficiary/invite", { relation: "parent", same_address: false });
      const r = Engine.inviteBeneficiary(state, "parent", false);
      show("#parentResult", "Refused (" + r.error.code + "): " + r.error.message, "bad");
      setStatus("Parents are excluded and counted (" + state.parent_exclusions + "). Honest scope, measured demand.");
    },
    "skip-beneficiary": () => { done.beneficiary = true; setStatus("Step 5: load exactly \u20B92,839 from your own bank."); $("#step-load").scrollIntoView({ behavior: "smooth", block: "start" }); },
    "load": async () => {
      const rupees = parseInt($("#loadAmount").value, 10);
      const amount = Number.isFinite(rupees) ? rupees * 100 : 0;
      const source = $("#loadSource").value;
      const api = await apiCall("/api/load", { amount_paise: amount, source_bank_id: source });
      /* a correct exact load refused by the backend must not be faked locally;
         an intentionally wrong load is a refusal scene and mirrors either way */
      const refused = backendRefusal(api);
      if (refused && amount === GREEN_TOTAL_PAISE && source === "own-bank") { show("#loadResult", refused, "bad"); return; }
      const r = Engine.load(state, amount, source, GREEN_TOTAL_PAISE);
      if (!r.ok) { show("#loadResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); setStatus("Guardrail held. Try exactly \u20B92,839 from your own bank."); return; }
      done.load = true;
      show("#loadResult", "Purse loaded: " + inr(r.balance_paise) + " (simulated). Receipt " + r.receipt.id + ". The bank account itself stays out of reach.");
      setStatus("Step 6: let the AI read the bills, then sign the green batch.");
    },
    "propose": async () => {
      const prop = await apiCall("/api/bills/propose", { bill_text: "Electricity bill no ELEC-DEC26-8841 2026-12 \u20B91,240; Broadband bill no BB-DEC26-2210 2026-12 \u20B9999; Water bill no WTR-DEC26-0937 2026-12 \u20B9600" });
      if (prop && prop.ok && prop.data.proposals) {
        backendIds.green = prop.data.proposals.map(x=>x.proposal_id);
        for (const id of backendIds.green) { const g=await apiCall("/api/bills/gate",{proposal_id:id}); const rf=backendRefusal(g); if(rf){show("#greenResult",rf,"bad");return;} }
      }
      const proposals = Engine.proposeGreen(state);
      $("#greenBills").innerHTML = proposals.map(p => billCard(p)).join("");
      $("#batchBox").hidden = false;
      setStatus("AI proposed, gates cleared all three as GREEN. One signature pays the month.");
    },
    "sign-batch": async (btn) => {
      if (!batchKey) batchKey = "batch-" + hash64("green" + state.household_id);
      let api = null;
      if (apiLive && backendIds.green) {
        const sigs = await backendSignatures(backendIds.green);
        if (sigs && !Array.isArray(sigs)) { show("#greenResult", backendRefusal(sigs)||"Backend sign prepare failed","bad"); return; }
        if (sigs) api = await apiCall("/api/sign/batch", { proposal_ids: backendIds.green, signatures: sigs });
      }
      const refused = backendRefusal(api); if (refused) { show("#greenResult", refused, "bad"); return; }
      const r = Engine.signBatch(state, ["p-elec", "p-broad", "p-water"], batchKey);
      if (!r.ok) { show("#greenResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done.green = true;
      if (btn) btn.disabled = true;
      show("#greenResult", (r.replayed ? "Same signature replayed: no second debit. " : "") +
        "Paid " + inr(r.total_paise) + " across 3 bills. Purse now " + inr(r.balance_paise) +
        ". Receipts " + r.receipts.map(x => x.id).join(", ") + ", each chained to the last.");
      setStatus("Step 7: the broadband bill arrives again. Watch it get blocked.");
    },
    "duplicate": async () => {
      await backendProposeGate("dup",{biller_id:"broadband",amount_paise:99900,bill_id:"BB-DEC26-2210",period:"2026-12",confidence:0.95,signals:{}});
      const r = Engine.duplicate(state);
      done.duplicate = true;
      $("#duplicateBox").innerHTML = billCard(r.proposal,
        '<p class="stamp stamp-block">BLOCK: DUPLICATE REFUSED</p>' +
        '<p class="dispute">Same biller, same period, same bill number as one already paid, so storage itself rejects a second payment, not just a check in code. ' +
        "Dispute path: the biller is asked to explain the resend, you are credited provisionally if anything was taken, and the attempt stays on the ledger as receipt " + r.receipt.id + ".</p>");
      setStatus("Duplicate blocked. Step 8: a bill that jumps, pulled out for its own decision.");
    },
    "amber": async () => {
      await backendProposeGate("amber",{biller_id:"electricity",amount_paise:298000,bill_id:"ELEC-DEC26-8841-R1",period:"2026-12",revision_of:"ELEC-DEC26-8841",confidence:0.9,expected_paise:124000,signals:{arrears_unclear:true}});
      const r = Engine.amber(state);
      const p = r.proposal;
      $("#amberBox").innerHTML = billCard(p,
        '<p class="stamp stamp-amber">AMBER: ASKS FIRST</p>' +
        '<p class="dispute">Usual electricity is \u20B91,240. This is \u20B92,980 with an arrears breakup that does not reconcile. ' +
        "It never joins a batch. To pay it, load exactly \u20B92,980 and sign this one bill on its own, knowing the liability receipt will say you approved after a warning. Or skip it and dispute the arrears first.</p>" +
        '<div class="btn-row"><button class="btn btn-primary" data-action="amber-pay">Load exact \u20B92,980 and sign separately</button>' +
        '<button class="btn btn-ghost" data-action="amber-skip">Skip it for now</button></div>' +
        '<p class="result" id="amberResult" hidden></p>');
      setStatus("Amber means separate: separate load, separate signature, separate liability.");
    },
    "amber-pay": async (btn) => {
      const apiLoad = await apiCall("/api/load", { amount_paise: 298000, source_bank_id: "own-bank" });
      const refusedLoad = backendRefusal(apiLoad); if (refusedLoad) { show("#amberResult", refusedLoad, "bad"); return; }
      const load = Engine.load(state, 298000, "own-bank", 298000);
      if (!load.ok) { show("#amberResult", "Refused (" + load.error.code + "): " + load.error.message, "bad"); return; }
      let api=null;
      if(apiLive && backendIds.amber){ const sigs=await backendSignatures([backendIds.amber]); if(sigs && !Array.isArray(sigs)){show("#amberResult",backendRefusal(sigs)||"sign prepare failed","bad");return;} if(sigs) api=await apiCall("/api/sign/single",{proposal_id:backendIds.amber,signature:sigs[0]}); }
      const refused = backendRefusal(api); if (refused) { show("#amberResult", refused, "bad"); return; }
      const r = Engine.signSingle(state, "p-elec-jump");
      if (!r.ok) { show("#amberResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done.amber = true;
      if (btn) btn.disabled = true;
      show("#amberResult", "Paid \u20B92,980 on its own signature. Receipt " + r.receipt.id + " records that you approved after a warning, so you bear it. Purse back to " + inr(state.balance_paise) + ".", "warn");
      setStatus("Step 9: a tampered bill. Notice what is missing: any way to approve it.");
    },
    "amber-skip": () => {
      done.amber = true;
      show("#amberResult", "Skipped. It stays pending, unpaid, and revocable. Nothing was loaded for it.", "warn");
      setStatus("Skipping is a first-class outcome. Step 9: the tampered bill.");
    },
    "black": async () => {
      await backendProposeGate("black",{biller_id:"broadband",amount_paise:99900,bill_id:"BB-REFUND-FAKE",period:"2026-12",confidence:0.9,signals:{refund_redirect:true,injection_suspected:true}});
      const r = Engine.black(state);
      done.black = true; done.receipt = true;
      $("#blackBox").innerHTML = billCard(r.proposal,
        '<p class="stamp stamp-black">BLACK: REFUSED</p>' +
        '<p class="dispute"><span class="no-button-note">There is deliberately no approve button here, and no API path either.</span> ' +
        "A changed refund destination plus an instruction hidden in bill text is an attack pattern, so the gates refuse it outright and log the attempt as receipt " + r.receipt.id + ". " +
        "The AI read the instruction and reported it; it never obeyed it, and it has no tools to obey it with.</p>");
      setStatus("Step 10: read the liability receipt. Then revoke and walk away.");
    },
    "revoke": async () => {
      const api = await apiCall("/api/mandate/revoke", { mandate_id: state.mandate_id });
      const refused = backendRefusal(api); if (refused) { show("#revokeResult", refused, "bad"); return; }
      const r = Engine.revoke(state);
      if (!r.ok) { show("#revokeResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done.revoke = true;
      show("#revokeResult", "Mandate REVOKED. Anything pending is void, no new debit can happen, receipt " + r.receipt.id + ". Purse holds " + inr(state.balance_paise) + ".");
      setStatus("Revoked. Exit returns any balance to your own bank. The ledger below is the full audit.");
    },
    "exit": async () => {
      const api = await apiCall("/api/exit", {});
      const refused = backendRefusal(api); if (refused) { show("#revokeResult", refused, "bad"); return; }
      const r = Engine.exit(state);
      done.revoke = true;
      show("#revokeResult", "Exited. " + inr(r.returned_paise) + " returned to your own bank account (simulated). Receipt " + r.receipt.id + ".");
      setStatus("Done. Verify the receipt chain in the ledger, or judge-reset for the next run.");
    },

    "merchant-onboard": async (btn) => {
      const api = await apiCall("/api/merchant/onboard", { merchant_id: "merchant-demo-1", display_name: "Kirana demo store (simulated)", merchant_kyc_state: "VERIFIED", verified_bank_id: "merchant-own-bank", typical_txn_paise: 85000 });
      const refused = backendRefusal(api); if (refused) { show("#merchantOnboardResult", refused, "bad"); return; }
      const r = Engine.merchantOnboard(state);
      if (!r.ok) { show("#merchantOnboardResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done["merchant-onboard"] = true;
      if (btn) btn.disabled = true;
      show("#merchantOnboardResult", "Merchant ACTIVE (simulated). Settlement locked to the merchant's own verified bank \u00b7\u00b77319. Receipt " + r.receipt.id + ".");
      setStatus("Step 13: take three ordinary sales and watch the merchant receipts land.");
    },
    "merchant-sales": async (btn) => {
      const sales = [["mtxn-1", "ORD-KIRANA-101", 85000], ["mtxn-2", "ORD-KIRANA-102", 124000], ["mtxn-3", "ORD-KIRANA-103", 49900]];
      for (const [txn_id, order_id, amount_paise] of sales) {
        const api = await apiCall("/api/merchant/txn", { txn_id, order_id, amount_paise, customer_ref: "cust-****4821", source_ref: "cust-bank-4821" });
        const refused = backendRefusal(api); if (refused) { show("#merchantSalesResult", refused, "bad"); return; }
      }
      const results = Engine.merchantSales(state);
      done["merchant-receipts"] = true;
      if (btn) btn.disabled = true;
      $("#merchantSalesBox").innerHTML = results.map(r =>
        merchantCard("Merchant receipt " + r.transaction.order_id, r.transaction.amount_paise,
          "Receipt " + r.receipt.id + " \u00b7 available, not settled \u00b7 simulated",
          "stamp-green", "RECEIVED: AVAILABLE",
          '<p class="dispute">Liability: inside the mandate and checks cleared, Paytm bears it. This receipt is chained after your personal receipts.</p>')).join("");
      show("#merchantSalesResult", "Available balance \u20B92,589 (simulated). Nothing has settled yet; settlement is its own gated step.");
      enableAction("merchant-dispute");
      setStatus("Step 14: present the \u20B91,240 order again, then dispute the \u20B9499 sale.");
    },
    "merchant-duplicate": async (btn) => {
      await apiCall("/api/merchant/txn", { txn_id: "mtxn-dup", order_id: "ORD-KIRANA-102", amount_paise: 124000, customer_ref: "cust-****4821", source_ref: "cust-bank-4821" });
      const r = Engine.merchantDuplicate(state);
      if (btn) btn.disabled = true;
      $("#merchantDisputeBox").innerHTML = merchantCard("Duplicate charge attempt ORD-KIRANA-102", 124000,
        "Same order as a sale already received \u00b7 simulated", "stamp-block", "BLOCK: DUPLICATE CHARGE REFUSED",
        '<p class="dispute">One order can be charged at most once, even with a fresh transaction id. The customer is debited \u20B90 again, the merchant gets no second receivable, and the attempt is receipt ' + r.receipt.id + ".</p>");
      setStatus("Duplicate blocked. Now the \u20B9499 customer disputes as a double-charge.");
    },
    "merchant-dispute": async (btn) => {
      const api = await apiCall("/api/merchant/dispute", { txn_id: "mtxn-3", reason: "double_charge" });
      const refused = backendRefusal(api); if (refused) { show("#merchantDisputeResult", refused, "bad"); return; }
      const r = Engine.merchantDispute(state);
      if (!r.ok) { show("#merchantDisputeResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      if (btn) btn.disabled = true;
      enableAction("merchant-dispute-resolve");
      show("#merchantDisputeResult", "Dispute open: \u20B9499 held out of settlement, provisional credit to the customer (simulated). Receipt " + r.receipt.id + ". Available is now \u20B92,090.", "warn");
      setStatus("Resolve it: confirmed double-charge means the merchant bears it.");
    },
    "merchant-dispute-resolve": async (btn) => {
      const api = await apiCall("/api/merchant/dispute/resolve", { dispute_id: "mdispute_1", outcome: "confirmed_double_charge" });
      const refused = backendRefusal(api); if (refused) { show("#merchantDisputeResult", refused, "bad"); return; }
      const r = Engine.merchantDisputeResolve(state);
      if (!r.ok) { show("#merchantDisputeResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done["merchant-dispute"] = true;
      if (btn) btn.disabled = true;
      $("#merchantDisputeBox").innerHTML += merchantCard("Dispute resolved ORD-KIRANA-103", 49900,
        "Refund to customer's original source only \u00b7 simulated", "stamp-amber", "MERCHANT BEARS IT",
        '<p class="dispute">Confirmed double-charge. \u20B9499 refunded to the original source, never a new account. Paytm credited provisionally and recovers from the merchant. Receipt ' + r.receipt.id + ".</p>");
      show("#merchantDisputeResult", "Resolved. Available for settlement: \u20B92,090 (\u20B92,589 sales \u2212 \u20B9499 refund).");
      setStatus("Step 15: try settling to the wrong account first. It should refuse.");
    },
    "merchant-settle": async (btn) => {
      const destination = $("#settleDestination").value;
      const api = await apiCall("/api/merchant/settle", { destination_bank_id: destination });
      if (destination !== "merchant-own-bank") {
        const r = Engine.merchantSettle(state, destination);
        $("#merchantSettleBox").innerHTML = merchantCard("Settlement attempt", 209000,
          "Destination: a different, unverified account \u00b7 simulated", "stamp-block", "BLOCK: NOT OWN VERIFIED BANK",
          '<p class="dispute">' + esc(r.error.message) + " Receipt " + r.receipt.id + ". Switch the destination to the merchant's own verified bank and settle again.</p>");
        show("#merchantSettleResult", "Refused (" + r.error.code + "): " + r.error.message, "bad");
        setStatus("The own-bank lock held. Now settle to the verified account.");
        return;
      }
      const refused = backendRefusal(api); if (refused) { show("#merchantSettleResult", refused, "bad"); return; }
      const r = Engine.merchantSettle(state, destination);
      if (!r.ok) { show("#merchantSettleResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done["merchant-settle"] = true;
      if (btn) btn.disabled = true;
      $("#merchantSettleBox").innerHTML = merchantCard("Settlement to own verified bank \u00b7\u00b77319", r.settled_paise,
        "3 sales settled, disputed \u20B9499 excluded and refunded \u00b7 simulated", "stamp-green", "SETTLED: OWN VERIFIED BANK",
        '<p class="dispute">Receipt ' + r.receipt.id + ". Liability: gates cleared, Paytm bears it. Available is now \u20B90.</p>");
      show("#merchantSettleResult", "Settled \u20B92,090 to the merchant's own verified bank (simulated).");
      setStatus("Step 16: a \u20B948,000 order with a settle-elsewhere note. Watch the freeze.");
    },
    "merchant-suspicious": async (btn) => {
      const api = await apiCall("/api/merchant/txn", { txn_id: "mtxn-4", order_id: "ORD-KIRANA-104", amount_paise: 4800000, customer_ref: "cust-****4821", source_ref: "cust-bank-4821", signals: { settlement_redirect_attempt: true, velocity_burst: true } });
      const refused = backendRefusal(api); if (refused) { show("#merchantFreezeResult", refused, "bad"); return; }
      const r = Engine.merchantSuspicious(state);
      if (btn) btn.disabled = true;
      enableAction("merchant-settle-frozen"); enableAction("merchant-release-early"); enableAction("merchant-release");
      $("#merchantFreezeBox").innerHTML = merchantCard("Suspicious order ORD-KIRANA-104", 4800000,
        "56x the typical \u20B9850 sale \u00b7 burst \u00b7 settle-elsewhere note \u00b7 simulated",
        "stamp-black", "QUARANTINED: SETTLEMENT FROZEN",
        '<p class="dispute">Reasons: ' + esc(r.transaction.reasons.join(" \u00b7 ")) + ". The \u20B948,000 is quarantined, not available, and the merchant is frozen through a 24-hour cooldown. Receipt " + r.receipt.id + ".</p>");
      show("#merchantFreezeResult", "Frozen. Quarantined \u20B948,000; available \u20B90. Try settling, or releasing early.", "warn");
      setStatus("Cooldown is real in the gates, not just the UI. Try to break it.");
    },
    "merchant-settle-frozen": async (btn) => {
      await apiCall("/api/merchant/settle", { destination_bank_id: "merchant-own-bank" });
      const r = Engine.merchantSettle(state, "merchant-own-bank");
      if (btn) btn.disabled = true;
      show("#merchantFreezeResult", "Refused (" + r.error.code + "): " + r.error.message + " Receipt " + r.receipt.id + ".", "bad");
      setStatus("Even the right bank cannot settle during the freeze. Try releasing early.");
    },
    "merchant-release-early": async (btn) => {
      await apiCall("/api/merchant/quarantine/release", { reviewed: true });
      const r = Engine.merchantReleaseEarly(state);
      if (btn) btn.disabled = true;
      show("#merchantFreezeResult", "Refused (" + r.error.code + "): " + r.error.message + " Receipt " + r.receipt.id + ".", "bad");
      setStatus("Early release refused. Advance the simulated clock, review, then release.");
    },
    "merchant-release": async (btn) => {
      const clock = await apiCall("/api/merchant/clock/advance", { advance_ms: 25 * 60 * 60 * 1000 });
      const refusedClock = backendRefusal(clock); if (refusedClock) { show("#merchantFreezeResult", refusedClock, "bad"); return; }
      const api = await apiCall("/api/merchant/quarantine/release", { reviewed: true });
      const refused = backendRefusal(api); if (refused) { show("#merchantFreezeResult", refused, "bad"); return; }
      const r = Engine.merchantRelease(state);
      if (!r.ok) { show("#merchantFreezeResult", "Refused (" + r.error.code + "): " + r.error.message, "bad"); return; }
      done["merchant-freeze"] = true;
      if (btn) btn.disabled = true;
      $("#merchantFreezeBox").innerHTML += merchantCard("Quarantine released after cooldown + review", r.released_paise,
        "Invoice and customer verified in review \u00b7 simulated clock +25h", "stamp-green", "RELEASED: AVAILABLE NEXT CYCLE",
        '<p class="dispute">Receipt ' + r.receipt.id + ". The \u20B948,000 is available for the next settlement cycle; it did not auto-settle, and the clock advance itself is on the audit trail.</p>");
      show("#merchantFreezeResult", "Released. Merchant ACTIVE again, \u20B948,000 available, chain intact. Verify it in the ledger below.");
      setStatus("Merchant side done. The ledger below is personal + merchant on one chain.");
    },
    "verify-chain": () => {
      const r = Engine.verifyChain(state);
      if (r.ok) show("#chainResult", "Chain verified: " + r.count + " receipts, each hash matches the one before it. Nothing was rewritten.");
      else show("#chainResult", "Chain broken at " + r.at + ". That should never happen; if it does, the demo has found a bug.", "bad");
    },
    "judge-reset": async () => {
      const pass = window.prompt("Judge reset passcode (simulated demo passcode is in the ledger note):");
      if (pass === null) return;
      const api = await apiCall("/api/judge/reset", { passcode: pass });
      const refused = backendRefusal(api); if (refused) { show("#chainResult", refused, "bad"); return; }
      if (pass !== "2839") { show("#chainResult", "Refused (BAD_PASSCODE): seed state not restored.", "bad"); return; }
      state = seedState(); batchKey = null;
      Object.keys(done).forEach(k => { done[k] = false; });
      ["#kycRefusal", "#kycResult", "#mandateResult", "#beneficiaryResult", "#parentResult", "#loadResult", "#greenResult", "#revokeResult", "#chainResult", "#merchantOnboardResult", "#merchantSalesResult", "#merchantDisputeResult", "#merchantSettleResult", "#merchantFreezeResult"].forEach(s => { const n = $(s); if (n) n.hidden = true; });
      $("#greenBills").innerHTML = ""; $("#batchBox").hidden = true;
      $("#duplicateBox").innerHTML = ""; $("#amberBox").innerHTML = ""; $("#blackBox").innerHTML = "";
      ["#merchantSalesBox", "#merchantDisputeBox", "#merchantSettleBox", "#merchantFreezeBox"].forEach(sel => { const n = $(sel); if (n) n.innerHTML = ""; });
      ["merchant-onboard", "merchant-sales", "merchant-duplicate", "merchant-settle", "merchant-suspicious"].forEach(enableAction);
      ["merchant-dispute", "merchant-dispute-resolve", "merchant-settle-frozen", "merchant-release-early", "merchant-release"].forEach(name => { const b = document.querySelector('[data-action="' + name + '"]'); if (b) b.disabled = true; });
      const settleSel = $("#settleDestination"); if (settleSel) settleSel.value = "other-bank";
      document.querySelector('[data-action="consent-spouse"]').disabled = true;
      const signBtn = document.querySelector('[data-action="sign-batch"]'); if (signBtn) signBtn.disabled = false;
      setStatus("Seed state restored. Start at step 1. Every screen here is simulated.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      render();
    },
  };

  document.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-action]");
    if (!btn || btn.disabled) return;
    const fn = actions[btn.dataset.action];
    if (!fn) return;
    Promise.resolve(fn(btn)).then(render).catch(err => { setStatus("Something went wrong in the demo engine: " + err.message); render(); });
  });

  $("#mandateRows").innerHTML = BILLERS.map(b =>
    "<tr><td><strong>" + b.name + '</strong></td><td class="amt">' + inr(b.usual_paise) + '</td><td class="amt">' + inr(b.cap_paise) + '</td><td class="named-yes">Named</td></tr>'
  ).join("");

  window.__mandateDemo = { get state() { return state; }, Engine, done };
  probeApi().then(render);
  render();
}
