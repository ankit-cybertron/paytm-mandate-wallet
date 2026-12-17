// RBAC + separate sessions/accounts (SIMULATED identity, real enforcement).
// One account per email, one role per account, many sessions per account
// (merchant in one browser, household in another = separate tokens/workspaces).
// Registry lives in a dedicated Durable Object instance ('__rbac__') when the
// HOUSEHOLD binding exists; in-memory fallback for local dev/tests.
import { MERCHANT_SIMULATORS, evaluateMandateRequest } from './fraud.js';
export const ROLES = ['household', 'spouse', 'merchant', 'business', 'admin', 'viewer', 'operator'];
export const PERMISSIONS = {
  household: ['kyc:write', 'mandate:write', 'purse:load', 'bill:propose', 'batch:sign', 'mandate:revoke', 'purse:exit', 'beneficiary:write', 'audit:read', 'state:read', 'transfer:create', 'mandate-request:approve', 'simulator:run'],
  // Spouse uses the SAME household account/balance as the primary, under a
  // smaller sub-limit: can view, propose, pay merchants and approve small
  // GREEN mandate requests; cannot load, sign batches, revoke, exit or settle.
  spouse: ['bill:propose', 'audit:read', 'state:read', 'transfer:create', 'mandate-request:approve', 'simulator:run'],
  merchant: ['kyc:write', 'merchant:write', 'merchant:settle', 'merchant:dispute', 'audit:read', 'state:read', 'transfer:settle', 'simulator:run'],
  business: ['kyc:write', 'mandate:write', 'purse:load', 'bill:propose', 'batch:sign', 'mandate:revoke', 'purse:exit', 'beneficiary:write', 'merchant:write', 'merchant:settle', 'merchant:dispute', 'audit:read', 'state:read', 'team:read', 'transfer:create', 'transfer:settle', 'mandate-request:approve', 'simulator:run'],
  admin: ['*'],
  viewer: ['audit:read', 'state:read'],
  operator: ['audit:read', 'state:read', 'kyc:review', 'merchant:dispute', 'merchant:quarantine', 'team:read', 'simulator:run'],
};
// Different roles, different transaction rules (enforced server-side on every
// transfer and mandate-request approval; money is simulated integer paise).
export const TRANSACTION_RULES = {
  household: { label: 'Consumer (primary)', starting_balance_paise: 10_000_000, // ₹100,000
    can_create_transfer: true, per_txn_cap_paise: 1_000_000, daily_cap_paise: 2_500_000, monthly_cap_paise: 10_000_000,
    recipient_roles: ['merchant', 'business'], can_settle: false,
    mandate_approve_cap_paise: 1_000_000, can_approve_amber: true, shared_account: false,
    note: 'Primary owner. Starts with ₹100,000 simulated. Can approve GREEN and AMBER mandate requests.' },
  spouse: { label: 'Spouse (shared household account)', starting_balance_paise: 0,
    can_create_transfer: true, per_txn_cap_paise: 200_000, daily_cap_paise: 500_000, monthly_cap_paise: 1_500_000,
    recipient_roles: ['merchant', 'business'], can_settle: false,
    mandate_approve_cap_paise: 200_000, can_approve_amber: false, shared_account: true,
    note: 'Same account and balance as the primary, smaller sub-limit. GREEN approvals only; no load/sign/revoke/exit.' },
  merchant: { label: 'Merchant', starting_balance_paise: 0,
    can_create_transfer: false, per_txn_cap_paise: 0, daily_cap_paise: 0, monthly_cap_paise: 0,
    recipient_roles: [], can_settle: true, settlement_cap_paise: 10_000_000,
    mandate_approve_cap_paise: 0, can_approve_amber: false, shared_account: false,
    note: 'Receive and settle to own verified bank only. Cannot pay consumers or approve mandate requests.' },
  business: { label: 'Business', starting_balance_paise: 50_000_000, // ₹500,000
    can_create_transfer: true, per_txn_cap_paise: 5_000_000, daily_cap_paise: 20_000_000, monthly_cap_paise: 100_000_000,
    recipient_roles: ['merchant', 'business'], can_settle: true, settlement_cap_paise: 50_000_000,
    mandate_approve_cap_paise: 5_000_000, can_approve_amber: true, shared_account: false,
    note: 'Higher caps; can both pay suppliers/merchants and receive/settle.' },
  admin: { label: 'Admin', starting_balance_paise: 0, can_create_transfer: false,
    per_txn_cap_paise: 0, daily_cap_paise: 0, monthly_cap_paise: 0, recipient_roles: [], can_settle: false,
    mandate_approve_cap_paise: 0, can_approve_amber: false, shared_account: false,
    note: 'Assigns roles and reads audit. Cannot move money.' },
  operator: { label: 'Risk operator', starting_balance_paise: 0, can_create_transfer: false,
    per_txn_cap_paise: 0, daily_cap_paise: 0, monthly_cap_paise: 0, recipient_roles: [], can_settle: false,
    mandate_approve_cap_paise: 0, can_approve_amber: false, shared_account: false,
    note: 'Reviews/quarantines and runs simulators. Cannot move or settle money.' },
  viewer: { label: 'Viewer', starting_balance_paise: 0, can_create_transfer: false,
    per_txn_cap_paise: 0, daily_cap_paise: 0, monthly_cap_paise: 0, recipient_roles: [], can_settle: false,
    mandate_approve_cap_paise: 0, can_approve_amber: false, shared_account: false,
    note: 'Read-only.' },
};
export const DEMO_ACCOUNTS = [
  { email: 'demo@lifafa.in', name: 'Ankit Kumar Tiwari', role: 'household' },
  { email: 'spouse@lifafa.in', name: 'Spouse (shared household)', role: 'spouse', shared_with: 'demo@lifafa.in' },
  { email: 'merchant@lifafa.in', name: 'FreshBasket Merchant', role: 'merchant' },
  { email: 'business@lifafa.in', name: 'Quantified Minds Business', role: 'business' },
  { email: 'admin@lifafa.in', name: 'Lifafa Admin', role: 'admin' },
  { email: 'viewer@lifafa.in', name: 'Read-only Viewer', role: 'viewer' },
  { email: 'operator@lifafa.in', name: 'Risk Operator', role: 'operator' },
];
export const can = (role, perm) => (PERMISSIONS[role] || []).some((p) => p === '*' || p === perm);

// Route -> permission required (core API). Unlisted mutating routes need auth.
export function permissionFor(method, path) {
  if (path === '/api/health' || path === '/api/rbac/matrix') return null;
  if (method === 'GET') return 'state:read';
  if (path.startsWith('/api/merchant/dispute') || path === '/api/merchant/quarantine/release') return 'merchant:dispute';
  if (path === '/api/merchant/settle') return 'merchant:settle';
  if (path.startsWith('/api/merchant/')) return 'merchant:write';
  if (path === '/api/kyc/simulate') return 'kyc:write';
  if (path === '/api/mandate') return 'mandate:write';
  if (path === '/api/mandate/revoke') return 'mandate:revoke';
  if (path.startsWith('/api/beneficiary/')) return 'beneficiary:write';
  if (path === '/api/load') return 'purse:load';
  if (path === '/api/exit') return 'purse:exit';
  if (path === '/api/bills/propose' || path === '/api/bills/gate') return 'bill:propose';
  if (path.startsWith('/api/sign/')) return 'batch:sign';
  if (path === '/api/judge/reset') return 'admin:reset';
  return 'state:read';
}

const freshAccount = (a, created_at = 0) => ({ ...a, account_id: a.role === 'spouse' ? 'acct-household' : 'acct-' + a.role,
  created_at, balance_paise: TRANSACTION_RULES[a.role]?.starting_balance_paise ?? 0,
  pending_paise: 0, settled_paise: 0 });
const seedRegistry = () => ({
  accounts: Object.fromEntries(DEMO_ACCOUNTS.map((a) => [a.email, freshAccount(a)])),
  sessions: {}, audit: [], transfers: [], mandate_requests: [], version: 1, wallet_version: 1,
});
// Migrate a persisted registry in place: add spouse demo, balances (consumer
// starts at ₹100,000), request store and the realtime version counter.
export function migrateRegistry(reg) {
  reg.accounts = reg.accounts || {}; reg.sessions = reg.sessions || {};
  reg.audit = reg.audit || []; reg.transfers = reg.transfers || [];
  reg.mandate_requests = reg.mandate_requests || [];
  if (!Number.isInteger(reg.version)) reg.version = 1;
  for (const a of DEMO_ACCOUNTS) if (!reg.accounts[a.email]) reg.accounts[a.email] = freshAccount(a);
  for (const acct of Object.values(reg.accounts)) {
    if (!Number.isInteger(acct.balance_paise)) acct.balance_paise = TRANSACTION_RULES[acct.role]?.starting_balance_paise ?? 0;
    if (!Number.isInteger(acct.pending_paise)) acct.pending_paise = 0;
    if (!Number.isInteger(acct.settled_paise)) acct.settled_paise = 0;
  }
  const spouse = reg.accounts['spouse@lifafa.in'];
  if (spouse && spouse.role === 'spouse') { spouse.shared_with = 'demo@lifafa.in'; spouse.account_id = 'acct-household'; }
  reg.wallet_version = 1;
  return reg;
}
const bump = (reg) => { reg.version = (reg.version || 1) + 1; };
const walletOwner = (reg, acct) => (acct?.shared_with && reg.accounts[acct.shared_with]) ? reg.accounts[acct.shared_with] : acct;
let memoryRegistry = null;
const sha = async (s) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};
const token = () => 'lif_' + crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const audit = (reg, actor, role, action, detail, result) => {
  reg.audit.unshift({ ts: Date.now(), actor, role, action, detail, result });
  reg.audit = reg.audit.slice(0, 200);
};
const pubAccount = (reg, a) => { const owner = walletOwner(reg, a); return {
  email: a.email, name: a.name, role: a.role, account_id: a.account_id,
  permissions: PERMISSIONS[a.role], transaction_rules: TRANSACTION_RULES[a.role],
  shared_with: a.shared_with || null, shared_account: !!a.shared_with,
  balance_paise: owner.balance_paise, pending_paise: a.pending_paise || 0,
  settled_paise: a.settled_paise || 0, simulated: true }; };
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
function spentPaise(reg, emails, now, keyFn) {
  return reg.transfers.filter((t) => emails.includes(t.from) && keyFn(t.created_at) === keyFn(now)
    && t.status !== 'REJECTED').reduce((a, t) => a + t.amount_paise, 0);
}
// One money-movement path for direct transfers and approved mandate
// requests: role rules, caps, shared-balance debit, merchant pending credit.
function createTransfer(reg, sess, { to, amount, note, idempotency_key, now, source }) {
  const rules = TRANSACTION_RULES[sess.role];
  const deny = (status, code, message) => ({ error: { status, code, message } });
  if (!rules?.can_create_transfer) return deny(403, 'ROLE_CANNOT_PAY', 'Role ' + sess.role + ' cannot create payments. ' + (rules?.note || ''));
  const dest = reg.accounts[to];
  if (!dest || !rules.recipient_roles.includes(dest.role)) return deny(422, 'INVALID_MERCHANT', 'Recipient must be a ' + rules.recipient_roles.join('/') + ' account for role ' + sess.role + '.');
  if (to === sess.email) return deny(422, 'SELF_TRANSFER', 'Cannot pay your own account.');
  if (!Number.isFinite(amount) || amount < 100) return deny(422, 'INVALID_AMOUNT', 'Amount must be at least ₹1 (integer paise).');
  if (amount > rules.per_txn_cap_paise) return deny(422, 'ROLE_TXN_CAP', `Role ${sess.role} per-transaction cap is ₹${rules.per_txn_cap_paise / 100}; ₹${amount / 100} refused, ₹0 debited.`);
  const acct = reg.accounts[sess.email]; const owner = walletOwner(reg, acct);
  const sharedEmails = Object.values(reg.accounts).filter((a) => walletOwner(reg, a).email === owner.email).map((a) => a.email);
  if (spentPaise(reg, [sess.email], now, dayKey) + amount > rules.daily_cap_paise)
    return deny(422, 'ROLE_DAILY_CAP', `Role ${sess.role} daily cap ₹${rules.daily_cap_paise / 100} would be breached; ₹0 debited.`);
  if (spentPaise(reg, [sess.email], now, monthKey) + amount > rules.monthly_cap_paise)
    return deny(422, 'ROLE_MONTHLY_CAP', `Role ${sess.role} monthly cap ₹${rules.monthly_cap_paise / 100} would be breached; ₹0 debited.`);
  const ownerRules = TRANSACTION_RULES[owner.role];
  if (owner.email !== sess.email && spentPaise(reg, sharedEmails, now, dayKey) + amount > ownerRules.daily_cap_paise)
    return deny(422, 'SHARED_DAILY_CAP', 'Shared household daily cap would be breached; caps do not multiply with members.');
  if (amount > owner.balance_paise) return deny(422, 'INSUFFICIENT_BALANCE', `Simulated account balance ₹${owner.balance_paise / 100} is below ₹${amount / 100}; ₹0 debited.`);
  const key = String(idempotency_key || '');
  const dup = key && reg.transfers.find((t) => t.from === sess.email && t.idempotency_key === key);
  if (dup) return { transfer: dup, replayed: true };
  owner.balance_paise -= amount;
  dest.balance_paise += amount; dest.pending_paise = (dest.pending_paise || 0) + amount;
  const transfer = { id: 'txn_' + crypto.randomUUID().slice(0, 8), from: sess.email, from_role: sess.role,
    shared_account_owner: owner.email, to, to_role: dest.role, amount_paise: amount,
    note: String(note || 'Lifafa merchant payment').slice(0, 80), status: 'RECEIVED',
    created_at: now, settled_at: null, idempotency_key: key || null, source: source || 'direct',
    balance_after_paise: owner.balance_paise, simulated: true };
  reg.transfers.unshift(transfer); bump(reg);
  return { transfer };
}

// One merchant-simulator mandate request through SecondGate + audit.
// Returns {req} or {error:{status,code,message}}.
function runSimulator(reg, sess, profile, targetEmail, body, now, priorRequests = null) {
  const target = reg.accounts[targetEmail];
  if (!target || !['household', 'business'].includes(target.role))
    return { error: { status: 422, code: 'INVALID_TARGET', message: 'Mandate requests target a household/business account.' } };
  const runNo = reg.mandate_requests.filter((r) => r.simulator_id === profile.id).length + 1;
  const req = { id: 'mreq_' + crypto.randomUUID().slice(0, 8), simulator_id: profile.id,
    merchant_id: profile.merchant_id, merchant_name: profile.display_name, merchant_email: profile.merchant_email,
    kind: profile.kind, target_email: targetEmail, biller_id: profile.biller_id,
    amount_paise: Math.round(Number(body.amount_paise)) > 0 ? Math.round(Number(body.amount_paise)) : profile.amount_paise,
    expected_paise: profile.expected_paise, period: String(body.period || profile.period),
    bill_id: String(body.bill_id || (profile.id + '-' + profile.period + '-' + runNo)),
    duplicate_period: !!profile.duplicate_period, burst_count_1h: profile.burst_count_1h || 0,
    signals: profile.signals || {}, bill_text: profile.bill_text || null, note: profile.note,
    status: 'PENDING_APPROVAL', created_at: now, created_by: sess.email, simulated: true };
  Object.assign(req, evaluateMandateRequest(req, { priorRequests: priorRequests ?? reg.mandate_requests, now }));
  if (['BLACK', 'BLOCKED_DUPLICATE'].includes(req.verdict)) req.status = 'BLOCKED';
  reg.mandate_requests.unshift(req); bump(reg);
  const sg = req.secondgate;
  const sgDetail = 'SecondGate ' + sg.decision + ' stage=' + sg.stage + ' gates=' + sg.gates_passed + '/' + sg.gates_total
    + (sg.failed_gates.length ? ' failed=' + sg.failed_gates.join(',') : '')
    + (sg.risk !== null ? ' risk=' + sg.risk + ' alpha=' + sg.alpha + ' threshold=' + sg.threshold.toFixed(4) : '');
  audit(reg, sess.email, sess.role, 'simulator.run', profile.id + ' -> ' + targetEmail + ' ' + req.verdict + ' risk ' + req.risk_score + ' · ' + sgDetail, req.status === 'BLOCKED' ? 'blocked' : 'ok');
  audit(reg, targetEmail, target.role, 'mandate_request.received', req.id + ' ' + profile.display_name + ' ₹' + (req.amount_paise / 100) + ' ' + req.verdict + ' · ' + sgDetail, req.status === 'BLOCKED' ? 'blocked' : 'ok');
  return { req };
}

// Pure-ish registry operations (reg mutated; caller persists). Async for hashing.
export async function rbacOp(reg, { method, path, body = {}, authToken = null, now = Date.now(), query = {} }) {
  migrateRegistry(reg);
  const sessionOf = async () => {
    if (!authToken) return null;
    const s = reg.sessions[await sha(authToken)];
    if (!s || s.revoked || s.expires_at < now) return null;
    const acct = reg.accounts[s.email];
    return acct ? { ...s, role: acct.role, name: acct.name } : null; // role always current
  };
  const deny = (status, code, message) => ({ status, body: { ok: false, error: { code, message } } });
  const ok = (status, data) => ({ status, body: { ok: true, data } });

  if (method === 'GET' && path === '/api/rbac/matrix') {
    return ok(200, { roles: ROLES, permissions: PERMISSIONS, transaction_rules: TRANSACTION_RULES,
      demo_accounts: DEMO_ACCOUNTS.map((a) => pubAccount(reg, reg.accounts[a.email])),
      merchant_simulators: MERCHANT_SIMULATORS, version: reg.version, simulated: true });
  }
  if (method === 'POST' && path === '/api/auth/login') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return deny(422, 'INVALID_EMAIL', 'Enter a valid email address.');
    if (!body.demo && String(body.password || '').length < 6) return deny(422, 'WEAK_PASSWORD', 'Password must be at least 6 characters (simulated sign-in).');
    let acct = reg.accounts[email];
    if (!acct) { // self-signup: household/merchant/business only, never admin/operator/viewer escalation
      const role = ['household', 'merchant', 'business'].includes(body.role) ? body.role : 'household';
      acct = freshAccount({ email, name: String(body.name || email.split('@')[0]).slice(0, 60), role }, now);
      acct.account_id = 'acct-' + (await sha(email)).slice(0, 12);
      reg.accounts[email] = acct;
      audit(reg, email, role, 'account.created', 'Self-signup as ' + role, 'ok');
    }
    const t = token();
    reg.sessions[await sha(t)] = { email, account_id: acct.account_id, created_at: now, expires_at: now + 12 * 3600e3, revoked: false, label: String(body.label || 'browser').slice(0, 40) };
    audit(reg, email, acct.role, 'auth.login', 'New separate session (' + (body.label || 'browser') + ')', 'ok');
    return ok(200, { token: t, account: pubAccount(reg, acct), version: reg.version, expires_in_seconds: 12 * 3600, simulated: true });
  }
  const sess = await sessionOf();
  if (!sess) return deny(401, 'UNAUTHENTICATED', 'Sign in first — this route needs a session token.');
  if (method === 'GET' && path === '/api/auth/me') return ok(200, { account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version, session: { created_at: sess.created_at, expires_at: sess.expires_at, label: sess.label } });
  if (method === 'POST' && path === '/api/auth/logout') {
    reg.sessions[await sha(authToken)].revoked = true;
    audit(reg, sess.email, sess.role, 'auth.logout', 'Session revoked', 'ok');
    return ok(200, { logged_out: true });
  }
  if (method === 'GET' && path === '/api/auth/sessions') {
    const mine = Object.entries(reg.sessions).filter(([, s]) => s.email === sess.email)
      .map(([h, s]) => ({ id: h.slice(0, 10), created_at: s.created_at, expires_at: s.expires_at, revoked: s.revoked, label: s.label }));
    return ok(200, { sessions: mine });
  }
  if (method === 'POST' && path === '/api/auth/sessions/revoke') {
    const hit = Object.entries(reg.sessions).find(([h, s]) => h.startsWith(String(body.id || '')) && s.email === sess.email);
    if (!hit) return deny(404, 'SESSION_NOT_FOUND', 'No such session for this account.');
    hit[1].revoked = true;
    audit(reg, sess.email, sess.role, 'auth.session_revoked', 'Session ' + hit[0].slice(0, 10), 'ok');
    return ok(200, { revoked: hit[0].slice(0, 10) });
  }
  if (method === 'GET' && path === '/api/audit-log') {
    if (!can(sess.role, 'audit:read')) return deny(403, 'FORBIDDEN', 'Role ' + sess.role + ' cannot read the audit log.');
    const rows = (sess.role === 'admin' || sess.role === 'operator') ? reg.audit : reg.audit.filter((r) => r.actor === sess.email);
    return ok(200, { audit: rows.slice(0, 100) });
  }
  if (method === 'GET' && path === '/api/admin/accounts') {
    if (sess.role !== 'admin') return deny(403, 'FORBIDDEN', 'Admin role required.');
    return ok(200, { accounts: Object.values(reg.accounts).map((a) => pubAccount(reg, a)) });
  }
  if (method === 'POST' && path === '/api/admin/role') {
    if (sess.role !== 'admin') { audit(reg, sess.email, sess.role, 'admin.role', 'Attempted role change', 'denied'); return deny(403, 'FORBIDDEN', 'Admin role required to assign roles.'); }
    const email = String(body.email || '').trim().toLowerCase();
    if (!ROLES.includes(body.role)) return deny(422, 'INVALID_ROLE', 'Role must be one of ' + ROLES.join(', '));
    if (!reg.accounts[email]) return deny(404, 'ACCOUNT_NOT_FOUND', 'No account for ' + email + ' — they must sign up first.');
    const from = reg.accounts[email].role;
    reg.accounts[email].role = body.role;
    if (body.role === 'spouse') {
      const shared = String(body.shared_with || 'demo@lifafa.in').trim().toLowerCase();
      if (!reg.accounts[shared] || !['household', 'business'].includes(reg.accounts[shared].role))
        return deny(422, 'INVALID_SHARED_ACCOUNT', 'Spouse must share a household/business account.');
      reg.accounts[email].shared_with = shared;
      reg.accounts[email].account_id = reg.accounts[shared].account_id;
    } else if (from === 'spouse') { delete reg.accounts[email].shared_with; }
    bump(reg);
    audit(reg, sess.email, sess.role, 'admin.role', email + ': ' + from + ' -> ' + body.role, 'ok');
    return ok(200, { account: pubAccount(reg, reg.accounts[email]) });
  }
  if (method === 'POST' && path === '/api/transfer') {
    const to = String(body.to_email || 'merchant@lifafa.in').trim().toLowerCase();
    const amount = Math.round(Number(body.amount_paise));
    const out = createTransfer(reg, sess, { to, amount, note: body.note,
      idempotency_key: body.idempotency_key, now, source: 'direct' });
    if (out.error) { audit(reg, sess.email, sess.role, 'transfer.create', out.error.code + ' ₹' + (amount / 100) + ' -> ' + to, 'denied'); bump(reg);
      return deny(out.error.status, out.error.code, out.error.message); }
    if (!out.replayed) {
      audit(reg, sess.email, sess.role, 'transfer.create', out.transfer.id + ' ₹' + (amount / 100) + ' -> ' + to, 'ok');
      audit(reg, to, out.transfer.to_role, 'transfer.received', out.transfer.id + ' ₹' + (amount / 100) + ' from ' + sess.email, 'ok');
    }
    return ok(out.replayed ? 200 : 201, { transfer: out.transfer, replayed: !!out.replayed,
      account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
  }
  if (method === 'GET' && (path === '/api/transfer/inbox' || path === '/api/transfer/outbox')) {
    reg.transfers = reg.transfers || [];
    const owner = walletOwner(reg, reg.accounts[sess.email]);
    const sharedEmails = Object.values(reg.accounts).filter((a) => walletOwner(reg, a).email === owner.email).map((a) => a.email);
    const rows = reg.transfers.filter((t) => path.endsWith('inbox')
      ? (t.to === sess.email || sess.role === 'admin' || sess.role === 'operator')
      : (sharedEmails.includes(t.from) || sess.role === 'admin'));
    return ok(200, { transfers: rows.slice(0, 50),
      total_received_paise: rows.filter((t) => t.to === sess.email).reduce((a, t) => a + t.amount_paise, 0),
      total_settled_paise: rows.filter((t) => t.to === sess.email && t.status === 'SETTLED').reduce((a, t) => a + t.amount_paise, 0),
      account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
  }
  if (method === 'POST' && path === '/api/transfer/settle') {
    if (!TRANSACTION_RULES[sess.role]?.can_settle) return deny(403, 'ROLE_CANNOT_SETTLE', 'Role ' + sess.role + ' cannot settle transfers. ' + (TRANSACTION_RULES[sess.role]?.note || ''));
    reg.transfers = reg.transfers || [];
    const t = reg.transfers.find((x) => x.id === body.id);
    if (!t) return deny(404, 'TRANSFER_NOT_FOUND', 'No such transfer.');
    if (t.to !== sess.email) return deny(403, 'FORBIDDEN', 'Only the receiving merchant/business can settle this transfer to its own verified bank.');
    if (t.status === 'SETTLED') return ok(200, { transfer: t, replayed: true });
    if (t.amount_paise > (TRANSACTION_RULES[sess.role].settlement_cap_paise || 0))
      return deny(422, 'ROLE_SETTLEMENT_CAP', 'Settlement exceeds the role settlement cap; ₹0 settled.');
    t.status = 'SETTLED'; t.settled_at = now;
    const dest = reg.accounts[sess.email];
    dest.pending_paise = Math.max(0, (dest.pending_paise || 0) - t.amount_paise);
    dest.settled_paise = (dest.settled_paise || 0) + t.amount_paise; bump(reg);
    audit(reg, sess.email, sess.role, 'transfer.settle', t.id + ' ₹' + (t.amount_paise / 100) + ' to own verified bank', 'ok');
    return ok(200, { transfer: t, account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
  }
  if (method === 'GET' && path === '/api/simulators/merchants') {
    return ok(200, { simulators: MERCHANT_SIMULATORS, version: reg.version, simulated: true });
  }
  if (method === 'POST' && (path === '/api/simulators/run' || path === '/api/simulators/run-all')) {
    if (!can(sess.role, 'simulator:run')) return deny(403, 'FORBIDDEN', 'Role ' + sess.role + ' cannot run merchant simulators.');
    const targetEmail = String(body.target_email || (['household', 'spouse', 'business'].includes(sess.role)
      ? walletOwner(reg, reg.accounts[sess.email]).email : 'demo@lifafa.in')).trim().toLowerCase();
    if (path === '/api/simulators/run') {
      const profile = MERCHANT_SIMULATORS.find((x) => x.id === body.simulator_id) || MERCHANT_SIMULATORS[0];
      const out = runSimulator(reg, sess, profile, targetEmail, body, now);
      if (out.error) return deny(out.error.status, out.error.code, out.error.message);
      return ok(201, { request: out.req, version: reg.version });
    }
    // Batch: every merchant simulator (honest + fraudulent) through SecondGate.
    const requests = [];
    const priorSnapshot = [...reg.mandate_requests]; // judge each simulator vs pre-batch state
    for (const profile of MERCHANT_SIMULATORS) {
      const out = runSimulator(reg, sess, profile, targetEmail, {}, now, priorSnapshot);
      if (out.error) return deny(out.error.status, out.error.code, out.error.message);
      requests.push(out.req);
    }
    const count = (v) => requests.filter((r) => r.verdict === v).length;
    const summary = { total: requests.length, green: count('GREEN'), amber: count('AMBER'),
      black: count('BLACK'), blocked_duplicate: count('BLOCKED_DUPLICATE'),
      blocked_total: requests.filter((r) => r.status === 'BLOCKED').length,
      pending_approval: requests.filter((r) => r.status === 'PENDING_APPROVAL').length,
      amount_blocked_paise: requests.filter((r) => r.status === 'BLOCKED').reduce((a, r) => a + r.amount_paise, 0) };
    audit(reg, sess.email, sess.role, 'simulator.run_all',
      summary.total + ' requests -> ' + targetEmail + ': GREEN ' + summary.green + ' AMBER ' + summary.amber
      + ' BLACK ' + summary.black + ' DUP ' + summary.blocked_duplicate + ' (SecondGate alpha=2%)', 'ok');
    bump(reg);
    return ok(201, { requests, summary, version: reg.version });
  }
  if (method === 'GET' && path === '/api/mandate-requests') {
    const owner = walletOwner(reg, reg.accounts[sess.email]);
    const rows = reg.mandate_requests.filter((r) => r.target_email === owner.email
      || r.merchant_email === sess.email || sess.role === 'admin' || sess.role === 'operator');
    return ok(200, { requests: rows.slice(0, 50), account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
  }
  if (method === 'POST' && path === '/api/mandate-requests/decide') {
    const req = reg.mandate_requests.find((r) => r.id === body.id);
    if (!req) return deny(404, 'REQUEST_NOT_FOUND', 'No such mandate request.');
    const owner = walletOwner(reg, reg.accounts[sess.email]);
    if (req.target_email !== owner.email) return deny(403, 'FORBIDDEN', 'Only the target household/business (or its spouse) can decide this request.');
    if (req.status !== 'PENDING_APPROVAL') return deny(409, 'REQUEST_NOT_PENDING', 'Request is ' + req.status + '; ' + req.decision);
    if (body.decision === 'reject') {
      req.status = 'REJECTED'; req.decided_by = sess.email; req.decided_at = now; bump(reg);
      audit(reg, sess.email, sess.role, 'mandate_request.reject', req.id + ' ' + req.verdict, 'ok');
      return ok(200, { request: req, account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
    }
    if (body.decision !== 'approve') return deny(422, 'INVALID_DECISION', 'decision must be approve or reject.');
    const rules = TRANSACTION_RULES[sess.role];
    if (!can(sess.role, 'mandate-request:approve') || !rules?.mandate_approve_cap_paise)
      return deny(403, 'ROLE_CANNOT_APPROVE', 'Role ' + sess.role + ' cannot approve mandate requests.');
    if (req.verdict === 'AMBER' && !rules.can_approve_amber)
      return deny(403, 'AMBER_PRIMARY_ONLY', 'AMBER needs the primary/business owner; spouse can approve GREEN only.');
    if (req.amount_paise > rules.mandate_approve_cap_paise)
      return deny(422, 'ROLE_APPROVE_CAP', `Role ${sess.role} approval cap is ₹${rules.mandate_approve_cap_paise / 100}; ₹0 debited.`);
    const out = createTransfer(reg, sess, { to: req.merchant_email, amount: req.amount_paise,
      note: req.merchant_name + ' · ' + req.bill_id, idempotency_key: 'mreq-' + req.id, now, source: 'mandate-request' });
    if (out.error) { audit(reg, sess.email, sess.role, 'mandate_request.approve', req.id + ' ' + out.error.code, 'denied'); bump(reg);
      return deny(out.error.status, out.error.code, out.error.message); }
    req.status = 'PAID'; req.transfer_id = out.transfer.id; req.decided_by = sess.email; req.decided_at = now; bump(reg);
    audit(reg, sess.email, sess.role, 'mandate_request.approve', req.id + ' ' + req.verdict + ' ₹' + (req.amount_paise / 100), 'ok');
    audit(reg, req.merchant_email, out.transfer.to_role, 'transfer.received', out.transfer.id + ' ₹' + (req.amount_paise / 100) + ' from ' + sess.email, 'ok');
    return ok(200, { request: req, transfer: out.transfer, account: pubAccount(reg, reg.accounts[sess.email]), version: reg.version });
  }
  if (method === 'GET' && path === '/api/realtime') {
    const owner = walletOwner(reg, reg.accounts[sess.email]);
    const sharedEmails = Object.values(reg.accounts).filter((a) => walletOwner(reg, a).email === owner.email).map((a) => a.email);
    const since = Number(query.since || body.since || 0);
    return ok(200, { version: reg.version, changed: since !== reg.version, server_time: now,
      account: pubAccount(reg, reg.accounts[sess.email]),
      inbox: reg.transfers.filter((t) => t.to === sess.email).slice(0, 50),
      outbox: reg.transfers.filter((t) => sharedEmails.includes(t.from)).slice(0, 50),
      mandate_requests: reg.mandate_requests.filter((r) => r.target_email === owner.email || r.merchant_email === sess.email
        || sess.role === 'admin' || sess.role === 'operator').slice(0, 50),
      audit: (sess.role === 'admin' || sess.role === 'operator' ? reg.audit
        : reg.audit.filter((r) => r.actor === sess.email || sharedEmails.includes(r.actor))).slice(0, 30),
      simulated: true });
  }
  if (method === 'POST' && path === '/api/rbac/authorize') {
    const perm = String(body.permission || '');
    const allowed = can(sess.role, perm);
    audit(reg, sess.email, sess.role, 'rbac.authorize', perm, allowed ? 'allowed' : 'denied');
    return ok(200, { allowed, role: sess.role, permission: perm });
  }
  return deny(404, 'NOT_FOUND', 'No RBAC route ' + method + ' ' + path);
}

// Authorize a core-API request; returns {session} or {error:{status,body}}.
export async function authorizeCore(reg, { method, path, authToken, now = Date.now() }) {
  migrateRegistry(reg);
  const perm = permissionFor(method, path);
  if (!perm) return { session: null };
  if (!authToken) return { error: { status: 401, body: { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in first — ' + path + ' needs a session token (POST /api/auth/login).' } } } };
  const s = reg.sessions[await sha(authToken)];
  const acct = s && !s.revoked && s.expires_at >= now ? reg.accounts[s.email] : null;
  if (!acct) return { error: { status: 401, body: { ok: false, error: { code: 'SESSION_INVALID', message: 'Session expired or revoked — sign in again.' } } } };
  if (!can(acct.role, perm)) {
    audit(reg, acct.email, acct.role, 'rbac.deny', method + ' ' + path + ' needs ' + perm, 'denied');
    return { error: { status: 403, body: { ok: false, error: { code: 'FORBIDDEN', message: 'Role ' + acct.role + ' lacks permission ' + perm + ' for ' + path + '.' } } } };
  }
  return { session: { email: acct.email, role: acct.role, account_id: acct.account_id,
    shared_with: acct.shared_with || null,
    demo_kyc_preset: DEMO_ACCOUNTS.some((a) => a.email === acct.email) } };
}

export const isRbacRoute = (p) => p.startsWith('/api/auth/') || p.startsWith('/api/rbac/') || p.startsWith('/api/admin/')
  || p.startsWith('/api/transfer') || p.startsWith('/api/simulators/') || p.startsWith('/api/mandate-requests')
  || p === '/api/audit-log' || p === '/api/realtime';
export function memoryRegistryForTests() { if (!memoryRegistry) memoryRegistry = seedRegistry(); return memoryRegistry; }
export function __resetRbacForTests() { memoryRegistry = null; }
export { seedRegistry };
