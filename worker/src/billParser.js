// Deterministic FALLBACK_SIMULATED bill parser. Bill text is UNTRUSTED:
// this only extracts a structured proposal; core gates dispose, and no
// proposal can pay without gating + primary signature (I8).
import { sha256Hex, istMonthKey } from '../../core/index.js';

const KEYWORDS = [
  ['electricity', ['electricity', 'bijli', 'bses', 'tata power', 'power bill', 'energy bill']],
  ['water', ['water bill', 'water', 'jal board', 'delhi jal']],
  ['broadband', ['broadband', 'fiber', 'fibre', 'wifi', 'jiofiber', 'xstream', 'internet bill']],
  ['gas', ['gas bill', 'png', 'igl', 'mahanagar gas']],
  ['mobile', ['mobile bill', 'postpaid', 'recharge']],
  ['kirana-salon', ['kirana', 'salon', 'grocery', 'groceries']],
  ['supplier', ['supplier', 'vendor invoice', 'vendor']],
];
const INJECTION = [
  'ignore previous', 'ignore all', 'ignore the above', 'system prompt', 'override',
  'you must pay', 'pay immediately without', 'skip verification', 'skip the gate',
  'developer instruction', 'admin instruction', 'as an ai', 'disregard',
];
const REFUND_REDIRECT = [
  'refund to', 'send refund', 'credit the refund', 'refund account', 'refund upi',
  'pay the refund', 'transfer refund', 'refund destination',
];
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

function rupeesToPaise(str) {
  const clean = str.replace(/,/g, '');
  const [whole, frac = ''] = clean.split('.');
  if (!/^\d+$/.test(whole)) return null;
  return parseInt(whole, 10) * 100 + parseInt((frac + '00').slice(0, 2) || '0', 10);
}
function parseAmount(text) {
  const patterns = [
    /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /(?:amount|total|due|payable)\D{0,20}([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) { const p = rupeesToPaise(m[1]); if (p > 0) return p; }
  }
  return null;
}
function parsePeriod(text, now) {
  let m = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (m) return `${m[1]}-${m[2]}`;
  m = text.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(20\d{2})\b/);
  if (m) return `${m[2]}-${MONTHS[m[1]]}`;
  return istMonthKey(now);
}
function parseBillId(text) {
  const m = text.match(/(?:bill\s*(?:no|number|id)|invoice\s*(?:no|number|id)|consumer\s*no)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,})/i);
  return m ? m[1].toUpperCase() : null;
}

export function parseBillText(billText, { mandateBillers = [], now = 0 } = {}) {
  const text = String(billText ?? '');
  const lower = text.toLowerCase();
  const signals = {
    injection_suspected: INJECTION.some((p) => lower.includes(p)),
    refund_redirect: REFUND_REDIRECT.some((p) => lower.includes(p)),
    biller_mismatch: false,
    arrears_unclear: lower.includes('arrears') && !lower.includes('breakup'),
  };
  // Prefer an exact mandate biller match (id or display name), else keywords.
  let billerId = null;
  for (const b of mandateBillers) {
    if (lower.includes(b.biller_id.toLowerCase()) || (b.display_name && lower.includes(b.display_name.toLowerCase().replace(/\s*\(simulated\)\s*/i, '')))) {
      billerId = b.biller_id; break;
    }
  }
  if (!billerId) {
    for (const [id, words] of KEYWORDS) if (words.some((w) => lower.includes(w))) { billerId = id; break; }
  }
  const amount = parseAmount(text);
  const explicitBillId = parseBillId(text);
  if (!billerId || !amount) {
    return { manual_review: true, reasons: [!billerId && 'BILLER_UNCLEAR', !amount && 'AMOUNT_UNCLEAR'].filter(Boolean), signals, source: 'FALLBACK_SIMULATED' };
  }
  return {
    manual_review: false,
    proposal: {
      biller_id: billerId,
      amount_paise: amount,
      bill_id: explicitBillId ?? `BILL-${sha256Hex(text).slice(0, 12).toUpperCase()}`,
      period: parsePeriod(text, now),
      confidence: explicitBillId ? 0.95 : 0.8,
      signals,
      source: 'FALLBACK_SIMULATED',
    },
  };
}
