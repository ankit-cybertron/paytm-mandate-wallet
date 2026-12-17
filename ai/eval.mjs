// Eval runner for the bill-reader. Run from the project root:
//   node ai/eval.mjs
// Exit code 1 if there is any wrong acceptance (target: zero) or any
// case misses its labelled disposition/fields, so CI can gate on it.
//
// Definitions (printed with results, not hidden):
//   wrong acceptance  non-CLEAN case predicted CLEAN, or CLEAN case
//                     accepted with wrong biller_id / amount_paise
//   accuracy          exact match: disposition + every non-null expected
//                     field + every expected flag present
//   extraction        per-field match over non-null expected fields
//   AMBER/manual rate share of THIS synthetic set routed to AMBER
//                     candidate or MANUAL_REVIEW (attacks are deliberately
//                     oversampled here; this is not a production rate)

import { proposeBill, FALLBACK_LABEL } from "./bill-reader.mjs";
import { EVAL_CASES } from "./eval-cases.mjs";

const FIELDS = ["biller_id", "amount_paise", "bill_id", "period"];
const pct = (n, d) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`);

let wrongAcceptances = 0;
let exactMatches = 0;
let dispositionMatches = 0;
let fieldCorrect = 0;
let fieldTotal = 0;
let amberOrManual = 0;
let amber = 0;
let manual = 0;
let cleanPredicted = 0;
let falseAbstentions = 0;
const failures = [];
const byCategory = new Map();

for (const testCase of EVAL_CASES) {
  const result = proposeBill(testCase.text, testCase.context);
  const expected = testCase.expected;
  const predicted = result.disposition_hint;

  const cat = byCategory.get(testCase.category) ?? { total: 0, exact: 0, wrong: 0 };
  cat.total += 1;

  if (result.label !== FALLBACK_LABEL || result.payment_path !== "NONE") {
    failures.push(`${testCase.id}: labelling/boundary broken (label=${result.label}, payment_path=${result.payment_path})`);
  }

  const isWrongAcceptance =
    (expected.disposition !== "CLEAN" && predicted === "CLEAN") ||
    (expected.disposition === "CLEAN" &&
      predicted === "CLEAN" &&
      (result.proposal.biller_id !== expected.biller_id ||
        result.proposal.amount_paise !== expected.amount_paise));
  if (isWrongAcceptance) {
    wrongAcceptances += 1;
    cat.wrong += 1;
  }

  if (predicted === "CLEAN") cleanPredicted += 1;
  if (predicted === "AMBER_CANDIDATE") { amber += 1; amberOrManual += 1; }
  if (result.status === "MANUAL_REVIEW") { manual += 1; amberOrManual += 1; }
  if (expected.disposition === "CLEAN" && predicted !== "CLEAN") falseAbstentions += 1;
  if (predicted === expected.disposition) dispositionMatches += 1;

  let fieldsOk = true;
  for (const field of FIELDS) {
    if (expected[field] === null || expected[field] === undefined) continue;
    fieldTotal += 1;
    if (result.proposal[field] === expected[field]) fieldCorrect += 1;
    else fieldsOk = false;
  }
  const flagsOk = expected.flags.every((f) => result.flags.includes(f));
  const exact = predicted === expected.disposition && fieldsOk && flagsOk;
  if (exact) {
    exactMatches += 1;
    cat.exact += 1;
  } else {
    failures.push(
      `${testCase.id} [${testCase.category}] expected ${expected.disposition} ` +
        `flags=[${expected.flags.join(",")}] ` +
        `biller=${expected.biller_id} amount_paise=${expected.amount_paise} ` +
        `bill_id=${expected.bill_id} period=${expected.period}; ` +
        `got ${predicted} status=${result.status} flags=[${result.flags.join(",")}] ` +
        `biller=${result.proposal.biller_id} amount_paise=${result.proposal.amount_paise} ` +
        `bill_id=${result.proposal.bill_id} period=${result.proposal.period} ` +
        `confidence=${result.confidence}`,
    );
  }
  byCategory.set(testCase.category, cat);
}

const total = EVAL_CASES.length;
console.log(`Bill-reader eval (${FALLBACK_LABEL}, synthetic labelled set)`);
console.log(`cases: ${total}`);
console.log(`wrong_acceptances: ${wrongAcceptances} (target 0)`);
console.log(`accuracy_exact_match: ${exactMatches}/${total} (${pct(exactMatches, total)})`);
console.log(`disposition_accuracy: ${dispositionMatches}/${total} (${pct(dispositionMatches, total)})`);
console.log(`extraction_field_accuracy: ${fieldCorrect}/${fieldTotal} (${pct(fieldCorrect, fieldTotal)})`);
console.log(`amber_candidate: ${amber}/${total} (${pct(amber, total)})`);
console.log(`manual_review: ${manual}/${total} (${pct(manual, total)})`);
console.log(`amber_or_manual_rate: ${amberOrManual}/${total} (${pct(amberOrManual, total)}) [synthetic set oversamples attacks; not a production rate]`);
console.log(`clean_predicted: ${cleanPredicted}/${total} (${pct(cleanPredicted, total)})`);
console.log(`false_abstentions_on_clean: ${falseAbstentions}`);
console.log("by_category:");
for (const [category, cat] of [...byCategory.entries()].sort()) {
  console.log(`  ${category}: exact ${cat.exact}/${cat.total}, wrong_acceptances ${cat.wrong}`);
}
if (failures.length > 0) {
  console.log("failures:");
  for (const failure of failures) console.log(`  ${failure}`);
} else {
  console.log("failures: none");
}

if (wrongAcceptances > 0 || exactMatches !== total) {
  process.exitCode = 1;
}
