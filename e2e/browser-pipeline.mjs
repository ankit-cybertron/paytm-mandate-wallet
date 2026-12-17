// Browser pipeline e2e (headless Chromium via CDP, no npm deps).
// Usage: BASE_URL=http://127.0.0.1:8787 node e2e/browser-pipeline.mjs
//        BASE_URL=https://paytm-mandate-wallet.ankit-cybertron.workers.dev node e2e/browser-pipeline.mjs
// Creates one unique simulated identity; email OTP uses the explicit labelled
// simulated fallback after a forced provider failure, so no real mail is sent.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
function chromeBin() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const root = join(homedir(), '.cache/ms-playwright');
  if (existsSync(root)) {
    for (const d of readdirSync(root).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome',
        'chrome-headless-shell-linux64/chrome-headless-shell']) {
        const p = join(root, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  return 'chromium';
}
const port = 9333 + Math.floor(Math.random() * 400);
const chrome = spawn(chromeBin(), [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--window-size=1280,900', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0;
const pending = new Map();
const exceptions = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, timeout: 30000,
  });
  if (r.exceptionDetails) {
    throw new Error('page evaluate failed: ' +
      (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result?.value;
}
async function goto(path) {
  await send('Page.navigate', { url: BASE + path });
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    try {
      if (await evaluate(`location.href.startsWith(${JSON.stringify(BASE)}) && document.readyState === 'complete' && !!document.body && document.body.children.length > 0`)) break;
    } catch { /* navigating */ }
  }
  await sleep(1200);
}
let checks = 0;
function check(name, cond, extra = '') {
  checks++;
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  console.log(`ok ${checks} - ${name}`);
}
try {
  let targets;
  for (let i = 0; i < 50; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      if (targets.length) break;
    } catch { /* chrome starting */ }
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      exceptions.push(m.params.exceptionDetails?.exception?.description || 'exception');
    }
  });
  await send('Page.enable'); await send('Runtime.enable');
  const uniq = Date.now().toString(36);
  const email = `e2e-${uniq}@example.com`;

  // Auth guard + banner/stats on home
  await goto('/');
  let v = await evaluate(`({banner:document.querySelector('.simbar')?.textContent||document.body.innerText.slice(0,200),
    stats:[...document.querySelectorAll('.stat b')].map(e=>e.textContent),href:location.href,title:document.title,body:document.body.innerText.slice(0,300)})`);
  check('banner has no stale not-deployed text', !/not deployed|local preview/i.test(v.banner), JSON.stringify(v));
  await evaluate(`document.querySelector('.stats').scrollIntoView()`);
  await sleep(2400);
  v = await evaluate(`[...document.querySelectorAll('.stat b')].map(e=>e.textContent)`);
  check('stats reach final totals', v[0].includes('2,839') && v[1] === '58' && v[2] === '25', v.join(','));
  await goto('/app.html');
  check('auth guard redirects dashboard to login',
    await evaluate(`location.pathname.endsWith('login.html')`), await evaluate('location.href'));

  // Signup errors, then valid signup
  await goto('/signup.html');
  v = await evaluate(`(async()=>{const f=document.querySelector('#signupForm');
    f.elements.namedItem('name').value='Eve Tester';f.elements.namedItem('email').value='bad';f.elements.namedItem('mobile').value='123';
    f.elements.namedItem('password').value='secret1';f.elements.namedItem('confirm').value='secret2';f.elements.namedItem('consent').checked=true;
    f.requestSubmit();await new Promise(r=>setTimeout(r,150));
    return document.querySelector('#signupResult').textContent})()`);
  check('signup invalid email error shown', /valid email/i.test(v), v);
  v = await evaluate(`(async()=>{const f=document.querySelector('#signupForm');
    f.elements.namedItem('email').value=${JSON.stringify(email)};f.requestSubmit();
    await new Promise(r=>setTimeout(r,150));
    return document.querySelector('#signupResult').textContent})()`);
  check('signup invalid mobile error shown', /mobile/i.test(v), v);
  v = await evaluate(`(async()=>{const f=document.querySelector('#signupForm');
    f.elements.namedItem('mobile').value='+91 98765 43210';f.requestSubmit();
    await new Promise(r=>setTimeout(r,150));
    return document.querySelector('#signupResult').textContent})()`);
  check('signup password mismatch error shown', /do not match/i.test(v), v);
  await evaluate(`(()=>{const f=document.querySelector('#signupForm');
    f.elements.namedItem('confirm').value='secret1';document.querySelector('[data-type="business"]').click();f.requestSubmit()})()`);
  await sleep(1300);
  v = await evaluate(`({path:location.pathname,name:document.querySelector('#userName').textContent,
    meta:document.querySelector('#userMeta').textContent,
    notif:document.querySelector('#notifCount').textContent})`);
  check('signup lands in dashboard with own identity',
    v.path.endsWith('app.html') && v.name === 'Eve Tester' && v.meta.includes(email), JSON.stringify(v));
  check('notifications seeded once (3 unread)', v.notif === '3', v.notif);
  await evaluate(`document.querySelector('#notifBtn').click()`);
  v = await evaluate(`({count:document.querySelector('#notifCount').textContent,
    items:document.querySelectorAll('#notifFeed li').length})`);
  check('opening notifications marks read', v.count === '0' && v.items === 3, JSON.stringify(v));
  v = await evaluate(`({hidden:document.querySelector('#notifCount').hidden,
    label:document.querySelector('#notifBtn').getAttribute('aria-label'),
    banner:document.querySelector('#simbar').textContent})`);
  check('notifications badge hidden at zero, banner not stale',
    v.hidden && /0 unread/.test(v.label) && !/not deployed|local preview|preview/i.test(v.banner),
    JSON.stringify(v));
  await goto('/app.html#kyc');
  v = await evaluate(`({count:document.querySelector('#notifCount').textContent,
    items:document.querySelectorAll('#notifFeed li').length})`);
  check('refresh does not duplicate notifications', v.count === '0' && v.items === 3, JSON.stringify(v));

  // Email provider failure -> explicit labelled simulated fallback
  v = await evaluate(`(async()=>{
    const orig=window.fetch;
    window.fetch=(u,o)=>String(u).includes('/api/otp/send')
      ? Promise.resolve(new Response(JSON.stringify({ok:false,error:{message:'provider refused'}}),
          {status:502,headers:{'content-type':'application/json'}}))
      : orig(u,o);
    document.querySelector('#emAddr').value=${JSON.stringify(email)};
    document.querySelector('#emSend').click();
    await new Promise(r=>setTimeout(r,700));
    window.fetch=orig;
    return {err:document.querySelector('#emResult').textContent,
      fallback:!document.querySelector('#emFallback').hidden};
  })()`);
  check('email provider failure surfaces fallback', v.fallback && /simulated fallback/i.test(v.err), JSON.stringify(v));
  v = await evaluate(`(async()=>{document.querySelector('#emFallback').click();
    await new Promise(r=>setTimeout(r,700));
    const box=document.querySelector('#emBox').textContent;
    const code=(box.match(/\\b(\\d{6})\\b/)||[])[1];
    document.querySelector('#emOtp').value=code;
    document.querySelector('#emVerify').click();
    await new Promise(r=>setTimeout(r,700));
    return {box,next:!document.querySelector('#stage0Next').disabled,
      result:document.querySelector('#emResult').textContent};
  })()`);
  check('simulated fallback code verifies email', v.next && /verified/i.test(v.result), JSON.stringify(v));

  // KYC: sample PAN identity, bank sample, face upload fallback, liveness
  v = await evaluate(`(async()=>{document.querySelector('#stage0Next').click();
    document.querySelector('#samplePan').click();
    await new Promise(r=>setTimeout(r,1800));
    return {name:document.querySelector('#fName').value,
      pan:document.querySelector('#fPan').value};
  })()`);
  check('sample PAN uses signed-in identity', v.name === 'EVE TESTER' && v.pan.length === 10, JSON.stringify(v));
  await evaluate(`(async()=>{document.querySelector('#consent').checked=true;
    document.querySelector('#consent').dispatchEvent(new Event('change'));
    document.querySelector('#panNext').click();
    await new Promise(r=>setTimeout(r,700));
    document.querySelector('#bankSample').click();
    document.querySelector('#bankVerify').click();
    await new Promise(r=>setTimeout(r,1600));
    document.querySelector('#bankNext').click();
  })()`);
  v = await evaluate(`(async()=>{
    const c=document.createElement('canvas');c.width=800;c.height=500;
    const x=c.getContext('2d');
    for(let i=0;i<9000;i++){x.fillStyle='rgb('+[0,1,2].map(()=>Math.floor(Math.random()*255)).join(',')+')';
      x.fillRect(Math.random()*800,Math.random()*500,18,18)}
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    const dt=new DataTransfer();dt.items.add(new File([blob],'face-card.png',{type:'image/png'}));
    const input=document.querySelector('#fallbackFile');input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
    await new Promise(r=>setTimeout(r,900));
    return {next:!document.querySelector('#camNext').disabled};
  })()`);
  check('face+card upload fallback passes pixel checks', v.next);
  await evaluate(`(async()=>{document.querySelector('#camNext').click();
    await new Promise(r=>setTimeout(r,900));
    for(let i=0;i<4;i++){document.querySelector('#liveConfirm').click();
      await new Promise(r=>setTimeout(r,450))}
    document.querySelector('#kycSubmit').click();
    await new Promise(r=>setTimeout(r,900));
  })()`);
  v = await evaluate(`document.querySelector('#kycResult').textContent`);
  check('KYC verified end to end', /VERIFIED/.test(v), v);
  v = await evaluate(`({lead:document.querySelector('#overviewLead').textContent,
    cta:document.querySelector('#overviewCta').textContent,
    goto:document.querySelector('#overviewCta').dataset.goto,
    journey:[...document.querySelectorAll('#view-overview .payrow b')].map(e=>e.textContent)})`);
  check('overview banner/CTA refresh after KYC, exit last in journey',
    /Identity verified/.test(v.lead) && v.cta === 'Create mandate' && v.goto === 'payments' &&
    /6 · Revoke & exit/.test(v.journey[v.journey.length-1]), JSON.stringify(v));

  // Mandate gating + payments pipeline
  await goto('/app.html#payments');
  v = await evaluate(`({mandate:!document.querySelector('#mandateBtn').disabled,
    load:document.querySelector('#loadBtn').disabled,
    propose:document.querySelector('#proposeBtn').disabled,
    dup:document.querySelector('#dupBtn').disabled})`);
  check('mandate gating before mandate exists', v.mandate && v.load && v.propose && v.dup, JSON.stringify(v));
  await evaluate(`(async()=>{document.querySelector('#mandateBtn').click();
    await new Promise(r=>setTimeout(r,800));
    document.querySelector('#beneBtn').click();
    await new Promise(r=>setTimeout(r,800));
    document.querySelector('#loadSrc').value='other-bank';
    document.querySelector('#loadBtn').click();
    await new Promise(r=>setTimeout(r,300));
  })()`);
  v = await evaluate(`document.querySelector('#loadResult').textContent`);
  check('wrong-bank load refused', /Refused/.test(v), v);
  await evaluate(`(async()=>{document.querySelector('#loadSrc').value='own-bank';
    document.querySelector('#loadBtn').click();
    await new Promise(r=>setTimeout(r,800));
    document.querySelector('#proposeBtn').click();
    await new Promise(r=>setTimeout(r,1800));
  })()`);
  v = await evaluate(`({bal:document.querySelector('#kpiBal').textContent,
    sign:document.querySelector('#signResult').textContent,
    signEnabled:!document.querySelector('#signBtn').disabled})`);
  check('exact load + GREEN backend gates', v.bal.includes('2,839') && /GREEN/.test(v.sign) && v.signEnabled, JSON.stringify(v));
  await evaluate(`(async()=>{document.querySelector('#signBtn').click();
    await new Promise(r=>setTimeout(r,1800));
    document.querySelector('#dupBtn').click();
    await new Promise(r=>setTimeout(r,500));
    document.querySelector('#amberBtn').click();
    await new Promise(r=>setTimeout(r,500));
    document.querySelector('#blackBtn').click();
    await new Promise(r=>setTimeout(r,500));
  })()`);
  v = await evaluate(`({bal:document.querySelector('#kpiBal').textContent,
    sign:document.querySelector('#signResult').textContent,
    dup:document.querySelector('#dupResult').textContent})`);
  check('batch signed, balance debited, duplicate blocked',
    v.bal.includes('₹0') && /Signed/.test(v.sign) && /BLOCK/.test(v.dup), JSON.stringify(v));
  // Repeat refusal clicks must not duplicate audit receipts or notifications
  v = await evaluate(`(async()=>{const before=document.querySelectorAll('#ledgerBody tr').length;
    for(const id of ['#dupBtn','#amberBtn','#blackBtn','#dupBtn','#amberBtn','#blackBtn']){
      document.querySelector(id).click();await new Promise(r=>setTimeout(r,350))}
    const rows=[...document.querySelectorAll('#ledgerBody tr')].map(r=>r.textContent);
    const dupRows=rows.filter(r=>r.includes('DUPLICATE_BLOCKED')).length;
    document.querySelector('#verifyChainBtn').click();
    await new Promise(r=>setTimeout(r,600));
    const chain=document.querySelector('#chainResult').textContent;
    document.querySelector('#loadBtn').click();
    await new Promise(r=>setTimeout(r,600));
    return {before,after:rows.length,dupRows,chain,
      chainAfterLoad:document.querySelector('#chainResult').textContent,
      exitStale:document.querySelector('#exitResult').textContent};
  })()`);
  check('audit one-shot receipts do not duplicate; chain verdict clears on new entry',
    v.after === v.before && v.dupRows === 1 && /hashes recomputed/.test(v.chain) &&
    v.chainAfterLoad === '', JSON.stringify(v));

  // Merchant totals + early release
  await goto('/app.html#merchant');
  await evaluate(`(async()=>{const click=async(id,ms=1400)=>{document.querySelector(id).click();
      await new Promise(r=>setTimeout(r,ms))};
    await click('#mOnboard');await click('#mTxns');await click('#mDup',700);
    await click('#mDispute');await click('#mSettleWrong',700);await click('#mSettle');
    await click('#mFreeze');
  })()`);
  v = await evaluate(`({receipts:document.querySelector('#mReceipts').textContent,
    avail:document.querySelector('#mAvail').textContent,
    quar:document.querySelector('#mQuar').textContent,
    release:document.querySelector('#mRelease').disabled,r1:document.querySelector('#mResult1').textContent,r2:document.querySelector('#mResult2').textContent,r3:document.querySelector('#mResult3').textContent,tag:document.querySelector('#merchTag').textContent,onb:document.querySelector('#mOnboard').disabled,ss:(sessionStorage.getItem('lifafa_state_v1')||'').slice(0,400),href:location.href})`);
  check('merchant totals reconcile (gross incl. quarantine)',
    v.receipts.includes('50,589') && v.avail.includes('₹0') && v.quar.includes('48,000') && v.release,
    JSON.stringify(v));
  await evaluate(`(async()=>{document.querySelector('#mReleaseEarly').click();
    await new Promise(r=>setTimeout(r,800))})()`);
  v = await evaluate(`({msg:document.querySelector('#mResult3').textContent,
    quar:document.querySelector('#mQuar').textContent})`);
  check('merchant early release refused, quarantine intact',
    /Early release refused/.test(v.msg) && v.quar.includes('48,000'), JSON.stringify(v));
  await evaluate(`(async()=>{document.querySelector('#mClock').click();
    await new Promise(r=>setTimeout(r,800));
    document.querySelector('#mRelease').click();
    await new Promise(r=>setTimeout(r,800));
    document.querySelector('#mSettle').click();
    await new Promise(r=>setTimeout(r,800));
  })()`);
  v = await evaluate(`({avail:document.querySelector('#mAvail').textContent,
    quar:document.querySelector('#mQuar').textContent,
    msg:document.querySelector('#mResult3').textContent})`);
  check('cooldown + review release, then settle',
    v.avail.includes('₹0') && v.quar.includes('₹0') && /Settled/.test(v.msg), JSON.stringify(v));
  v = await evaluate(`({cap:document.querySelector('#mReceiptsSub').textContent,
    availSub:document.querySelector('#mAvailSub').textContent,
    quarSub:document.querySelector('#mQuarSub').textContent,
    dispute:document.querySelector('#mResult2').textContent,
    onboard:document.querySelector('#mOnboardCopy').textContent})`);
  check('merchant captions/copy track state, dispute message not stale',
    /Gross/.test(v.cap) && /Settled so far/.test(v.availSub) &&
    /Available now ₹0/.test(v.dispute) && /onboarded/.test(v.onboard), JSON.stringify(v));

  // Settings validation
  await goto('/app.html#settings');
  v = await evaluate(`(async()=>{document.querySelector('#setName').value='123';
    document.querySelector('#setEmail').value='bad';
    document.querySelector('#setSave').click();
    await new Promise(r=>setTimeout(r,200));
    const a=document.querySelector('#setResult').textContent;
    document.querySelector('#setName').value='Eve Tester';
    document.querySelector('#setSave').click();
    await new Promise(r=>setTimeout(r,200));
    const b=document.querySelector('#setResult').textContent;
    document.querySelector('#setCap').value='50';
    document.querySelector('#capSave').click();
    await new Promise(r=>setTimeout(r,200));
    const c=document.querySelector('#capResult').textContent;
    document.querySelector('#setCap').value='5000';
    document.querySelector('#capSave').click();
    await new Promise(r=>setTimeout(r,500));
    const d=document.querySelector('#capResult').textContent;
    return {a,b,c,d};
  })()`);
  check('settings validation rejects bad name/email/cap, accepts valid cap',
    /valid display name/.test(v.a) && /valid email/.test(v.b) &&
    /minimum/.test(v.c) && /5,000/.test(v.d), JSON.stringify(v));

  // Responsive: no horizontal overflow at phone width
  await send('Emulation.setDeviceMetricsOverride',
    { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  for (const path of ['/', '/signup.html', '/app.html#kyc', '/app.html#merchant']) {
    await goto(path);
    v = await evaluate(`({w:innerWidth,sw:document.documentElement.scrollWidth})`);
    check(`responsive no overflow ${path}`, v.sw <= v.w + 1, JSON.stringify(v));
  }
  check('no uncaught page exceptions', exceptions.length === 0, exceptions.join(' | '));
  console.log(`\nBROWSER PIPELINE PASS (${checks} checks) base=${BASE} identity=${email}`);
} finally {
  try { ws?.close(); } catch { /* noop */ }
  chrome.kill('SIGTERM');
}
