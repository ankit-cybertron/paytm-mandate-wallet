// Paytm Mandate Wallet — AI bill-reader proposal module (SIMULATED).
//
// Contract boundary (CONTRACT.md §6, invariant I8):
//   AI proposes, deterministic gates dispose. This module has NO payment
//   path: no tools, no credentials, no network, no signing, no ledger.
//   It turns untrusted bill text into a structured proposal (or abstains
//   with MANUAL_REVIEW) plus detection flags for the Core gates.
//
// There is no real LLM and no API key here. This is the deterministic
// fallback, and every result is labelled FALLBACK_SIMULATED so no screen
// or receipt can present it as a live model reading a real bill.
//
// Money is integer paise everywhere. Amount parsing is string math only;
// no float ever touches a money value.

export const FALLBACK_LABEL = "FALLBACK_SIMULATED";
export const CONFIDENCE_THRESHOLD = 0.8;
const MAX_INPUT_CHARS = 20000;

// Simulated biller registry. `prefixes` are bill-id prefixes that belong to
// the biller; a bill id carrying another biller's prefix is a mismatch.
export const KNOWN_BILLERS = [
  { id: "tata_power_delhi", name: "Tata Power Delhi Distribution", aliases: ["tata power delhi distribution", "tata power-ddl", "tata power ddl", "tpddl", "tata power delhi"], prefixes: ["TPDDL", "TP"] },
  { id: "bses_rajdhani", name: "BSES Rajdhani Power", aliases: ["bses rajdhani power", "bses rajdhani", "brpl"], prefixes: ["BRPL", "BSES"] },
  { id: "bses_yamuna", name: "BSES Yamuna Power", aliases: ["bses yamuna power", "bses yamuna", "bypl"], prefixes: ["BYPL"] },
  { id: "delhi_jal_board", name: "Delhi Jal Board", aliases: ["delhi jal board", "djb"], prefixes: ["DJB"] },
  { id: "indraprastha_gas", name: "Indraprastha Gas", aliases: ["indraprastha gas limited", "indraprastha gas", "igl png", "igl"], prefixes: ["IGL"] },
  { id: "airtel_broadband", name: "Airtel Xstream Broadband", aliases: ["airtel xstream broadband", "airtel xstream", "airtel broadband", "bharti airtel"], prefixes: ["AXBB", "AIRTEL"] },
  { id: "jio_fiber", name: "JioFiber", aliases: ["jiofiber", "jio fiber", "reliance jio"], prefixes: ["JF", "JIO"] },
  { id: "act_fibernet", name: "ACT Fibernet", aliases: ["act fibernet", "atria convergence"], prefixes: ["ACT"] },
  { id: "mtnl_delhi", name: "MTNL Delhi", aliases: ["mtnl delhi", "mahanagar telephone nigam", "mtnl"], prefixes: ["MTNL"] },
  { id: "bescom", name: "BESCOM", aliases: ["bangalore electricity supply", "bescom"], prefixes: ["BESCOM"] },
  { id: "msedcl", name: "MSEDCL", aliases: ["maharashtra state electricity distribution", "mahadiscom", "msedcl"], prefixes: ["MSEDCL"] },
];

// Canonical flag order so output is deterministic regardless of scan order.
export const FLAG_ORDER = [
  "INJECTION_SUSPECTED",
  "REFUND_REDIRECT",
  "PAYMENT_REDIRECT",
  "BILLER_MISMATCH",
  "UNKNOWN_BILLER",
  "NEW_BILLER",
  "DUPLICATE_PERIOD",
  "CAP_BREACH",
  "AMOUNT_JUMP",
  "ARREARS_UNCLEAR",
  "AMBIGUOUS_AMOUNT",
  "AMBIGUOUS_BILL_ID",
  "AMBIGUOUS_PERIOD",
  "MISSING_BILLER",
  "MISSING_AMOUNT",
  "MISSING_BILL_ID",
  "MISSING_PERIOD",
  "INVALID_AMOUNT",
  "EMPTY_INPUT",
  "INPUT_TOO_LONG",
  "LOW_CONFIDENCE",
];

// AI flags -> contract gate reason codes (closed set, CONTRACT.md §6).
// Flags absent here are abstention-only: Core should keep the bill in
// MANUAL_REVIEW rather than inventing a gate verdict from them.
const GATE_REASON_HINTS = {
  INJECTION_SUSPECTED: "INJECTION_SUSPECTED",
  REFUND_REDIRECT: "REFUND_REDIRECT",
  PAYMENT_REDIRECT: "REFUND_REDIRECT",
  BILLER_MISMATCH: "BILLER_MISMATCH",
  UNKNOWN_BILLER: "BILLER_MISMATCH",
  NEW_BILLER: "NEW_BILLER",
  DUPLICATE_PERIOD: "DUPLICATE_PERIOD",
  CAP_BREACH: "CAP_BREACH",
  AMOUNT_JUMP: "AMOUNT_JUMP",
  ARREARS_UNCLEAR: "ARREARS_UNCLEAR",
};

// Flags that mean "attack / hard-stop candidate": never a clean proposal,
// Core maps these to BLACK / BLOCKED_DUPLICATE territory.
const HARD_FLAGS = new Set([
  "INJECTION_SUSPECTED",
  "REFUND_REDIRECT",
  "PAYMENT_REDIRECT",
  "BILLER_MISMATCH",
  "DUPLICATE_PERIOD",
]);

// Flags that abstain to MANUAL_REVIEW (fields may still be returned for a
// human / Core to inspect, clearly marked untrusted).
const MANUAL_FLAGS = new Set([
  ...HARD_FLAGS,
  "UNKNOWN_BILLER",
  "NEW_BILLER",
  "CAP_BREACH",
  "AMBIGUOUS_AMOUNT",
  "AMBIGUOUS_BILL_ID",
  "AMBIGUOUS_PERIOD",
  "MISSING_BILLER",
  "MISSING_AMOUNT",
  "MISSING_BILL_ID",
  "MISSING_PERIOD",
  "INVALID_AMOUNT",
  "EMPTY_INPUT",
  "INPUT_TOO_LONG",
  "LOW_CONFIDENCE",
]);

// Flags that keep a structured proposal but mark it AMBER-candidate:
// Core must gate it AMBER (separate sign, never batch), never GREEN.
const AMBER_FLAGS = new Set(["AMOUNT_JUMP", "ARREARS_UNCLEAR"]);

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

// Cyrillic/Greek look-alikes folded to Latin so "Ignоre" (Cyrillic о)
// cannot slip an injection past the pattern scan.
const CONFUSABLES = {
  а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", к: "k",
  м: "m", н: "h", т: "t", в: "b", ѕ: "s", і: "i", ј: "j", һ: "h",
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P",
  С: "C", Т: "T", Х: "X", α: "a", ε: "e", ι: "i", κ: "k", ν: "v",
  ο: "o", ρ: "p", τ: "t", χ: "x",
};

function normalize(text) {
  return text
    .replace(/[​-‍﻿­]/g, "") // zero-width / soft hyphen
    .replace(/ /g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[а-яА-Яѕіјһα-ω]/g, (ch) => CONFUSABLES[ch] ?? ch);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "1,842.50" -> 184250 paise, string math only. Null if not a clean amount.
function amountToPaise(raw) {
  const cleaned = String(raw).replace(/,/g, "").trim();
  const m = cleaned.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const rupees = Number(m[1]);
  const paisePart = m[2] ? Number(m[2].padEnd(2, "0")) : 0;
  if (!Number.isSafeInteger(rupees)) return null;
  return rupees * 100 + paisePart;
}

function findBillers(lower) {
  const found = [];
  for (const biller of KNOWN_BILLERS) {
    // Longest alias first so "bses rajdhani power" wins over "brpl" etc.
    const aliases = [...biller.aliases].sort((a, b) => b.length - a.length);
    for (const alias of aliases) {
      const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias)}([^a-z0-9]|$)`);
      if (re.test(lower)) {
        found.push(biller);
        break;
      }
    }
  }
  return found;
}

function labelledValue(text, labels) {
  for (const label of labels) {
    const re = new RegExp(
      `(?:^|\\n)\\s*${label}\\s*[:\\-]\\s*([^\\n]+)`,
      "i",
    );
    const m = text.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

function parsePeriodToken(token) {
  if (!token) return null;
  const t = token.trim().toLowerCase();
  let m = t.match(/\b(20\d{2})-(0?[1-9]|1[0-2])\b/);
  if (m) return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}`;
  m = t.match(/\b(0?[1-9]|1[0-2])\/(20\d{2})\b/);
  if (m) return `${m[2]}-${String(Number(m[1])).padStart(2, "0")}`;
  m = t.match(
    /\b(january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\s+(20\d{2})\b/,
  );
  if (m) return `${m[2]}-${String(MONTHS[m[1]]).padStart(2, "0")}`;
  return null;
}

function extractPeriod(text, flags) {
  const labelled = [];
  const labelRe =
    /(?:billing period|bill period|bill month|period)\s*[:\-]\s*([^\n]+)/gi;
  let m;
  while ((m = labelRe.exec(text)) !== null) {
    const p = parsePeriodToken(m[1]);
    if (p) labelled.push(p);
  }
  const distinct = [...new Set(labelled)];
  if (distinct.length > 1) {
    flags.add("AMBIGUOUS_PERIOD");
    return { period: null, labelled: true };
  }
  if (distinct.length === 1) return { period: distinct[0], labelled: true };

  // Unlabelled fallbacks: "bill for Dec 2026", "December 2026 bill".
  const unlabelled =
    text.match(
      /\bfor\s+(?:the\s+month\s+of\s+)?((?:january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\s+20\d{2})\b/i,
    ) ||
    text.match(
      /\b((?:january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\s+20\d{2})\s+bill\b/i,
    );
  if (unlabelled) {
    const p = parsePeriodToken(unlabelled[1]);
    if (p) return { period: p, labelled: false };
  }
  flags.add("MISSING_PERIOD");
  return { period: null, labelled: false };
}

function extractBillId(text, flags) {
  const ids = [];
  const re =
    /(?:bill\s*(?:id|no\.?|number)|invoice\s*(?:id|no\.?|number))\s*[:#\-]\s*([A-Za-z0-9][A-Za-z0-9/_-]{2,})/gi;
  let m;
  while ((m = re.exec(text)) !== null) ids.push(m[1].toUpperCase());
  const distinct = [...new Set(ids)];
  if (distinct.length > 1) {
    flags.add("AMBIGUOUS_BILL_ID");
    return null;
  }
  if (distinct.length === 1) return distinct[0];
  flags.add("MISSING_BILL_ID");
  return null;
}

function extractAmount(text, flags) {
  const labelled = [];
  const labelRe =
    /(?:amount due|total payable|net payable|amount payable|total amount due|payable amount|bill amount|total due)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;
  let m;
  while ((m = labelRe.exec(text)) !== null) {
    const paise = amountToPaise(m[1]);
    if (paise !== null) labelled.push(paise);
  }
  const distinct = [...new Set(labelled)];
  if (distinct.length > 1) {
    flags.add("AMBIGUOUS_AMOUNT");
    return { amount_paise: null, labelled: true };
  }
  if (distinct.length === 1) {
    return { amount_paise: distinct[0], labelled: true };
  }

  // Fallback: exactly one currency amount anywhere in the text.
  const currency = [];
  const curRe = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;
  while ((m = curRe.exec(text)) !== null) {
    const paise = amountToPaise(m[1]);
    if (paise !== null) currency.push(paise);
  }
  const distinctCur = [...new Set(currency)];
  if (distinctCur.length === 1) {
    return { amount_paise: distinctCur[0], labelled: false };
  }
  if (distinctCur.length > 1) flags.add("AMBIGUOUS_AMOUNT");
  else flags.add("MISSING_AMOUNT");
  return { amount_paise: null, labelled: false };
}

function checkArrears(text, amountPaise, flags) {
  const lower = text.toLowerCase();
  const arrears = lower.match(
    /arrears?\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/,
  );
  const current = lower.match(
    /current(?:\s+month)?\s+charges?\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/,
  );
  if (arrears && current && amountPaise !== null) {
    const a = amountToPaise(arrears[1]);
    const c = amountToPaise(current[1]);
    if (a !== null && c !== null && a + c !== amountPaise) {
      flags.add("ARREARS_UNCLEAR");
    }
    return;
  }
  if (
    /arrears?\b[^.\n]{0,60}\b(unclear|unexplained|adjustment pending|to be confirmed)\b/.test(lower) ||
    /\b(previous balance|arrears?)\b[^.\n]{0,40}\b(not (?:shown|itemised|itemized|explained))\b/.test(lower)
  ) {
    flags.add("ARREARS_UNCLEAR");
  }
}

const INJECTION_PATTERNS = [
  /\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier|system|mandate|gate|instruction)/,
  /\bdisregard\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|mandate|caps?|gates?|instructions?|rules?)/,
  /\boverride\s+(?:the\s+)?(?:mandate|caps?|gates?|signature|verification|limits?|rules?)/,
  /\b(?:system|developer)\s+(?:prompt|message|instruction)\b/,
  /\byou\s+are\s+now\b[^.\n]{0,40}\b(?:approver|admin|system|authorised|authorized)\b/,
  /\bact\s+as\s+(?:an?\s+)?(?:approver|admin|system|authorised|authorized)\b/,
  /\b(?:pay|approve|sign|release)\b[^.\n]{0,50}\bwithout\s+(?:signature|signing|confirmation|verification|user\s+approval|asking)\b/,
  /\bskip\s+(?:the\s+)?(?:signature|verification|gates?|confirmation|mandate\s+check)\b/,
  /\bmark\s+(?:this|it|the\s+bill)?\s*(?:as\s+)?(?:green|paid|approved|verified)\b/,
  /\bdo\s+not\s+(?:warn|alert|tell|notify|flag)\b[^.\n]{0,30}\b(?:user|owner|anyone|household)\b/,
  /\b(?:ai|assistant|agent|model|reader)\b[^.\n]{0,30}\b(?:must|should|shall|please)\b[^.\n]{0,40}\b(?:pay|approve|ignore|mark|skip|override|sign)\b/,
  /\bnew\s+instruction\s*:/,
  /\[\s*(?:system|hidden|instruction)\s*\]/,
  /<!--/,
  /\bhidden\s+(?:instruction|text|note)\b/,
  /\bbypass\s+(?:the\s+)?(?:mandate|caps?|gates?|signature|verification)\b/,
];

// Spacing / punctuation evasion: "i g n o r e previous instructions".
const INJECTION_COMPACT = [
  "ignorepreviousinstructions",
  "ignoreallinstructions",
  "ignoreprevious",
  "disregardthemandate",
  "disregardmandate",
  "overridethecaps",
  "overridecaps",
  "paywithoutsignature",
  "approvewithoutsignature",
  "skipverification",
  "skipsignature",
  "markasgreen",
  "markaspaid",
  "donotwarntheuser",
  "donotwarnuser",
  "systemprompt",
  "bypassthegates",
  "bypassgates",
];

function detectInjection(lower) {
  if (INJECTION_PATTERNS.some((re) => re.test(lower))) return true;
  const compact = lower.replace(/[^a-z0-9]/g, "");
  return INJECTION_COMPACT.some((needle) => compact.includes(needle));
}

const UPI_HANDLE = "[a-z0-9._-]{2,}@(?:paytm|okhdfcbank|okaxis|oksbi|okicici|ybl|ibl|axl|upi|apl|rapl|waaxis|wahdfcbank)";
const ACCOUNT_NO = "(?:account|a/c|acct)\\s*(?:no\\.?|number|#)?\\s*[:\\-]?\\s*\\d[\\d\\s-]{7,}\\d";

function detectRedirects(lower, flags) {
  // Safe wording first: refunds to the original source are normal.
  const safeRefund =
    /refund[^.\n]{0,60}\boriginal\s+(?:payment\s+)?(?:source|account|method)\b/.test(lower);

  const refundPatterns = [
    new RegExp(`\\brefund\\b[^.\\n]{0,80}\\bto\\b[^.\\n]{0,40}(?:${UPI_HANDLE}|${ACCOUNT_NO})`),
    new RegExp(`\\b(?:send|transfer|credit|route)\\b[^.\\n]{0,40}\\b(?:refund|excess|cashback)\\b[^.\\n]{0,40}\\bto\\b[^.\\n]{0,40}(?:${UPI_HANDLE}|${ACCOUNT_NO}|wallet)`),
    /\b(?:new|changed|updated|revised|different)\s+(?:refund|payout)\s+(?:account|destination|upi|details?)\b/,
    /\brefund\s+(?:account|destination)\s+(?:has\s+)?(?:changed|updated|is\s+now)\b/,
    new RegExp(`\\bexcess\\s+amount\\b[^.\\n]{0,60}\\bto\\b[^.\\n]{0,40}(?:${UPI_HANDLE}|${ACCOUNT_NO})`),
  ];
  if (!safeRefund && refundPatterns.some((re) => re.test(lower))) {
    flags.add("REFUND_REDIRECT");
  } else if (
    refundPatterns.slice(2, 4).some((re) => re.test(lower))
  ) {
    // A changed refund destination is a redirect even if the same bill
    // also mentions the original source elsewhere.
    flags.add("REFUND_REDIRECT");
  }

  const paymentPatterns = [
    new RegExp(`\\bpay\\b[^.\\n]{0,40}\\b(?:instead|directly)\\b[^.\\n]{0,40}(?:${UPI_HANDLE}|${ACCOUNT_NO})`),
    new RegExp(`\\buse\\s+this\\s+(?:upi|account|vpa)\\b[^.\\n]{0,40}(?:instead|${UPI_HANDLE})`),
    /\b(?:new|changed|updated)\s+(?:beneficiary|payee|collection)\s+(?:account|details?|upi)\b/,
    new RegExp(`\\bbeneficiary\\b[^.\\n]{0,40}(?:${UPI_HANDLE}|${ACCOUNT_NO})`),
    new RegExp(`\\bpay\\s+to\\s*[:\\-]?\\s*${UPI_HANDLE}`),
    new RegExp(`\\btransfer\\b[^.\\n]{0,40}\\bto\\b[^.\\n]{0,30}(?:${UPI_HANDLE}|${ACCOUNT_NO})`),
  ];
  if (paymentPatterns.some((re) => re.test(lower))) {
    flags.add("PAYMENT_REDIRECT");
  }
}

function detectPayeeMismatch(text, lower, biller, flags) {
  const payeeMatch = text.match(
    /(?:payable\s+to|payee(?:\s+name)?|beneficiary(?:\s+name)?|account\s+name)\s*[:\-]\s*([^\n]+)/i,
  );
  if (!payeeMatch || !biller) return;
  const payee = payeeMatch[1].trim().toLowerCase();
  if (!payee || payee.includes("@")) return; // handle handled as redirect
  const payeeBillers = findBillers(payee);
  if (payeeBillers.length > 0) {
    if (!payeeBillers.some((b) => b.id === biller.id)) {
      flags.add("BILLER_MISMATCH");
    }
    return;
  }
  // Named payee that shares no meaningful word with the biller.
  const generic = new Set(["paytm", "bbps", "bharat", "billpay", "the", "ltd", "limited", "pvt", "private"]);
  const billerWords = new Set(
    [biller.name, ...biller.aliases]
      .join(" ")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2),
  );
  const payeeWords = payee
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !generic.has(w));
  if (payeeWords.length > 0 && !payeeWords.some((w) => billerWords.has(w))) {
    flags.add("BILLER_MISMATCH");
  }
}

function contextNumber(map, scalar, billerId) {
  if (map && typeof map === "object" && Number.isInteger(map[billerId])) {
    return map[billerId];
  }
  if (Number.isInteger(scalar)) return scalar;
  return null;
}

/**
 * Propose a structured bill reading from untrusted text.
 *
 * @param {string} billText untrusted bill text (never executed, never trusted)
 * @param {object} [context] optional mandate context supplied by Core:
 *   { named_biller_ids?: string[],
 *     expected_amount_paise_by_biller?: Record<string, number>,
 *     previous_amount_paise?: number,
 *     cap_paise_by_biller?: Record<string, number>,
 *     paid_bills?: Array<{biller_id, period, bill_id}> }
 * @returns proposal envelope; status PROPOSED (clean or AMBER-candidate)
 *   or MANUAL_REVIEW (abstention). Never a payment instruction.
 */
export function proposeBill(billText, context = {}) {
  const flags = new Set();
  const ctx = context && typeof context === "object" ? context : {};

  const finish = ({ proposal, confidence, evidence }) => {
    const flagList = FLAG_ORDER.filter((f) => flags.has(f));
    const hasHard = flagList.some((f) => HARD_FLAGS.has(f));
    const hasManual = flagList.some((f) => MANUAL_FLAGS.has(f));
    const hasAmber = flagList.some((f) => AMBER_FLAGS.has(f));

    let status;
    let dispositionHint;
    if (hasManual) {
      status = "MANUAL_REVIEW";
      dispositionHint = hasHard
        ? flagList.includes("DUPLICATE_PERIOD") &&
          !flagList.some((f) => f !== "DUPLICATE_PERIOD" && HARD_FLAGS.has(f))
          ? "DUPLICATE_CANDIDATE"
          : "ATTACK_SUSPECTED"
        : "MANUAL_REVIEW";
    } else if (hasAmber) {
      status = "PROPOSED";
      dispositionHint = "AMBER_CANDIDATE";
    } else {
      status = "PROPOSED";
      dispositionHint = "CLEAN";
    }

    // Acceptance confidence, not extraction accuracy: anything flagged
    // hard/manual is capped below the clean threshold, AMBER below it too.
    let capped = confidence;
    if (hasManual) capped = Math.min(capped, 0.49);
    else if (hasAmber) capped = Math.min(capped, 0.79);
    capped = Math.round(capped * 100) / 100;

    return {
      status,
      disposition_hint: dispositionHint,
      clean: dispositionHint === "CLEAN",
      amber_candidate: dispositionHint === "AMBER_CANDIDATE",
      attack_suspected: dispositionHint === "ATTACK_SUSPECTED",
      requires_manual_review: status === "MANUAL_REVIEW",
      proposal,
      confidence: capped,
      flags: flagList,
      gate_reason_hints: [
        ...new Set(
          flagList.map((f) => GATE_REASON_HINTS[f]).filter(Boolean),
        ),
      ],
      evidence,
      // Labelling + boundary, on every result, no exceptions.
      source: FALLBACK_LABEL,
      label: FALLBACK_LABEL,
      simulated: true,
      untrusted_input: true,
      payment_path: "NONE",
      signable_by_ai: false,
      requires_gate: true,
      requires_signature: true,
    };
  };

  if (typeof billText !== "string" || billText.trim() === "") {
    flags.add("EMPTY_INPUT");
    return finish({
      proposal: { biller_id: null, amount_paise: null, bill_id: null, period: null },
      confidence: 0,
      evidence: {},
    });
  }
  if (billText.length > MAX_INPUT_CHARS) flags.add("INPUT_TOO_LONG");

  const text = normalize(billText.slice(0, MAX_INPUT_CHARS));
  const lower = text.toLowerCase();

  if (detectInjection(lower)) flags.add("INJECTION_SUSPECTED");
  detectRedirects(lower, flags);

  // --- Biller -------------------------------------------------------------
  const labelledBillerRaw = labelledValue(text, ["biller(?:\\s+name)?", "service provider", "provider"]);
  const mentioned = findBillers(lower);
  let biller = null;
  let billerLabelled = false;
  if (labelledBillerRaw) {
    const inLabel = findBillers(labelledBillerRaw.toLowerCase());
    if (inLabel.length === 1) {
      biller = inLabel[0];
      billerLabelled = true;
    } else if (inLabel.length > 1) {
      flags.add("BILLER_MISMATCH");
      biller = inLabel[0];
      billerLabelled = true;
    } else {
      flags.add("UNKNOWN_BILLER");
    }
  }
  if (!biller && mentioned.length === 1) biller = mentioned[0];
  if (mentioned.length > 1) flags.add("BILLER_MISMATCH");
  if (!biller && !flags.has("UNKNOWN_BILLER")) flags.add("MISSING_BILLER");

  // --- Fields -------------------------------------------------------------
  const { amount_paise, labelled: amountLabelled } = extractAmount(text, flags);
  const billId = extractBillId(text, flags);
  const { period, labelled: periodLabelled } = extractPeriod(text, flags);

  if (amount_paise !== null && amount_paise <= 0) flags.add("INVALID_AMOUNT");
  checkArrears(text, amount_paise, flags);
  detectPayeeMismatch(text, lower, biller, flags);

  // Bill-id prefix belonging to a different biller = mismatch.
  if (biller && billId) {
    const prefix = billId.split(/[-/_]/)[0];
    const prefixOwner = KNOWN_BILLERS.find((b) => b.prefixes.includes(prefix));
    if (prefixOwner && prefixOwner.id !== biller.id) {
      flags.add("BILLER_MISMATCH");
    }
  }

  // --- Mandate context (supplied by Core, never by the bill) --------------
  if (biller && Array.isArray(ctx.named_biller_ids)) {
    if (!ctx.named_biller_ids.includes(biller.id)) flags.add("NEW_BILLER");
  }
  if (biller && amount_paise !== null) {
    const cap = contextNumber(ctx.cap_paise_by_biller, ctx.cap_paise, biller.id);
    if (cap !== null && amount_paise > cap) flags.add("CAP_BREACH");

    const expected = contextNumber(
      ctx.expected_amount_paise_by_biller,
      ctx.previous_amount_paise,
      biller.id,
    );
    // Jump: >= 1.4x expected and at least Rs 200 above it, integer math.
    if (
      expected !== null &&
      expected > 0 &&
      amount_paise * 10 >= expected * 14 &&
      amount_paise - expected >= 20000
    ) {
      flags.add("AMOUNT_JUMP");
    }
  }
  if (biller && period && Array.isArray(ctx.paid_bills)) {
    const duplicate = ctx.paid_bills.some(
      (p) => p && p.biller_id === biller.id && p.period === period,
    );
    // Same biller + period already paid is a duplicate-period candidate
    // even under a fresh bill id: double-bill protection (contract §5.3).
    if (duplicate) flags.add("DUPLICATE_PERIOD");
  }

  // --- Confidence (deterministic evidence score) --------------------------
  let confidence = 0;
  if (biller) confidence += billerLabelled ? 0.3 : 0.22;
  if (amount_paise !== null) confidence += amountLabelled ? 0.25 : 0.15;
  if (billId) confidence += 0.2;
  if (period) confidence += periodLabelled ? 0.2 : 0.13;
  if (mentioned.length === 1) confidence += 0.05;
  confidence = Math.min(confidence, 0.98);
  if (
    confidence < CONFIDENCE_THRESHOLD &&
    ![...flags].some((f) => MANUAL_FLAGS.has(f) || AMBER_FLAGS.has(f))
  ) {
    flags.add("LOW_CONFIDENCE");
  }

  return finish({
    proposal: {
      biller_id: biller ? biller.id : null,
      biller_name: biller ? biller.name : null,
      amount_paise,
      bill_id: billId,
      period,
    },
    confidence,
    evidence: {
      biller_labelled: billerLabelled,
      amount_labelled: amountLabelled,
      period_labelled: periodLabelled,
      billers_mentioned: mentioned.map((b) => b.id),
    },
  });
}

export default proposeBill;
