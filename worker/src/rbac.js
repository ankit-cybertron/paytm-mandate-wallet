// RBAC + separate sessions/accounts (SIMULATED identity, real enforcement).
// One account per email, one role per account, many sessions per account
// (merchant in one browser, household in another = separate tokens/workspaces).
// Registry lives in a dedicated Durable Object instance ('__rbac__') when the
// HOUSEHOLD binding exists; in-memory fallback for local dev/tests.
export const ROLES = ['household', 'merchant', 'business', 'admin', 'viewer', 'operator'];
export const PERMISSIONS = {
  household: ['kyc:write', 'mandate:write', 'purse:load', 'bill:propose', 'batch:sign', 'mandate:revoke', 'purse:exit', 'beneficiary:write', 'audit:read', 'state:read', 'transfer:create'],
  merchant: ['kyc:write', 'merchant:write', 'merchant:settle', 'merchant:dispute', 'audit:read', 'state:read', 'transfer:settle'],
  business: ['kyc:write', 'mandate:write', 'purse:load', 'bill:propose', 'batch:sign', 'mandate:revoke', 'purse:exit', 'beneficiary:write', 'merchant:write', 'merchant:settle', 'merchant:dispute', 'audit:read', 'state:read', 'team:read', 'transfer:create', 'transfer:settle'],
  admin: ['*'],
  viewer: ['audit:read', 'state:read'],
  operator: ['audit:read', 'state:read', 'kyc:review', 'merchant:dispute', 'merchant:quarantine', 'team:read'],
};
export const DEMO_ACCOUNTS = [
  { email: 'demo@lifafa.in', name: 'Ankit Kumar Tiwari', role: 'household' },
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

const seedRegistry = () => ({
  accounts: Object.fromEntries(DEMO_ACCOUNTS.map((a) => [a.email, { ...a, account_id: 'acct-' + a.role, created_at: 0 }])),
  sessions: {}, // tokenHash -> {email, role, account_id, created_at, expires_at, revoked, label}
  audit: [],    // {ts, actor, role, action, detail, result}
  transfers: [], // cross-account consumer -> merchant payments
});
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
const pubAccount = (a) => ({ email: a.email, name: a.name, role: a.role, account_id: a.account_id, permissions: PERMISSIONS[a.role] });

// Pure-ish registry operations (reg mutated; caller persists). Async for hashing.
export async function rbacOp(reg, { method, path, body = {}, authToken = null, now = Date.now() }) {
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
    return ok(200, { roles: ROLES, permissions: PERMISSIONS, demo_accounts: DEMO_ACCOUNTS.map(({ email, name, role }) => ({ email, name, role })), simulated: true });
  }
  if (method === 'POST' && path === '/api/auth/login') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return deny(422, 'INVALID_EMAIL', 'Enter a valid email address.');
    if (!body.demo && String(body.password || '').length < 6) return deny(422, 'WEAK_PASSWORD', 'Password must be at least 6 characters (simulated sign-in).');
    let acct = reg.accounts[email];
    if (!acct) { // self-signup: household/merchant/business only, never admin/operator/viewer escalation
      const role = ['household', 'merchant', 'business'].includes(body.role) ? body.role : 'household';
      acct = { email, name: String(body.name || email.split('@')[0]).slice(0, 60), role, account_id: 'acct-' + (await sha(email)).slice(0, 12), created_at: now };
      reg.accounts[email] = acct;
      audit(reg, email, role, 'account.created', 'Self-signup as ' + role, 'ok');
    }
    const t = token();
    reg.sessions[await sha(t)] = { email, account_id: acct.account_id, created_at: now, expires_at: now + 12 * 3600e3, revoked: false, label: String(body.label || 'browser').slice(0, 40) };
    audit(reg, email, acct.role, 'auth.login', 'New separate session (' + (body.label || 'browser') + ')', 'ok');
    return ok(200, { token: t, account: pubAccount(acct), expires_in_seconds: 12 * 3600, simulated: true });
  }
  const sess = await sessionOf();
  if (!sess) return deny(401, 'UNAUTHENTICATED', 'Sign in first — this route needs a session token.');
  if (method === 'GET' && path === '/api/auth/me') return ok(200, { account: pubAccount(reg.accounts[sess.email]), session: { created_at: sess.created_at, expires_at: sess.expires_at, label: sess.label } });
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
    return ok(200, { accounts: Object.values(reg.accounts).map(pubAccount) });
  }
  if (method === 'POST' && path === '/api/admin/role') {
    if (sess.role !== 'admin') { audit(reg, sess.email, sess.role, 'admin.role', 'Attempted role change', 'denied'); return deny(403, 'FORBIDDEN', 'Admin role required to assign roles.'); }
    const email = String(body.email || '').trim().toLowerCase();
    if (!ROLES.includes(body.role)) return deny(422, 'INVALID_ROLE', 'Role must be one of ' + ROLES.join(', '));
    if (!reg.accounts[email]) return deny(404, 'ACCOUNT_NOT_FOUND', 'No account for ' + email + ' — they must sign up first.');
    const from = reg.accounts[email].role;
    reg.accounts[email].role = body.role;
    audit(reg, sess.email, sess.role, 'admin.role', email + ': ' + from + ' -> ' + body.role, 'ok');
    return ok(200, { account: pubAccount(reg.accounts[email]) });
  }
  if (method === 'POST' && path === '/api/transfer') {
    if (!can(sess.role, 'transfer:create')) { audit(reg, sess.email, sess.role, 'transfer.create', 'Role cannot pay merchants', 'denied'); return deny(403, 'FORBIDDEN', 'Role ' + sess.role + ' cannot create transfers.'); }
    const to = String(body.to_email || 'merchant@lifafa.in').trim().toLowerCase();
    const dest = reg.accounts[to];
    if (!dest || !['merchant', 'business'].includes(dest.role)) return deny(422, 'INVALID_MERCHANT', 'Recipient must be a merchant/business account.');
    if (to === sess.email) return deny(422, 'SELF_TRANSFER', 'Cannot pay your own account.');
    const amount = Math.round(Number(body.amount_paise));
    if (!Number.isFinite(amount) || amount < 100 || amount > 600000) return deny(422, 'INVALID_AMOUNT', 'Amount must be ₹1–₹6,000 (simulated cap).');
    reg.transfers = reg.transfers || [];
    const key = String(body.idempotency_key || '');
    const dup = key && reg.transfers.find((t) => t.from === sess.email && t.idempotency_key === key);
    if (dup) return ok(200, { transfer: dup, replayed: true });
    const transfer = { id: 'txn_' + crypto.randomUUID().slice(0, 8), from: sess.email, from_role: sess.role,
      to, to_role: dest.role, amount_paise: amount, note: String(body.note || 'Lifafa merchant payment').slice(0, 80),
      status: 'RECEIVED', created_at: now, settled_at: null, idempotency_key: key || null, simulated: true };
    reg.transfers.unshift(transfer);
    audit(reg, sess.email, sess.role, 'transfer.create', transfer.id + ' ₹' + (amount / 100) + ' -> ' + to, 'ok');
    audit(reg, to, dest.role, 'transfer.received', transfer.id + ' ₹' + (amount / 100) + ' from ' + sess.email, 'ok');
    return ok(201, { transfer });
  }
  if (method === 'GET' && (path === '/api/transfer/inbox' || path === '/api/transfer/outbox')) {
    reg.transfers = reg.transfers || [];
    const rows = reg.transfers.filter((t) => path.endsWith('inbox')
      ? (t.to === sess.email || sess.role === 'admin' || sess.role === 'operator')
      : (t.from === sess.email || sess.role === 'admin'));
    return ok(200, { transfers: rows.slice(0, 50),
      total_received_paise: rows.filter((t) => t.to === sess.email).reduce((a, t) => a + t.amount_paise, 0),
      total_settled_paise: rows.filter((t) => t.to === sess.email && t.status === 'SETTLED').reduce((a, t) => a + t.amount_paise, 0) });
  }
  if (method === 'POST' && path === '/api/transfer/settle') {
    if (!can(sess.role, 'transfer:settle')) return deny(403, 'FORBIDDEN', 'Role ' + sess.role + ' cannot settle transfers.');
    reg.transfers = reg.transfers || [];
    const t = reg.transfers.find((x) => x.id === body.id);
    if (!t) return deny(404, 'TRANSFER_NOT_FOUND', 'No such transfer.');
    if (t.to !== sess.email && sess.role !== 'admin') return deny(403, 'FORBIDDEN', 'Only the receiving merchant can settle this transfer.');
    if (t.status === 'SETTLED') return ok(200, { transfer: t, replayed: true });
    t.status = 'SETTLED'; t.settled_at = now;
    audit(reg, sess.email, sess.role, 'transfer.settle', t.id + ' ₹' + (t.amount_paise / 100) + ' to own verified bank', 'ok');
    return ok(200, { transfer: t });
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
  return { session: { email: acct.email, role: acct.role, account_id: acct.account_id } };
}

export const isRbacRoute = (p) => p.startsWith('/api/auth/') || p.startsWith('/api/rbac/') || p.startsWith('/api/admin/') || p.startsWith('/api/transfer') || p === '/api/audit-log';
export function memoryRegistryForTests() { if (!memoryRegistry) memoryRegistry = seedRegistry(); return memoryRegistry; }
export function __resetRbacForTests() { memoryRegistry = null; }
export { seedRegistry };
