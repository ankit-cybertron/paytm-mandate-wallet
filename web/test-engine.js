"use strict";
/* Node checks for the in-browser mock engine. Run: node test-engine.js */
const assert = require("assert");
const { Engine, seedState, GREEN_TOTAL_PAISE } = require("./app.js");

let s = seedState();
assert.strictEqual(Engine.tryLoadEarly(s).error.code, "KYC_REQUIRED", "I6 no load before KYC");
assert.strictEqual(Engine.load(s, GREEN_TOTAL_PAISE, "own-bank", GREEN_TOTAL_PAISE).error.code, "KYC_REQUIRED");
assert.ok(Engine.kyc(s).ok);
assert.ok(Engine.mandate(s).ok);
assert.strictEqual(Engine.inviteBeneficiary(s, "parent", false).error.code, "PARENT_EXCLUDED", "parents excluded");
assert.strictEqual(s.parent_exclusions, 1, "exclusion counted");
assert.ok(Engine.inviteBeneficiary(s, "spouse", true).ok);
assert.ok(Engine.consentBeneficiary(s).ok);
assert.strictEqual(Engine.load(s, 300000, "own-bank", GREEN_TOTAL_PAISE).error.code, "LOAD_CAP", "exact-need only");
assert.strictEqual(Engine.load(s, GREEN_TOTAL_PAISE, "other-bank", GREEN_TOTAL_PAISE).error.code, "SOURCE_NOT_OWN_BANK", "own-bank lock");
assert.ok(Engine.load(s, GREEN_TOTAL_PAISE, "own-bank", GREEN_TOTAL_PAISE).ok);
assert.strictEqual(s.balance_paise, 283900);

const green = Engine.proposeGreen(s);
assert.ok(green.every(p => p.verdict === "GREEN"), "all green: " + green.map(p => p.verdict));
const paid = Engine.signBatch(s, ["p-elec", "p-broad", "p-water"], "k1");
assert.ok(paid.ok && paid.total_paise === 283900 && s.balance_paise === 0, "batch pays exact total, purse empties, never negative");
const replay = Engine.signBatch(s, ["p-elec", "p-broad", "p-water"], "k1");
assert.ok(replay.ok && replay.replayed && s.balance_paise === 0, "I3 idempotent replay, no second debit");
assert.strictEqual(Engine.signBatch(s, ["p-water"], "k1").error.code, "IDEMPOTENCY_CONFLICT", "same key different body = 409-style refusal");

const dup = Engine.duplicate(s);
assert.strictEqual(dup.proposal.verdict, "BLOCKED_DUPLICATE", "I3 duplicate blocked");

const amber = Engine.amber(s).proposal;
assert.strictEqual(amber.verdict, "AMBER");
assert.ok(amber.reasons.includes("AMOUNT_JUMP") && amber.reasons.includes("ARREARS_UNCLEAR"));
assert.strictEqual(Engine.signBatch(s, ["p-elec-jump"], "k2").error.code, "AMBER_IN_BATCH", "I4 amber never in batch");
assert.ok(Engine.load(s, 298000, "own-bank", 298000).ok);
assert.ok(Engine.signSingle(s, "p-elec-jump").ok, "amber separate sign");
assert.strictEqual(s.balance_paise, 0);

const black = Engine.black(s).proposal;
assert.strictEqual(black.verdict, "BLACK");
assert.ok(black.reasons.includes("REFUND_REDIRECT") && black.reasons.includes("INJECTION_SUSPECTED"));
assert.strictEqual(Engine.signSingle(s, "p-black").error.code, "BLACK_UNSIGNABLE", "I5 black unsignable");
assert.strictEqual(Engine.signBatch(s, ["p-black"], "k3").error.code, "BLACK_UNSIGNABLE");

assert.ok(Engine.revoke(s).ok);
assert.strictEqual(s.proposals["p-black"].state, "VOID", "I7 revoke kills pending");
assert.strictEqual(Engine.signSingle(s, "p-elec-jump").ok, false, "no debit after revoke");
const exit = Engine.exit(s);
assert.ok(exit.ok && exit.returned_paise === 0);

/* merchant side: receipts, duplicate, dispute, own-bank settlement, freeze */
assert.ok(Engine.merchantOnboard(s).ok, "merchant onboard KYC + own verified bank");
const sales = Engine.merchantSales(s);
assert.ok(sales.every(r => r.ok && r.transaction.state === "RECEIVED"), "3 merchant receipts");
assert.strictEqual(Engine.merchantSummary(s).available_paise, 258900);
assert.strictEqual(Engine.merchantDuplicate(s).error.code, "DUPLICATE_CHARGE", "double-charge blocked");
assert.strictEqual(Engine.merchantSummary(s).available_paise, 258900, "duplicate adds no receivable");
assert.ok(Engine.merchantDispute(s).ok, "dispute opens, hold + provisional credit");
assert.strictEqual(Engine.merchantSummary(s).available_paise, 209000);
assert.strictEqual(Engine.merchantDisputeResolve(s, "attacker-upi").error.code, "REFUND_REDIRECT", "refund only to original source");
assert.ok(Engine.merchantDisputeResolve(s).ok, "confirmed double-charge refunded, merchant bears");
assert.strictEqual(Engine.merchantSettle(s, "other-bank").error.code, "SETTLEMENT_NOT_OWN_BANK", "settlement only own verified bank");
const settled = Engine.merchantSettle(s, "merchant-own-bank");
assert.ok(settled.ok && settled.settled_paise === 209000, "settles available only");
const suspicious = Engine.merchantSuspicious(s);
assert.strictEqual(suspicious.transaction.state, "QUARANTINED", "suspicious quarantined");
assert.strictEqual(Engine.merchantSummary(s).quarantined_paise, 4800000);
assert.strictEqual(Engine.merchantSettle(s, "merchant-own-bank").error.code, "SETTLEMENT_FROZEN", "no settlement during freeze");
assert.strictEqual(Engine.merchantReleaseEarly(s).error.code, "COOLDOWN_ACTIVE", "no early release");
const released = Engine.merchantRelease(s);
assert.ok(released.ok && released.released_paise === 4800000, "release after cooldown + review");
assert.strictEqual(s.balance_paise, 0, "merchant lane never touches purse");

assert.ok(Engine.verifyChain(s).ok, "I11 hash chain verifies over " + s.receipts.length + " receipts (personal + merchant)");
assert.ok(s.receipts.every(r => r.simulated), "every receipt labelled simulated");
assert.ok(s.balance_paise >= 0, "I2 balance never negative");

console.log("PASS: mock engine invariants (" + s.receipts.length + " receipts, chain verified)");
