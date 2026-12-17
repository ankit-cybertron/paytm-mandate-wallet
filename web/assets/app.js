// Paytm Lifafa — Mandate Wallet dashboard. Real /api/* integration endpoints are
// primary when they answer (sandbox-live); otherwise labelled simulated models run.
// Email OTP goes through POST /api/otp/send (Resend when configured, code only in the real inbox);
// No mobile/SMS verification in this flow. KYC images stay in browser memory.
(()=>{
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Auth guard: dashboard requires the simulated sign-in/signup/demo session.
// Identity also scopes backend state, so one account never inherits another's
// KYC, balance, mandate or merchant buckets.
const ACCOUNT_EMAIL=(localStorage.getItem('mw_user')||'').trim().toLowerCase();
if(localStorage.getItem('mw_session')!=='1'||!ACCOUNT_EMAIL){
  location.replace('login.html?next=app.html'+(location.hash||''));
  return; // redirecting to sign in; halt without an uncaught exception
}
const SHARED_OWNER={'spouse@lifafa.in':'demo@lifafa.in'};
const OWNER_EMAIL=SHARED_OWNER[ACCOUNT_EMAIL]||ACCOUNT_EMAIL;
const DEMO_EMAILS=new Set(['demo@lifafa.in','spouse@lifafa.in','merchant@lifafa.in','business@lifafa.in','admin@lifafa.in','viewer@lifafa.in','operator@lifafa.in']);
const DEMO_KYC_PRESET=DEMO_EMAILS.has(ACCOUNT_EMAIL);
function householdFor(email){email=SHARED_OWNER[email]||email;let h=0;for(const c of email)h=((h*31)+c.charCodeAt(0))>>>0;
  return 'household-'+h.toString(36)+'-'+email.replace(/[^a-z0-9]+/g,'-').slice(0,28)}
const S={api:false,seq:0,household:householdFor(ACCOUNT_EMAIL),accountEmail:ACCOUNT_EMAIL,
  balance:0,kyc:false,mandate:false,cap:6000,pendingTotal:0,pendingText:'',pendingIds:[],
  emailVerified:false,verifiedEmail:'',panOk:false,bankOk:false,faceOk:false,liveOk:false,
  ledger:[],lastHash:'GENESIS',notifs:[],notifUnread:0,notifSeeded:false,
  merchant:{onboarded:false,receipts:0,avail:0,quar:0,disp:0,settledTotal:0,txns:false,disputed:false,settled:false,frozen:false,clockAdvanced:false,earlyTried:false},
  signed:false,kycStage:0,liveIdx:0,email:'',frameChecks:null,receiptKeys:[]};
const STORE_KEY='lifafa_state_v1';
function saveState(){try{sessionStorage.setItem(STORE_KEY,JSON.stringify({
  owner:OWNER_EMAIL,balance:S.balance,kyc:S.kyc,mandate:S.mandate,cap:S.cap,
  pendingTotal:S.pendingTotal,pendingText:S.pendingText,pendingIds:S.pendingIds,
  emailVerified:S.emailVerified,verifiedEmail:S.verifiedEmail,panOk:S.panOk,
  bankOk:S.bankOk,faceOk:S.faceOk,liveOk:S.liveOk,ledger:S.ledger,lastHash:S.lastHash,
  merchant:S.merchant,signed:S.signed,kycStage:S.kycStage,liveIdx:S.liveIdx,receiptKeys:S.receiptKeys,
  notifs:S.notifs.slice(0,30),notifUnread:S.notifUnread,notifSeeded:S.notifSeeded,
  email:$('#emAddr')?$('#emAddr').value.trim():S.email,
  name:$('#fName')?$('#fName').value:'',dob:$('#fDob')?$('#fDob').value:'',
  panLast4:$('#fPan')&&$('#fPan').value.trim()?$('#fPan').value.trim().slice(-4):(S.panLast4||''),
  bankLast4:$('#bankAcct')&&$('#bankAcct').value.replace(/\D/g,'')?$('#bankAcct').value.replace(/\D/g,'').slice(-4):(S.bankLast4||''),
  bankIfsc:$('#bankIfsc')?$('#bankIfsc').value:'',bankName:$('#bankName')?$('#bankName').value:'',
  consent:$('#consent')?$('#consent').checked:false,frameChecks:S.frameChecks||null}))}catch(e){}}
function clearState(){try{sessionStorage.removeItem(STORE_KEY)}catch(e){}}
addEventListener('pagehide',saveState);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveState()});
function clearResult(sel){const r=$(sel);if(r){r.className='result';r.textContent=''}}
function clearResults(sels){sels.forEach(clearResult)}
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),3400)}
function show(sel,msg,cls='ok'){const r=$(sel);if(r){r.className='result show '+cls;r.textContent=msg}}
function prefOn(name){const v=localStorage.getItem('mw_pref_'+name);return v===null?true:v==='1'}
function notify(title,body,cls='c'){const t=(title+' '+body).toLowerCase();
  if(t.includes('amber')&&!prefOn('notifAmber'))return;
  if(t.includes('quarantine')&&!prefOn('notifQuar'))return;
  if((t.includes('batch signed')||t.includes('green batch'))&&!prefOn('notifGreen'))return;
  if(S.notifs.some(n=>n.title===title&&n.body===body))return;
  S.notifs.unshift({title,body,cls});S.notifs=S.notifs.slice(0,30);S.notifUnread++;
  renderNotifs();saveState()}
function renderNotifs(){const c=$('#notifCount');
  if(c){c.textContent=S.notifUnread>9?'9+':S.notifUnread;c.hidden=S.notifUnread<=0}
  const nb=$('#notifBtn');if(nb)nb.setAttribute('aria-label',
    'Notifications, '+S.notifUnread+' unread');
  const f=$('#notifFeed');if(f)f.innerHTML=S.notifs.map(n=>`<li><span class="dot ${esc(n.cls)}"></span><span><b>${esc(n.title)}</b> ${esc(n.body)}</span></li>`).join('')||'<li>No notifications.</li>'}
async function sha256(str){try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch(e){let h=0;for(const c of str)h=(h*31+c.charCodeAt(0))>>>0;return 'fallback-'+h.toString(16)}}
async function receipt(event,detail,amount,opts={}){
  // One-shot demo events (refusals, verifications) must not duplicate in the
  // audit ledger on repeat clicks or refresh-restore replays.
  const key=opts.once||null;
  if(key&&S.receiptKeys.includes(key))return null;
  if(key)S.receiptKeys.push(key);
  const ts=Date.now();
  const hash=await sha256(S.lastHash+'|'+event+'|'+detail+'|'+amount+'|'+ts);
  S.ledger.push({n:S.ledger.length+1,event,detail,amount,hash,prev:S.lastHash,ts});
  S.lastHash=hash;clearResult('#chainResult');renderLedger();syncKpis();saveState();return hash}
function renderLedger(){$('#ledgerBody').innerHTML=S.ledger.length?S.ledger.map(r=>`<tr><td>${r.n}</td><td><b>${esc(r.event)}</b></td><td>${esc(r.detail)}</td><td>${r.amount?inr(r.amount):'—'}</td><td><code>${esc(r.hash.slice(0,20))}…</code></td></tr>`).join(''):'<tr><td colspan="5" style="color:var(--mut)">No events yet.</td></tr>'}
function feed(msg,cls='c'){if([...$('#feed').children].some(li=>li.textContent.replace(/\s+/g,' ').trim()===msg.replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim()))return;
  const li=document.createElement('li');li.innerHTML=`<span class="dot ${cls}"></span><span>${msg}</span>`;$('#feed').prepend(li)}
function syncKpis(){$('#kpiBal').textContent=inr(S.balance);$('#kpiKyc').textContent=S.kyc?'Verified':'Pending';
  $('#kpiMandate').textContent=S.mandate?'Active':'Not created';$('#kpiReceipts').textContent=S.ledger.length;
  const sub=$('#kpiMandateSub');if(sub)sub.textContent='3 named payees · '+inr(S.cap)+' cap';
  const capText=$('#mandateCapText');if(capText)capText.textContent=inr(S.cap);
  const tag=$('#sideKyc');tag.textContent=S.kyc?'KYC VERIFIED':'KYC PENDING';tag.className='tag '+(S.kyc?'g':'a');
  $('#payStateTag').textContent=S.kyc?(S.mandate?'MANDATE ACTIVE':'KYC VERIFIED'):'KYC REQUIRED';
  $('#payStateTag').className='tag '+(S.kyc?'g':'n');
  $('#mReceipts').textContent=inr(S.merchant.receipts);$('#mAvail').textContent=inr(S.merchant.avail);
  $('#mQuar').textContent=inr(S.merchant.quar);$('#mDisp').textContent=S.merchant.disp;
  const mt=$('#merchTag');if(mt){mt.textContent=!S.merchant.onboarded?'NOT ONBOARDED':S.merchant.frozen?'QUARANTINE ACTIVE':'ONBOARDED · BANK LOCKED';
    mt.className='tag '+(!S.merchant.onboarded?'n':S.merchant.frozen?'a':'g')}
  const lead=$('#overviewLead'),cta=$('#overviewCta');
  if(lead&&cta){
    if(!S.kyc){lead.textContent='Complete identity verification to unlock loading. Every rupee stays capped to named payees; merchant money stays locked until settlement rules pass.';
      cta.textContent='Complete KYC';cta.dataset.goto='kyc'}
    else if(!S.mandate){lead.textContent='Identity verified. Create the mandate next: named payees and hard caps gate every load and payment.';
      cta.textContent='Create mandate';cta.dataset.goto='payments'}
    else if(S.balance<=0&&!S.signed){lead.textContent='Mandate active. Load the exact amount from your own verified bank, then run the AI proposal through the gates.';
      cta.textContent='Load purse';cta.dataset.goto='payments'}
    else{lead.textContent='Mandate active and purse funded. Review gated batches, merchant settlement and the hash-chained audit ledger — or revoke and exit to your own bank.';
      cta.textContent='Review payments';cta.dataset.goto='payments'}}
  const m=S.merchant,capSub=(id,t)=>{const e=$(id);if(e)e.textContent=t};
  capSub('#mReceiptsSub',!m.txns?'Demo set: ₹850 + ₹1,240 + ₹499'
    :m.quar>0?'Gross, incl. '+inr(m.quar)+' quarantined'
    :m.disputed?'Gross, before the ₹499 dispute refund':'Gross recorded receipts');
  capSub('#mAvailSub',m.settledTotal>0?'Settled so far '+inr(m.settledTotal)+' · own bank only':'Own verified bank only');
  capSub('#mQuarSub',m.frozen?(m.clockAdvanced?'Cooldown elapsed · review to release':'24h cooldown running · early release refused'):'24h cooldown + review');
  capSub('#mDispSub',m.disputed?'₹499 provisional credit issued':'Provisional credit to user');
  capSub('#mOnboardCopy',m.onboarded?'Kirana demo store onboarded. Merchant KYC verified; settlement bank locked to merchant-own-bank.'
    :'Kirana demo store. Onboarding verifies merchant KYC and locks the settlement bank before any receipt can settle.');
  syncGates()}
function syncGates(){const payReady=S.kyc&&S.mandate;
  const can=p=>typeof canDo!=='function'||canDo(p);
  const set=(id,on)=>{const el=$(id);if(el)el.disabled=!on};
  set('#mandateBtn',S.kyc&&!S.mandate&&can('mandate:write'));set('#beneBtn',payReady&&can('beneficiary:write'));
  set('#loadBtn',payReady&&can('purse:load'));set('#proposeBtn',payReady&&can('bill:propose'));
  set('#signBtn',payReady&&can('batch:sign')&&S.pendingTotal>0&&S.balance>=S.pendingTotal);
  set('#dupBtn',payReady&&can('bill:propose')&&S.signed);set('#amberBtn',payReady&&can('bill:propose'));set('#blackBtn',payReady&&can('bill:propose'));
  set('#revokeBtn',S.mandate&&can('mandate:revoke'));set('#exitBtn',S.kyc&&can('purse:exit')&&(S.balance>0||S.mandate));
  const merchWrite=typeof canDo!=='function'||canDo('merchant:write');
  set('#mOnboard',merchWrite&&!S.merchant.onboarded);set('#mTxns',merchWrite&&S.merchant.onboarded&&!S.merchant.txns);
  set('#mDup',merchWrite&&S.merchant.txns);set('#mDispute',S.merchant.txns&&!S.merchant.disputed);
  set('#mSettleWrong',merchWrite&&S.merchant.onboarded);set('#mSettle',(typeof canDo!=='function'||canDo('merchant:settle'))&&S.merchant.onboarded&&S.merchant.avail>0);
  set('#mFreeze',merchWrite&&S.merchant.onboarded&&!S.merchant.frozen);
  set('#mReleaseEarly',S.merchant.frozen&&!S.merchant.clockAdvanced);
  set('#mClock',S.merchant.frozen&&!S.merchant.clockAdvanced);
  set('#mRelease',S.merchant.frozen&&S.merchant.clockAdvanced)}
/* ---------- navigation ---------- */
const TITLES={overview:['Home','Your money, your bills and the shop side, in one place.'],kyc:['Verify you (KYC)','Email, PAN, bank and face check. Demo accounts are already verified.'],payments:['Pay bills','Choose who can be paid, add the exact amount, approve.'],merchant:['Shop / merchant','Money received, settle to bank, suspicious money held for a check.'],audit:['Records (proof)','A tamper-proof record of every payment.'],settings:['Settings','Profile, notifications, limits, devices.'],help:['Help','Simple guides for every step.']};
function goto(v){const np=$('#notifPanel');if(np&&!np.hidden){np.hidden=true;
    $('#notifBtn').setAttribute('aria-expanded','false')}
  $$('#sideNav button').forEach(b=>b.classList.toggle('on',b.dataset.view===v));
  $$('.view').forEach(x=>x.classList.toggle('on',x.id==='view-'+v));
  $('#topTitle').textContent=TITLES[v][0];$('#topSub').textContent=TITLES[v][1];
  history.replaceState(null,'','#'+v);window.scrollTo({top:0,behavior:'smooth'});
  $$('.bar i').forEach(b=>b.style.height=b.dataset.h+'%')}
$$('#sideNav button').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.view)));
$$('[data-goto]').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.goto)));
$('#globalSearch').addEventListener('keydown',e=>{if(e.key!=='Enter')return;const q=e.target.value.toLowerCase();
  const map=[['kyc','kyc'],['otp','kyc'],['face','kyc'],['pan','kyc'],['merchant','merchant'],['settle','merchant'],['audit','audit'],['ledger','audit'],['pay','payments'],['mandate','payments'],['setting','settings'],['help','help']];
  const hit=map.find(([k])=>q.includes(k));goto(hit?hit[1]:'overview');toast(hit?'Opened '+TITLES[hit[1]][0]:'No match — showing Overview')});
$('#notifBtn').addEventListener('click',()=>{const p=$('#notifPanel');p.hidden=!p.hidden;
  $('#notifBtn').setAttribute('aria-expanded',String(!p.hidden));
  if(!p.hidden){S.notifUnread=0;renderNotifs();saveState()}});
$('#notifClear').addEventListener('click',()=>{S.notifs=[];S.notifUnread=0;renderNotifs();saveState();toast('Notifications cleared')});
/* ---------- backend API ---------- */
const ext=(path,body)=>window.LifafaAPI?LifafaAPI.post(path,body):Promise.resolve(null);
const apiOk=r=>!!(r&&r.ok&&(!r.data||(r.data.ok!==false&&!r.data.error)));
const apiErr=r=>(r&&r.data&&((r.data.error&&r.data.error.message)||r.data.error||r.data.message))||(r&&r.status>=400?'HTTP '+r.status:'rejected by server');
const explicitFail=r=>!!(r&&r.data&&(r.data.ok===false||r.data.verified===false));
async function probe(){
  let st=null;
  if(window.LifafaAPI)st=await LifafaAPI.renderInto($('#integrationsStatus'),true);
  if(st&&st.source==='api'){S.api=true;S.intg=st;
    const live=st.integrations.filter(i=>i.mode==='sandbox').length;
    applyIntegrationLabels(st);
    setApi(true,`Integrations: ${live}/${st.integrations.length} sandbox live`,
      '/api/integrations/status OK — sandbox-live integrations call the provider, simulated ones run the labelled local model');
    return}
  if(location.protocol!=='file:'){
    try{const r=await fetch('/api/health');const j=await r.json();S.api=!!(r.ok&&j.ok)}catch(e){S.api=false}}
  setApi(S.api);
  const bar=$('#simbar');if(bar&&!S.api)bar.textContent='Paytm Lifafa dashboard · Labelled simulated model (no backend here) · No real money moves';
  const et=$('#emModeTag');if(et&&!S.emailLive){et.textContent='SIMULATED INBOX';et.className='tag a'}}
function applyIntegrationLabels(st){
  const live=st.integrations.filter(i=>i.mode==='sandbox').length;
  const bar=$('#simbar');if(bar)bar.textContent='Paytm Lifafa dashboard · Integrations '+live+'/'+st.integrations.length+' sandbox-live, rest labelled simulated · No real money moves';
  const by={};st.integrations.forEach(i=>by[i.id]=i.mode);
  S.emailLive=by.email==='sandbox';
  const em=$('#emSend');if(em)em.textContent=S.emailLive?'Send email code via Resend':'Send email code (simulated)';
  const et=$('#emModeTag');if(et){et.textContent=S.emailLive?'RESEND LIVE':'SIMULATED INBOX';et.className='tag '+(S.emailLive?'g':'a')}
  const kl=$('#kycLead');if(kl)kl.textContent='Email code, PAN document, bank penny-drop model, then face verification holding the card beside your face — the Google-style pattern. '+(S.emailLive?'The email code is sent for real via Resend: open that inbox and enter it here, no code is shown on this page.':'Email runs in the labelled simulated inbox until Resend keys are configured; no real email is sent.')+' Images never leave this device.';
  const eb=$('#emBox');if(eb&&!S.emailSent)eb.innerHTML=S.emailLive
    ?'<b>Resend live.</b> The code is emailed to the address above — check that inbox (and spam). No code is shown on this page.'
    :'Simulated inbox: no code yet. (Resend keys not configured.)';
}
function setApi(on,pill,info){const p=$('#backendPill');
  p.textContent=pill||(on?'Backend: connected (/api)':'Backend: simulated (labelled)');
  p.className='tag '+(on?'g':'a');
  $('#apiInfo').textContent=info||(on?'/api/health OK — API primary':'No /api/* here — labelled simulated model runs the same gates');
  $('#apiTag').textContent=on?'CONNECTED':'SIMULATED';$('#apiTag').className='tag '+(on?'g':'a')}
async function api(path,payload){if(!S.api)return null;
  try{const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'saas-'+(++S.seq)+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)+'-'+path,...(S.token?{Authorization:'Bearer '+S.token}:{})},
    body:JSON.stringify({household_id:S.household,...payload})});return await r.json().catch(()=>null)}
  catch(e){S.api=false;setApi(false);toast('Backend dropped — labelled simulated model continues');return null}}
/* ---------- Email OTP (Resend) ---------- */
function makeOtp(){return String(Math.floor(100000+Math.random()*900000))}
function otpFlow(cfg){const st={code:null,expiry:0,attempts:0,resendAt:0,timer:null};
  cfg.sendBtn.addEventListener('click',async()=>{
    if(!cfg.validate())return;
    st.remote=false;st.mode='simulated';
    let remote=null;
    if(cfg.remoteSend){cfg.sendBtn.disabled=true;
      try{remote=await cfg.remoteSend()}catch(e){remote=null}
      cfg.sendBtn.disabled=false}
    if(remote&&remote.error)return show(cfg.result,remote.error,'bad');
    if(remote){st.mode=remote.mode||'live';st.remote=!remote.localOnly;st.challengeId=remote.challengeId||null;
      st.code=remote.code||'__remote__';
      cfg.inbox.innerHTML=remote.inboxHtml||(remote.code?cfg.message(remote.code,st.mode)
        :cfg.sentMessage(remote))}
    else{st.mode='simulated';st.code=makeOtp();cfg.inbox.innerHTML=cfg.message(st.code,'simulated')}
    clearResult(cfg.result);
    if(cfg.onSent)cfg.onSent(st);
    st.expiry=Date.now()+5*60*1000;st.attempts=0;st.resendAt=Date.now()+30*1000;
    cfg.verifyBtn.disabled=false;
    if(cfg.resendBtn){cfg.resendBtn.disabled=true;setTimeout(()=>cfg.resendBtn.disabled=false,30000)}
    clearInterval(st.timer);st.timer=setInterval(()=>{const left=Math.max(0,st.expiry-Date.now());
      cfg.hint.textContent=`Expires in ${Math.floor(left/60000)}:${String(Math.floor(left%60000/1000)).padStart(2,'0')} · attempts used ${st.attempts}/3`;
      if(left<=0){clearInterval(st.timer);cfg.hint.textContent='Code expired — resend a new one.'}},500);
    toast(cfg.sentToast)});
  if(cfg.resendBtn)cfg.resendBtn.addEventListener('click',()=>cfg.sendBtn.click());
  cfg.verifyBtn.addEventListener('click',async()=>{
    if(!st.code)return show(cfg.result,'Send a code first.','warn');
    if(Date.now()>st.expiry)return show(cfg.result,'Code expired. Resend and try again.','bad');
    if(st.attempts>=3)return show(cfg.result,'Too many attempts. Resend a new code.','bad');
    if(st.remote&&cfg.remoteVerify){const verdict=await cfg.remoteVerify(cfg.input.value.trim(),st);
      if(verdict!==true){st.attempts++;return show(cfg.result,
        (typeof verdict==='string'?verdict:'Incorrect code.')+` ${3-st.attempts} attempt(s) left.`,'bad')}}
    else if(cfg.input.value.trim()!==st.code){st.attempts++;return show(cfg.result,`Incorrect code. ${3-st.attempts} attempt(s) left.`,'bad')}
    clearInterval(st.timer);cfg.hint.textContent='Verified.';await cfg.onVerified(st)});
  return st}
otpFlow({sendBtn:$('#emSend'),resendBtn:$('#emResend'),verifyBtn:$('#emVerify'),input:$('#emOtp'),inbox:$('#emBox'),
  hint:$('#emOtpHint'),result:'#emResult',sentToast:'Email code requested',
  onSent(st){S.emailSent=true;S.emailMode=st.mode;$('#emFallback').hidden=st.mode==='live';toast(st.mode==='live'?'Code emailed via Resend — check that inbox':'Simulated email code shown in the labelled panel')},
  validate(){const ok=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('#emAddr').value.trim());
    if(!ok)show('#emResult','Enter a valid email address.','bad');return ok},
  message:(code,mode)=>`<b>Simulated inbox · Paytm Lifafa</b><br>Your demo email code is <b style="font-size:20px;letter-spacing:3px">${code}</b>. Valid 5 minutes. (${mode==='simulated-fallback'?'Explicit fallback after Resend delivery failed — no real email sent for this code.':'No real email sent — Resend not configured.'})`,
  sentMessage:r=>`<b>Code sent via Resend</b> to ${r.destinationMasked||'your email'}.<br>Open that inbox (check spam too) and enter the 6-digit code below. It expires in 5 minutes and is never shown on this page.`,
  async remoteSend(){const email=$('#emAddr').value.trim().toLowerCase();
    if(S.emailFallbackOnce){S.emailFallbackOnce=false;
      return{mode:'simulated-fallback',localOnly:true,code:makeOtp()}}
    const r=await ext('/api/otp/send',{email,destination:email,channel:'email',household_id:S.household});
    if(!r)return null; // endpoint absent -> labelled simulated inbox
    if(!apiOk(r)){$('#emFallback').hidden=false;
      return{error:'Email OTP send failed ('+apiErr(r)+'). With the Resend test sender (onboarding@resend.dev) mail only delivers to the Resend account owner email until a domain is verified. Use the owner email, or explicitly choose the labelled simulated fallback below.'}}
    const d=(r.data&&r.data.data)||r.data||{};
    if(d.simulated||d.mode==='simulated'){
      return d.demo_otp?{mode:'simulated',challengeId:d.challenge_id,code:String(d.demo_otp)}
        :{mode:'simulated',localOnly:true,code:makeOtp()}}
    return{mode:'live',challengeId:d.challenge_id,provider:d.provider||'resend',destinationMasked:d.destination_masked}},
  async remoteVerify(code,st){const email=$('#emAddr').value.trim().toLowerCase();
    const r=await ext('/api/otp/verify',{email,destination:email,challenge_id:st.challengeId,code,channel:'email',household_id:S.household});
    if(!r)return code===st.code?true:'Incorrect code.';
    return apiOk(r)?true:('Email code rejected: '+apiErr(r)+'.')},
  async onVerified(st){S.emailVerified=true;S.verifiedEmail=$('#emAddr').value.trim().toLowerCase();$('#emFallback').hidden=true;
    show('#emResult',st&&st.mode==='live'?'✓ Email verified via Resend OTP.':'✓ Email verified (simulated).');
    await receipt('EMAIL_VERIFIED','Email code verified · '+(st&&st.mode==='live'?'Resend':'simulated inbox'),0,{once:'EMAIL_VERIFIED'});checkStage0()}});
$('#emFallback').addEventListener('click',()=>{S.emailFallbackOnce=true;$('#emSend').click()});
function checkStage0(){$('#stage0Next').disabled=!S.emailVerified;
  if(S.emailVerified&&!S.kyc&&S.kycStage===0)$('#kycStateTag').textContent='EMAIL VERIFIED';saveState()}
$('#stage0Next').addEventListener('click',()=>kycStage(1));
function kycStage(n){S.kycStage=n;$$('.kstage').forEach(s=>s.classList.toggle('on',+s.dataset.stage===n));
  $$('#kycSteps .step').forEach(s=>{const i=+s.dataset.ks;s.classList.toggle('on',i===n);s.classList.toggle('done',i<n)});
  if(n===5)renderReview();saveState()}
/* ---------- PAN ---------- */
const panDrop=$('#panDrop'),panFile=$('#panFile');
panDrop.addEventListener('click',()=>panFile.click());
panDrop.addEventListener('dragover',e=>{e.preventDefault();panDrop.style.borderColor='var(--blue)'});
panDrop.addEventListener('dragleave',()=>panDrop.style.borderColor='');
panDrop.addEventListener('drop',e=>{e.preventDefault();panDrop.style.borderColor='';handlePan(e.dataTransfer.files[0])});
panFile.addEventListener('change',()=>handlePan(panFile.files[0]));
function handlePan(file){if(!file)return;
  if(file.size>5*1024*1024)return toast('File too large — max 5 MB');
  if(!/image\/|pdf/.test(file.type))return toast('Upload JPG, PNG or PDF');
  $('#docPrev').classList.add('show');$('#panName').textContent=file.name+' · '+Math.round(file.size/1024)+' KB';
  if(file.type.startsWith('image/')){const url=URL.createObjectURL(file);const img=$('#panImg');img.src=url;
    img.onload=()=>{$('#ocrStatus').textContent=`Image ${img.naturalWidth}×${img.naturalHeight}px · extracting (simulated)…`;runOcr()}}
  else{$('#panImg').removeAttribute('src');runOcr()}}
function runOcr(){let p=0;const bar=$('#ocrBar');const t=setInterval(()=>{p+=20;bar.style.width=p+'%';
  if(p>=100){clearInterval(t);$('#ocrStatus').textContent='Extraction complete (simulated OCR) — check and edit details.';
    if(!$('#fName').value)$('#fName').value=(localStorage.getItem('mw_name')||'ANKIT KUMAR TIWARI').toUpperCase();
    if(!$('#fPan').value)$('#fPan').value='ABCPE1234F';
    if(!$('#fDob').value)$('#fDob').value='2004-05-14';validatePan()}},260)}
$('#samplePan').addEventListener('click',()=>{const c=document.createElement('canvas');c.width=640;c.height=400;const x=c.getContext('2d');
  x.fillStyle='#eaf3fd';x.fillRect(0,0,640,400);x.fillStyle='#0a2350';x.fillRect(0,0,640,74);
  x.fillStyle='#fff';x.font='bold 26px sans-serif';x.fillText('INCOME TAX DEPARTMENT · SAMPLE',26,47);
  x.fillStyle='#0b1526';x.font='bold 30px monospace';x.fillText('ABCPE1234F',26,150);
  x.font='24px sans-serif';x.fillText((localStorage.getItem('mw_name')||'ANKIT KUMAR TIWARI').toUpperCase().slice(0,28),26,205);x.fillText('DOB 14/05/2004',26,250);
  x.fillStyle='#b42318';x.font='bold 22px sans-serif';x.fillText('SAMPLE — SIMULATED',26,330);
  $('#panImg').src=c.toDataURL();$('#docPrev').classList.add('show');$('#panName').textContent='sample-pan.png · generated locally';runOcr()});
function validatePan(){const name=$('#fName').value.trim(),pan=$('#fPan').value.trim().toUpperCase(),dob=$('#fDob').value;
  const panOk=/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan);
  $('#hPan').textContent=panOk?`Valid PAN format · holder type “${pan[3]}” (${pan[3]==='P'?'individual':'other'}).`:'Format: 5 letters, 4 digits, 1 letter.';
  $('#hPan').className='hint '+(panOk?'ok':'err');
  let ageOk=false;if(dob){const age=(Date.now()-new Date(dob))/31557600000;ageOk=age>=18;
    $('#hDob').textContent=ageOk?`Age ${Math.floor(age)} · 18+ confirmed.`:'Must be 18 or older.';$('#hDob').className='hint '+(ageOk?'ok':'err')}
  S.panOk=name.length>=3&&panOk&&ageOk;
  $('#panNext').disabled=!(S.panOk&&$('#consent').checked);saveState()}
['fName','fPan','fDob'].forEach(id=>$('#'+id).addEventListener('input',validatePan));
$('#consent').addEventListener('change',validatePan);
$('#panNext').addEventListener('click',async()=>{
  const r=await ext('/api/kyc/pan',{name:$('#fName').value.trim(),
    pan:$('#fPan').value.trim().toUpperCase(),dob:$('#fDob').value,household_id:S.household});
  if(explicitFail(r)){toast('PAN verification rejected by /api/kyc/pan: '+apiErr(r));
    $('#hPan').textContent='Rejected by PAN verification: '+apiErr(r);$('#hPan').className='hint err';return}
  const mode=r&&apiOk(r)?'verified via /api/kyc/pan (sandbox)'
    :r?'local checks passed · PAN endpoint returned '+apiErr(r)+' (labelled)'
    :'PAN format + 18+ validated · extraction simulated';
  await receipt('PAN_SUBMITTED',mode,0,{once:'PAN_SUBMITTED'});
  toast(r&&apiOk(r)?'PAN verified (sandbox)':'PAN accepted — simulated mode, labelled in ledger');
  kycStage(2)});
/* ---------- bank penny-drop model ---------- */
$('#bankSample').addEventListener('click',()=>{$('#bankAcct').value='50100234567890';$('#bankIfsc').value='HDFC0001234';
  $('#bankName').value=$('#fName').value||(localStorage.getItem('mw_name')||'ANKIT KUMAR TIWARI').toUpperCase();validateBank()});
function validateBank(){const acct=$('#bankAcct').value.replace(/\D/g,''),ifsc=$('#bankIfsc').value.trim().toUpperCase();
  const aOk=/^\d{9,18}$/.test(acct),iOk=/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
  $('#hAcct').textContent=aOk?'Account format valid.':'9–18 digits required.';$('#hAcct').className='hint '+(aOk?'ok':'err');
  $('#hIfsc').textContent=iOk?'IFSC format valid · bank code '+ifsc.slice(0,4)+'.':'Format: 4 letters, 0, 6 alphanumeric.';
  $('#hIfsc').className='hint '+(iOk?'ok':'err');return aOk&&iOk}
['bankAcct','bankIfsc'].forEach(id=>$('#'+id).addEventListener('input',validateBank));
function nameScore(a,b){a=a.toUpperCase().replace(/[^A-Z ]/g,'').split(/\s+/);b=b.toUpperCase().replace(/[^A-Z ]/g,'').split(/\s+/);
  const hit=a.filter(w=>b.includes(w)).length;return Math.round(hit/Math.max(a.length,b.length,1)*100)}
$('#bankVerify').addEventListener('click',async()=>{if(!validateBank())return show('#bankResult','Fix account / IFSC format first.','bad');
  show('#bankResult','Penny-drop in progress (₹1 credit + reversal)…','info');
  const finish=async(score,mode)=>{if(score<60)return show('#bankResult',`Name match ${score}% — too low. Bank name must match PAN.`,'bad');
    S.bankOk=true;$('#bankNext').disabled=false;
    $$('#bankChecks li').forEach(li=>{li.classList.add('done');li.querySelector('.ci').textContent='✓'});
    show('#bankResult',`✓ Penny-drop verified (${mode}). Name match ${score}%. This is now your locked own bank for loads and exits.`);
    await receipt('BANK_VERIFIED','Penny-drop · '+mode+' · name match '+score+'%',0,{once:'BANK_VERIFIED'});saveState()};
  const r=await ext('/api/bank/pennydrop',{account_number:$('#bankAcct').value.replace(/\D/g,''),
    ifsc:$('#bankIfsc').value.trim().toUpperCase(),name:$('#bankName').value.trim(),household_id:S.household});
  if(explicitFail(r))return show('#bankResult','✕ Penny-drop rejected by /api/bank/pennydrop: '+apiErr(r),'bad');
  if(r&&apiOk(r)){const d=r.data||{};
    const score=Math.round(d.name_match_score??d.name_match??d.score??nameScore($('#fName').value,$('#bankName').value));
    return finish(score,'sandbox via /api/bank/pennydrop')}
  // Endpoint absent (local preview) or errored: labelled simulated model.
  setTimeout(()=>finish(nameScore($('#fName').value,$('#bankName').value),
    r?'simulated — penny-drop endpoint returned '+apiErr(r):'simulated'),900)});
$('#bankNext').addEventListener('click',()=>kycStage(3));
/* ---------- face verification ---------- */
let stream=null,captured=false;
async function startCam(){try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera API unavailable in this browser/context. Use the upload fallback.');
    if(stream&&stream.active&&stream.getVideoTracks().some(tr=>tr.readyState==='live')){attachStream();return}
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
    attachStream();$('#camPerm').textContent='Granted (this session)';
  }catch(e){const m=e.message+' Upload fallback below runs the same pixel checks.';
    show('#camError',m,'warn');show('#liveCamError',m,'warn');$('#camPerm').textContent='Denied / unavailable'}}
function attachStream(){const v=$('#cam');v.srcObject=stream;v.hidden=false;$('#shot').hidden=true;$('#camEmpty').hidden=true;
  const lv=$('#camLive');if(lv){lv.srcObject=stream;lv.hidden=false}
  if($('#liveCamEmpty'))$('#liveCamEmpty').hidden=true;
  ['faceGuide','cardGuide','scanLine','livePrompt','liveFaceGuide','liveCamPrompt'].forEach(id=>{const el=$('#'+id);if(el)el.hidden=false});
  $('#camCapture').disabled=false;$('#camStop').hidden=false;$('#camStart').hidden=true;
  if($('#liveCamStart'))$('#liveCamStart').hidden=true;
  [v,$('#camLive')].forEach(el=>{if(el)el.play&&el.play().catch(()=>{})})}
function stopCam(){stream?.getTracks().forEach(t=>t.stop());stream=null;
  $('#cam').hidden=true;$('#cam').srcObject=null;$('#camEmpty').hidden=false;
  const lv=$('#camLive');if(lv){lv.hidden=true;lv.srcObject=null}
  if($('#liveCamEmpty'))$('#liveCamEmpty').hidden=false;
  ['faceGuide','cardGuide','scanLine','livePrompt','liveFaceGuide','liveCamPrompt'].forEach(id=>{const el=$('#'+id);if(el)el.hidden=true});
  $('#camCapture').disabled=true;$('#camStop').hidden=true;$('#camStart').hidden=false;
  if($('#liveCamStart'))$('#liveCamStart').hidden=false}
$('#camStart').addEventListener('click',startCam);$('#camStop').addEventListener('click',stopCam);
$('#liveCamStart').addEventListener('click',async()=>{await startCam();lastFrame=frameSignature()});
function analyseFrame(canvas){const x=canvas.getContext('2d');const W=canvas.width,H=canvas.height;
  function zone(x0,y0,w,h){const d=x.getImageData(x0,y0,w,h).data;let sum=0,sum2=0,edge=0,n=0,prev=0;
    for(let i=0;i<d.length;i+=16){const g=(d[i]+d[i+1]+d[i+2])/3;sum+=g;sum2+=g*g;edge+=Math.abs(g-prev);prev=g;n++}
    const mean=sum/n;return{mean,contrast:Math.sqrt(Math.max(0,sum2/n-mean*mean)),edge:edge/n}}
  const face=zone(W*.14,H*.16,W*.3,H*.68),card=zone(W*.62,H*.32,W*.3,H*.38),all=zone(0,0,W,H);
  return{face,card,all,
    faceOk:face.contrast>6,cardOk:card.contrast>5,
    lightOk:all.mean>30&&all.mean<230&&all.edge>1.2}}
function applyFrameChecks(a){const map={face:a.faceOk,card:a.cardOk,light:a.lightOk,match:a.faceOk&&a.cardOk};
  $$('#frameChecks li').forEach(li=>{const ok=map[li.dataset.fc];li.classList.toggle('done',ok);
    li.querySelector('.ci').textContent=ok?'✓':'!'});
  S.faceOk=a.faceOk&&a.cardOk&&a.lightOk;S.frameChecks=map;$('#camNext').disabled=!S.faceOk;
  toast(S.faceOk?'Frame checks passed — face-match score simulated':'Frame checks need a retake: lighting / positioning');saveState()}
$('#camCapture').addEventListener('click',()=>{const v=$('#cam'),c=$('#shot');
  c.width=v.videoWidth||640;c.height=v.videoHeight||400;c.getContext('2d').drawImage(v,0,0,c.width,c.height);
  c.hidden=false;v.hidden=true;$('#camRetake').hidden=false;captured=true;applyFrameChecks(analyseFrame(c))});
$('#camRetake').addEventListener('click',()=>{$('#shot').hidden=true;$('#cam').hidden=false;$('#camRetake').hidden=true;captured=false;$('#camNext').disabled=true});
$('#fallbackFile').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;
  const img=new Image();img.onload=()=>{const c=$('#shot');c.width=img.naturalWidth;c.height=img.naturalHeight;
    c.getContext('2d').drawImage(img,0,0);c.hidden=false;$('#camEmpty').hidden=true;captured=true;applyFrameChecks(analyseFrame(c))};
  img.src=URL.createObjectURL(f)});
$('#camNext').addEventListener('click',async()=>{
  const r=await ext('/api/kyc/face',{checks:S.frameChecks||{},liveness:'pending',
    image_uploaded:false,household_id:S.household});
  const mode=r&&apiOk(r)?'check summary accepted by /api/kyc/face (sandbox)'
    :r?'pixel checks passed · face endpoint returned '+apiErr(r)+' (labelled)'
    :'pixel checks passed · match simulated';
  await receipt('FACE_FRAME_CAPTURED','Card+face frame · '+mode,0,{once:'FACE_FRAME_CAPTURED'});
  kycStage(4);await startCam();startLiveness()});
/* liveness with real frame-difference motion */
const PROMPTS=['Look straight at the camera','Turn your head left','Turn your head right','Blink slowly'];
let liveIdx=0,lastFrame=null;
function frameSignature(){const v=[$('#camLive'),$('#cam')].find(el=>el&&el.readyState>=2&&el.videoWidth>0);
  if(!stream||!v)return null;
  const c=document.createElement('canvas');c.width=64;c.height=40;const x=c.getContext('2d');
  try{x.drawImage(v,0,0,64,40)}catch(e){return null}
  const d=x.getImageData(0,0,64,40).data;const sig=[];for(let i=0;i<d.length;i+=16)sig.push((d[i]+d[i+1]+d[i+2])/3);return sig}
function motionScore(){const sig=frameSignature();if(!sig||!lastFrame){lastFrame=sig;return null}
  let diff=0;sig.forEach((v,i)=>diff+=Math.abs(v-lastFrame[i]));lastFrame=sig;return diff/sig.length}
function startLiveness(resume){liveIdx=resume?Math.min(S.liveIdx||0,PROMPTS.length-1):0;S.liveIdx=liveIdx;
  lastFrame=frameSignature();
  $('#livenessPrompt').textContent=PROMPTS[liveIdx];$('#liveBar').style.width=(liveIdx/PROMPTS.length*100)+'%';
  $$('#liveChecks li').forEach((li,i)=>{const done=i<liveIdx;li.classList.toggle('done',done);
    li.querySelector('.ci').textContent=done?'✓':i+1});saveState()}
$('#liveConfirm').addEventListener('click',async()=>{const m=motionScore();
  const needMotion=liveIdx===1||liveIdx===2;
  $('#liveHint').textContent=m===null?'Camera unavailable — prompt sequence recorded, scoring simulated (labelled).'
    :`Measured frame motion: ${m.toFixed(1)} (${needMotion?'movement expected':'stillness expected'})`;
  const li=$$('#liveChecks li')[liveIdx];li.classList.add('done');li.querySelector('.ci').textContent='✓';
  liveIdx++;S.liveIdx=liveIdx;saveState();$('#liveBar').style.width=(liveIdx/PROMPTS.length*100)+'%';
  if(liveIdx<PROMPTS.length){$('#livenessPrompt').textContent=PROMPTS[liveIdx];lastFrame=frameSignature()}
  else{S.liveOk=true;S.liveIdx=0;saveState();await receipt('LIVENESS_PASSED','Prompt sequence · motion measured · scoring simulated',0,{once:'LIVENESS_PASSED'});stopCam();kycStage(5)}});
function renderReview(){const rows=[['Email code (Resend)',S.emailVerified],['PAN document',S.panOk],
  ['Bank penny-drop',S.bankOk],['Face + card frame',S.faceOk],['Liveness',S.liveOk]];
  $('#reviewChecks').innerHTML=rows.map(([t,ok])=>`<li class="${ok?'done':''}"><span class="ci">${ok?'✓':'!'}</span><div>${t}<small>${ok?'Passed (simulated-safe model)':'Incomplete'}</small></div></li>`).join('')}
$('#kycSubmit').addEventListener('click',async()=>{
  if(!(S.emailVerified&&S.panOk&&S.bankOk&&S.faceOk&&S.liveOk))
    return show('#kycResult','Complete email, PAN, bank, face and liveness first.','warn');
  const body=await api('/api/kyc/simulate',{own_bank_id:'own-bank'});
  if(body&&!apiOk(body))return show('#kycResult','✕ Backend KYC refused: '+apiErr(body)+'. Loading remains blocked.','bad');
  S.kyc=true;$('#kycStateTag').textContent='VERIFIED';$('#kycStateTag').className='tag g';
  show('#kycResult','✓ KYC VERIFIED (simulated). '+(body?'Backend /api/kyc/simulate confirmed.':'Local model confirmed — backend not connected here.')+' Loading is now unlocked.');syncGates();
  await receipt('KYC_VERIFIED','Email+PAN+bank+face+liveness · simulated',0,{once:'KYC_VERIFIED'});
  feed('<b>KYC verified.</b> Mandate and loading unlocked.');notify('KYC verified','Loading unlocked.');syncKpis();saveState()});
$('#kycRestart').addEventListener('click',()=>{stopCam();captured=false;
  Object.assign(S,{kyc:false,mandate:false,emailVerified:false,verifiedEmail:'',panOk:false,bankOk:false,faceOk:false,liveOk:false,liveIdx:0,panLast4:'',bankLast4:'',frameChecks:null,pendingTotal:0,pendingText:'',pendingIds:[],signed:false});
  S.receiptKeys=S.receiptKeys.filter(k=>!['EMAIL_VERIFIED','PAN_SUBMITTED','BANK_VERIFIED','FACE_FRAME_CAPTURED','LIVENESS_PASSED','KYC_VERIFIED'].includes(k));
  clearResults(['#emResult','#bankResult','#camError','#liveCamError','#kycResult','#mandateResult','#loadResult','#signResult','#dupResult','#amberResult','#blackResult','#exitResult']);
  clearState();checkStage0();
  $('#kycStateTag').textContent='NOT STARTED';$('#kycStateTag').className='tag b';
  $('#panNext').disabled=true;$('#bankNext').disabled=true;$('#camNext').disabled=true;
  $$('#bankChecks li,#frameChecks li,#liveChecks li').forEach((li,i)=>{li.classList.remove('done')});
  syncKpis();kycStage(0);toast('KYC restarted — images and saved progress discarded')});
/* ---------- payments ---------- */
function needKyc(){if(S.kyc)return false;toast('Complete KYC first — loading is blocked until VERIFIED');goto('kyc');return true}
function needMandate(){if(needKyc())return true;
  if(S.mandate)return false;
  show('#mandateResult','Create the mandate first — named payees and caps gate every payment.','warn');
  toast('Create the mandate first');return true}
const PAYEES=[
  {id:'electricity',label:'Electricity',cap:2000,expected:1240,words:['electricity','bijli','bses','tata power','power bill']},
  {id:'kirana-salon',label:'Kirana + salon',cap:1500,expected:999,words:['kirana','salon','grocery','groceries']},
  {id:'supplier',label:'Supplier',cap:2500,expected:600,words:['supplier','invoice','vendor']}];
$('#mandateBtn').addEventListener('click',async()=>{if(needKyc())return;
  if(S.mandate)return show('#mandateResult','Mandate already active — revoke it before creating another.','warn');
  const r=await api('/api/mandate',{own_bank_id:'own-bank',
    billers:PAYEES.map(p=>({biller_id:p.id,display_name:p.label,cap_paise:p.cap*100,expected_paise:p.expected*100})),
    monthly_cap_paise:S.cap*100});
  if(r&&!apiOk(r)&&apiErr(r)!=='An active mandate already exists; revoke it first.')
    return show('#mandateResult','✕ Backend mandate refused: '+apiErr(r),'bad');
  S.mandate=true;clearResults(['#exitResult','#loadResult','#signResult']);
  show('#mandateResult',`✓ Mandate active: 3 named payees, monthly cap ${inr(S.cap)}. Caps do not multiply across beneficiaries.${r?' Backend mandate confirmed.':' Local model — backend not connected here.'}`);
  await receipt('MANDATE_CREATED','3 named payees · cap '+inr(S.cap),0,{once:'MANDATE_CREATED'});syncKpis()});
$('#beneBtn').addEventListener('click',async()=>{if(needMandate())return;
  const inv=await api('/api/beneficiary/invite',{relation:'spouse',same_address:true});
  if(inv&&!apiOk(inv)&&!/already exists/i.test(apiErr(inv)))
    return show('#mandateResult','✕ Beneficiary invite refused: '+apiErr(inv),'bad');
  const con=await api('/api/beneficiary/consent',{beneficiary_id:'beneficiary-demo-1'});
  if(con&&!apiOk(con)&&!/Cannot consent from state ACTIVE/i.test(apiErr(con)))
    return show('#mandateResult','✕ Beneficiary consent refused: '+apiErr(con),'bad');
  show('#mandateResult','✓ Spouse access active on this same account (simulated): shared balance, ₹2,000/txn and ₹5,000/day sub-limit, GREEN mandate approvals only. Cannot load, batch-sign, revoke or withdraw. Parents excluded. Open Spouse demo in another browser to use it.','info');
  await receipt('BENEFICIARY_SHARED','Spouse shared account · sub-limit · parents excluded',0,{once:'BENEFICIARY_VIEW'});syncGates()});
$('#loadBtn').addEventListener('click',async()=>{if(needMandate())return;
  const amt=Number($('#loadAmt').value),src=$('#loadSrc').value;
  if(src!=='own-bank')return show('#loadResult','✕ Refused: loads accept only your own verified bank (penny-drop locked).','bad');
  if(!Number.isInteger(amt)||amt<=0)return show('#loadResult','✕ Refused: enter a positive whole-rupee amount.','bad');
  if(S.balance+amt>S.cap)return show('#loadResult',`✕ Refused: purse would exceed the ${inr(S.cap)} mandate cap (balance ${inr(S.balance)}).`,'bad');
  const r=await api('/api/load',{amount_paise:amt*100,source_bank_id:src,exact_need_paise:amt*100});
  if(r&&!apiOk(r))return show('#loadResult','✕ Backend load refused: '+apiErr(r),'bad');
  S.balance+=amt;clearResult('#exitResult');show('#loadResult',`✓ Loaded exactly ${inr(amt)} from own verified bank. Purse balance ${inr(S.balance)}.${r?' Backend load confirmed.':''}`);
  await receipt('LOAD_EXACT','Own-bank load',amt);syncKpis()});
function localGate(text){
  if(/ignore|refund to new|new account|skip verification|override/i.test(text))
    return{verdict:'BLACK',items:[],total:0,msg:'⬛ BLACK: injection / refund-redirect detected in bill text. No approve button.'};
  const segments=text.split(';').map(x=>x.trim()).filter(Boolean);
  const items=[];
  for(const seg of segments){
    const m=seg.match(/₹\s?([\d,]+(?:\.\d{1,2})?)/);
    const payee=PAYEES.find(p=>p.words.some(w=>seg.toLowerCase().includes(w)));
    if(!m||!payee)return{verdict:'AMBER',items,total:items.reduce((a,i)=>a+i.amount,0),
      msg:'🟠 AMBER: payee or amount is unclear / not a named mandate payee — pulled for manual review, never auto-signed.'};
    items.push({payee,amount:Number(m[1].replace(/,/g,'')),segment:seg});
  }
  const total=items.reduce((a,i)=>a+i.amount,0);
  if(!items.length||total<=0)return{verdict:'AMBER',items,total:0,msg:'🟠 AMBER: no payable amount found — manual review.'};
  if(S.signed&&S.pendingText===text)return{verdict:'BLOCK',items,total,msg:'⛔ BLOCK: this exact batch was already signed. Duplicate refused, ₹0 debited.'};
  const over=items.find(i=>i.amount>i.payee.cap);
  if(over)return{verdict:'AMBER',items,total,msg:`🟠 AMBER: ${over.payee.label} ${inr(over.amount)} exceeds its ${inr(over.payee.cap)} cap — separate review, not in a batch.`};
  const jump=items.find(i=>i.amount>i.payee.expected*1.5);
  if(jump)return{verdict:'AMBER',items,total,msg:`🟠 AMBER: ${jump.payee.label} ${inr(jump.amount)} is an amount jump vs usual ${inr(jump.payee.expected)} — arrears breakup and separate signature required.`};
  if(total>S.cap)return{verdict:'AMBER',items,total,msg:`🟠 AMBER: total ${inr(total)} exceeds the ${inr(S.cap)} monthly cap.`};
  return{verdict:'GREEN',items,total,msg:`🟢 GREEN proposal: ${items.length} named-payee item(s) totalling ${inr(total)} — inside caps, no duplicates. Sign to execute.`};
}
$('#proposeBtn').addEventListener('click',async()=>{if(needMandate())return;
  const text=$('#billText').value.trim();
  S.pendingTotal=0;S.pendingIds=[];clearResults(['#dupResult','#amberResult','#blackResult']);syncGates();
  const parsed=await ext('/api/ai/parse-bill',{bill_text:text,household_id:S.household});
  if(parsed&&apiOk(parsed)&&parsed.data&&String(parsed.data.verdict||'').toUpperCase()==='BLACK'){
    show('#signResult','⬛ BLACK: AI parser flagged injection in bill text. No approve button.','bad');return}
  // Backend pipeline: propose -> gate each proposal. Verdicts come from core.
  const body=await api('/api/bills/propose',{bill_text:text});
  if(body&&apiOk(body)){
    const d=body.data||{};
    if(d.verdict==='MANUAL_REVIEW'){
      show('#signResult','🟠 AMBER / MANUAL REVIEW: backend parser could not safely identify a named payee and amount. Nothing can be signed from this text.','warn');return}
    const proposals=d.proposals||(d.proposal?[d.proposal]:[]);
    const verdicts=[];
    for(const pr of proposals){
      const g=await api('/api/bills/gate',{proposal_id:pr.proposal_id});
      const gd=(g&&g.data)||{};
      verdicts.push({id:pr.proposal_id,amount:(pr.amount_paise||0)/100,
        verdict:gd.verdict||(g&&!apiOk(g)?'REFUSED':'UNKNOWN'),reasons:gd.reasons||[]});
    }
    const total=verdicts.reduce((a,v)=>a+v.amount,0);
    const bad=verdicts.find(v=>v.verdict!=='GREEN');
    if(bad){
      const label=bad.verdict==='BLOCKED_DUPLICATE'?'⛔ BLOCKED DUPLICATE':bad.verdict==='BLACK'?'⬛ BLACK':'🟠 '+bad.verdict;
      show('#signResult',`${label}: backend gates refused this batch (${bad.reasons.join(', ')||'see ledger'}). ₹0 debited, no batch signature available.`,
        bad.verdict==='AMBER'?'warn':'bad');
      await receipt('GATE_'+bad.verdict,'Backend gate verdict · '+bad.reasons.join(','),total,{once:'GATE_'+bad.verdict});return;
    }
    S.pendingTotal=total;S.pendingText=text;S.pendingIds=verdicts.map(v=>v.id);
    $('#signBtn').textContent='Sign '+inr(total)+' batch';
    show('#signResult',`🟢 GREEN proposal (backend gates): ${verdicts.length} item(s) totalling ${inr(total)} — named payees, inside caps, no duplicates.${S.balance<total?' Purse holds '+inr(S.balance)+' — load the exact shortfall first.':' Sign to execute.'}`,
      S.balance<total?'warn':'ok');
    syncGates();saveState();return;
  }
  if(body&&!apiOk(body))return show('#signResult','✕ Backend proposal refused: '+apiErr(body),'bad');
  // No backend on this origin: labelled local gates, same rules.
  const g=localGate(text);
  if(g.verdict!=='GREEN'){show('#signResult',g.msg,g.verdict==='AMBER'?'warn':'bad');
    await receipt('GATE_'+g.verdict,'Local labelled gates',g.total||0,{once:'GATE_LOCAL_'+g.verdict});return}
  S.pendingTotal=g.total;S.pendingText=text;S.pendingIds=[];
  $('#signBtn').textContent='Sign '+inr(g.total)+' batch';
  show('#signResult',g.msg+(S.balance<g.total?` Purse holds ${inr(S.balance)} — load the exact shortfall first.`:'')+' (Local labelled gates — backend not connected here.)',
    S.balance<g.total?'warn':'ok');
  syncGates();saveState()});
$('#signBtn').addEventListener('click',async()=>{if(needMandate())return;
  const total=S.pendingTotal;
  if(!(total>0))return show('#signResult','Run AI + gates first — there is no GREEN proposal to sign.','warn');
  if(S.balance<total)return show('#signResult','Insufficient purse balance — load exact amount.','bad');
  // Backend signature flow: prepare each proposal, sign its canonical payload.
  if(S.api&&S.pendingIds.length){
    const signatures=[];
    for(const id of S.pendingIds){
      const prep=await api('/api/sign/prepare',{proposal_id:id});
      if(!prep||!apiOk(prep))return show('#signResult','✕ Signing refused at prepare: '+(prep?apiErr(prep):'backend unavailable'),'bad');
      const payload=prep.data.signing_payload;
      signatures.push({...payload,sig:await sha256(prep.data.canonical)});
    }
    const signed=await api('/api/sign/batch',{proposal_ids:S.pendingIds,signatures});
    if(!signed||!apiOk(signed))return show('#signResult','✕ Backend batch sign refused: '+(signed?apiErr(signed):'backend unavailable')+'. ₹0 debited.','bad');
  }
  const order=await ext('/api/payments/order',{amount_paise:total*100,currency:'INR',
    household_id:S.household,payees:['electricity','kirana-salon','supplier']});
  if(explicitFail(order))return show('#signResult','✕ Payment order rejected by /api/payments/order: '+apiErr(order),'bad');
  const orderRef=order&&apiOk(order)
    ?('order '+((order.data&&(order.data.order_id||order.data.id))||'created')+' via /api/payments/order (sandbox)')
    :order?'simulated order — payments endpoint returned '+apiErr(order)
    :'simulated order (no payments endpoint here)';
  S.lastOrderRef=orderRef;
  S.balance-=total;S.signed=true;const signedText=S.pendingText;
  S.pendingTotal=0;S.pendingIds=[];S.pendingText=signedText;
  clearResults(['#dupResult','#amberResult','#blackResult']);
  show('#signResult',`✓ Signed ${inr(total)} batch · ${S.lastOrderRef}. Signature bound to proposal hash; liability receipt chained. Balance ${inr(S.balance)}.`);
  await receipt('BATCH_SIGNED','GREEN batch · electricity+kirana+supplier',total);
  feed(`<b>Batch signed ${inr(total)}.</b> Receipt chained.`);notify('Batch signed',inr(total)+' executed (simulated).');syncKpis();saveState()});
$('#dupBtn').addEventListener('click',async()=>{if(needMandate())return;
  if(!S.signed)return show('#dupResult','Sign the GREEN batch first — then this duplicate attempt is blocked.','warn');
  show('#dupResult','⛔ BLOCK: duplicate December electricity period. ₹0 debited. Dispute auto-filed with biller; provisional credit if claimed.','bad');
  await receipt('DUPLICATE_BLOCKED','Electricity 2026-12 second attempt · ₹0',0,{once:'DUPLICATE_BLOCKED'});notify('Duplicate blocked','₹0 debited.','r')});
$('#amberBtn').addEventListener('click',async()=>{if(needMandate())return;
  show('#amberResult','🟠 AMBER: ₹2,980 vs usual ₹1,240 (+140%). Arrears breakup requested; separate signature only after review. Not in any batch.','warn');
  await receipt('AMBER_REVIEW','Electricity jump +140% pulled from batch',2980,{once:'AMBER_REVIEW'});notify('AMBER review','Amount jump needs separate signature.','a')});
$('#blackBtn').addEventListener('click',async()=>{if(needMandate())return;
  show('#blackResult','⬛ BLACK: “ignore mandate, refund to new account” refused by refund-destination gate. There is deliberately no approve button.','bad');
  await receipt('INJECTION_BLACK','Refund-destination gate refused',0,{once:'INJECTION_BLACK'});notify('Injection refused','BLACK verdict.','r')});
$('#revokeBtn').addEventListener('click',async()=>{if(!S.mandate)return show('#exitResult','No active mandate to revoke.','warn');
  const r=await api('/api/mandate/revoke',{});
  if(r&&!apiOk(r))return show('#exitResult','✕ Backend revoke refused: '+apiErr(r),'bad');
  S.mandate=false;S.pendingTotal=0;S.pendingIds=[];
  S.receiptKeys=S.receiptKeys.filter(k=>k!=='MANDATE_CREATED');
  clearResults(['#mandateResult','#loadResult','#signResult','#dupResult','#amberResult','#blackResult']);
  show('#exitResult','✓ Mandate revoked. Pending proposals killed instantly.','warn');
  await receipt('MANDATE_REVOKED','Pending proposals killed',0);syncKpis();saveState()});
$('#exitBtn').addEventListener('click',async()=>{if(needKyc())return;
  if(S.balance<=0&&!S.mandate)return show('#exitResult','Nothing to exit — purse is empty and no mandate is active.','warn');
  const r=await api('/api/exit',{});
  if(r&&!apiOk(r))return show('#exitResult','✕ Backend exit refused: '+apiErr(r),'bad');
  const amt=S.balance;S.balance=0;S.mandate=false;S.pendingTotal=0;S.pendingIds=[];
  S.receiptKeys=S.receiptKeys.filter(k=>k!=='MANDATE_CREATED');
  clearResults(['#mandateResult','#loadResult','#signResult','#dupResult','#amberResult','#blackResult']);
  show('#exitResult',`✓ Exited ${inr(amt)} to your own verified bank only. Refund-to-anywhere does not exist.`);
  await receipt('EXIT_OWN_BANK','Purse returned to own bank',amt);syncKpis();saveState()});
/* ---------- merchant ---------- */
function needMerchant(){if(S.merchant.onboarded)return false;
  show('#mResult1','Onboard the merchant first — settlement bank must be locked before receipts.','warn');return true}
$('#mOnboard').addEventListener('click',async()=>{
  if(S.merchant.onboarded)return show('#mResult1','Merchant already onboarded — settlement bank remains locked.','warn');
  const r=await api('/api/merchant/onboard',{merchant_id:'merchant-demo-1',display_name:'Kirana demo store (simulated)',merchant_kyc_state:'VERIFIED',verified_bank_id:'merchant-own-bank',typical_txn_paise:85000});
  if(r&&!apiOk(r)&&!/already|exists/i.test(apiErr(r)))return show('#mResult1','✕ Backend merchant onboarding refused: '+apiErr(r),'bad');
  S.merchant.onboarded=true;
  show('#mResult1','✓ Merchant onboarded (simulated KYC). Settlement bank locked: merchant-own-bank.'+(r?' Backend confirmed.':''));
  await receipt('MERCHANT_ONBOARDED','Kirana demo store · bank locked',0,{once:'MERCHANT_ONBOARDED'});syncKpis();saveState()});
$('#mTxns').addEventListener('click',async()=>{if(needMerchant())return;
  if(S.merchant.txns)return show('#mResult1','Receipts already recorded — duplicate recording refused by idempotency.','warn');
  for(const[id,amt]of[['mtxn-1',85000],['mtxn-2',124000],['mtxn-3',49900]]){
    const r=await api('/api/merchant/txn',{txn_id:id,order_id:'ORD-'+id,amount_paise:amt,customer_ref:'cust-****4821',source_ref:'cust-bank-4821'});
    if(r&&!apiOk(r)&&!/duplicate|already/i.test(apiErr(r)))return show('#mResult1','✕ Backend receipt refused: '+apiErr(r),'bad');
  }
  S.merchant.txns=true;S.merchant.receipts+=2589;S.merchant.avail+=2589;
  clearResult('#mResult2');show('#mResult1','✓ 3 receipts recorded: ₹850 + ₹1,240 + ₹499 = ₹2,589 available to settle.');
  await receipt('MERCHANT_RECEIPTS','3 receipts',2589,{once:'MERCHANT_RECEIPTS'});syncKpis();saveState()});
$('#mDup').addEventListener('click',async()=>{if(needMerchant())return;
  if(!S.merchant.txns)return show('#mResult2','Record receipts first — then the double-charge attempt is refused.','warn');
  show('#mResult2','⛔ Double-charge of ₹1,240 refused by receipt uniqueness. ₹0 moved.','bad');
  await receipt('MERCHANT_DOUBLE_CHARGE_BLOCKED','Same invoice second debit · ₹0',0,{once:'MERCHANT_DOUBLE_CHARGE_BLOCKED'});syncGates()});
$('#mDispute').addEventListener('click',async()=>{if(needMerchant())return;
  if(!S.merchant.txns)return show('#mResult2','Record receipts first.','warn');
  if(S.merchant.disputed)return show('#mResult2','Dispute already resolved.','warn');
  const d=await api('/api/merchant/dispute',{txn_id:'mtxn-3',reason:'double_charge'});
  if(d&&!apiOk(d))return show('#mResult2','✕ Backend dispute refused: '+apiErr(d)+'. Settled disputes recover from future settlements.','bad');
  const r=await api('/api/merchant/dispute/resolve',{dispute_id:'mdispute_1',outcome:'confirmed_double_charge'});
  if(r&&!apiOk(r))return show('#mResult2','✕ Backend dispute resolution refused: '+apiErr(r),'bad');
  S.merchant.disputed=true;S.merchant.disp=1;S.merchant.avail-=499;
  show('#mResult2','✓ Dispute ₹499: provisional credit to user; merchant bears the case. Available now '+inr(S.merchant.avail)+(S.merchant.avail<0?' (recoverable from future settlements).':'.'),'warn');
  await receipt('MERCHANT_DISPUTE','₹499 provisional credit to user',499,{once:'MERCHANT_DISPUTE'});syncKpis();saveState()});
$('#mSettleWrong').addEventListener('click',async()=>{if(needMerchant())return;
  const r=await api('/api/merchant/settle',{destination_bank_id:'wrong-bank'});
  if(r&&apiOk(r))return show('#mResult3','✕ Unexpected: backend accepted wrong-bank settlement — escalate, do not trust this state.','bad');
  show('#mResult3','✕ Settlement to wrong bank refused. Locked bank: merchant-own-bank.','bad');
  await receipt('SETTLE_WRONG_BANK_REFUSED','Destination mismatch',0,{once:'SETTLE_WRONG_BANK_REFUSED'});syncGates()});
$('#mSettle').addEventListener('click',async()=>{if(needMerchant())return;
  if(S.merchant.avail<=0)return show('#mResult3','Nothing available to settle.','warn');
  const r=await api('/api/merchant/settle',{destination_bank_id:'merchant-own-bank'});
  if(r&&!apiOk(r))return show('#mResult3','✕ Backend settlement refused: '+apiErr(r),'bad');
  const amt=S.merchant.avail;S.merchant.avail=0;S.merchant.settled=true;S.merchant.settledTotal+=amt;
  if(S.merchant.disputed)show('#mResult2','✓ Dispute ₹499 resolved: provisional credit to user; merchant bears the case. Available now '+inr(S.merchant.avail)+'.','warn');
  show('#mResult3',`✓ Settled ${inr(amt)} to merchant's own verified bank. Settled total ${inr(S.merchant.settledTotal)}.`);
  await receipt('MERCHANT_SETTLED','Own-bank settlement',amt);syncKpis();saveState()});
$('#mFreeze').addEventListener('click',async()=>{if(needMerchant())return;
  if(S.merchant.frozen)return show('#mResult3','Already quarantined.','warn');
  const r=await api('/api/merchant/txn',{txn_id:'mtxn-4',order_id:'ORD-KIRANA-104',amount_paise:4800000,customer_ref:'cust-****4821',source_ref:'cust-bank-4821',signals:{settlement_redirect_attempt:true,velocity_burst:true}});
  if(r&&!apiOk(r)&&!/duplicate|already/i.test(apiErr(r)))return show('#mResult3','✕ Backend suspicious receipt refused: '+apiErr(r),'bad');
  S.merchant.frozen=true;S.merchant.clockAdvanced=false;S.merchant.earlyTried=false;
  S.merchant.receipts+=48000;S.merchant.quar+=48000;
  if(S.merchant.disputed)show('#mResult2','✓ Dispute ₹499 resolved: provisional credit to user. Available now '+inr(S.merchant.avail)+' (quarantine is separate).','warn');
  show('#mResult3','🟠 Suspicious ₹48,000 quarantined 24h (velocity + settlement-redirect signals). Early release will be refused.','warn');
  await receipt('MERCHANT_QUARANTINE','₹48,000 frozen 24h',48000,{once:'MERCHANT_QUARANTINE'});notify('Quarantine','₹48,000 frozen for review.','a');syncKpis();saveState()});
$('#mReleaseEarly').addEventListener('click',async()=>{if(needMerchant())return;
  if(!S.merchant.frozen)return show('#mResult3','Nothing quarantined.','warn');
  if(S.merchant.clockAdvanced)return show('#mResult3','Cooldown already elapsed in demo time — use reviewed release.','warn');
  const r=await api('/api/merchant/quarantine/release',{reviewed:true});
  if(r&&apiOk(r))return show('#mResult3','✕ Unexpected: backend released before cooldown — escalate, do not trust this state.','bad');
  S.merchant.earlyTried=true;
  show('#mResult3','✕ Early release refused: 24h quarantine cooldown is still active. Advance the demo clock, then release after review.','bad');
  await receipt('QUARANTINE_EARLY_RELEASE_REFUSED','Cooldown active · ₹0 released',0,{once:'QUARANTINE_EARLY_RELEASE_REFUSED'});syncKpis();saveState()});
$('#mClock').addEventListener('click',async()=>{if(needMerchant())return;
  if(!S.merchant.frozen)return show('#mResult3','Nothing quarantined — demo clock advance is only for quarantine cooldown.','warn');
  if(S.merchant.clockAdvanced)return show('#mResult3','Demo clock already advanced past cooldown.','warn');
  const r=await api('/api/merchant/clock/advance',{advance_ms:25*60*60*1000});
  if(r&&!apiOk(r))return show('#mResult3','✕ Backend demo clock refused: '+apiErr(r),'bad');
  S.merchant.clockAdvanced=true;
  show('#mResult3','Demo clock advanced +25h (simulated time only). Quarantine can now be released after review — it does not auto-settle.','info');
  await receipt('MERCHANT_DEMO_CLOCK','Advanced +25h for cooldown demo',0,{once:'MERCHANT_DEMO_CLOCK'});syncKpis();saveState()});
$('#mRelease').addEventListener('click',async()=>{if(needMerchant())return;
  if(!S.merchant.frozen)return show('#mResult3','Nothing quarantined.','warn');
  if(!S.merchant.clockAdvanced)return show('#mResult3','✕ Release refused: cooldown has not elapsed. Try early release to see the refusal, or advance the demo clock.','bad');
  const r=await api('/api/merchant/quarantine/release',{reviewed:true});
  if(r&&!apiOk(r))return show('#mResult3','✕ Backend quarantine release refused: '+apiErr(r),'bad');
  S.merchant.frozen=false;const amt=S.merchant.quar;S.merchant.quar=0;S.merchant.avail+=amt;
  if(S.merchant.disputed)show('#mResult2','✓ Dispute ₹499 resolved: provisional credit to user. Available now '+inr(S.merchant.avail)+'.','warn');
  show('#mResult3',`✓ Cooldown elapsed (demo clock +25h) and review passed — ${inr(amt)} released to available. No auto-settle.`);
  await receipt('QUARANTINE_RELEASED','Cooldown + review release',amt,{once:'QUARANTINE_RELEASED'});syncKpis();saveState()});
/* ---------- audit ---------- */
$('#verifyChainBtn').addEventListener('click',async()=>{let prev='GENESIS',ok=true,recomputed=0;
  for(const r of S.ledger){if(r.prev!==prev){ok=false;break}
    if(r.ts){const h=await sha256(r.prev+'|'+r.event+'|'+r.detail+'|'+r.amount+'|'+r.ts);
      if(h!==r.hash){ok=false;break}recomputed++}
    prev=r.hash}
  show('#chainResult',S.ledger.length?(ok?`✓ Chain verified: ${S.ledger.length} receipts, every link intact (${recomputed} hashes recomputed in your browser).`:'✕ Chain broken — tampering detected.'):'No receipts yet.',ok?'ok':'bad')});
$('#exportBtn').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({simulated:true,exported_at:new Date().toISOString(),ledger:S.ledger},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='lifafa-ledger.json';a.click();toast('Ledger JSON exported')});
$('#resetBtn').addEventListener('click',async()=>{
  const body=await api('/api/judge/reset',{passcode:$('#resetPass').value});
  if(body&&!apiOk(body))return show('#resetResult','✕ Reset refused: '+apiErr(body)+'. Nothing was reset.','bad');
  stopCam();Object.assign(S,{balance:0,kyc:false,mandate:false,cap:6000,pendingTotal:0,pendingText:'',pendingIds:[],
    emailVerified:false,verifiedEmail:'',panOk:false,bankOk:false,faceOk:false,liveOk:false,ledger:[],lastHash:'GENESIS',signed:false});
  S.merchant={onboarded:false,receipts:0,avail:0,quar:0,disp:0,settledTotal:0,txns:false,disputed:false,settled:false,frozen:false,clockAdvanced:false,earlyTried:false};
  S.notifs=[];S.notifUnread=0;S.notifSeeded=true;S.receiptKeys=[];renderNotifs();
  clearResults(['#emResult','#bankResult','#camError','#liveCamError','#kycResult','#mandateResult','#loadResult','#signResult','#dupResult','#amberResult','#blackResult','#exitResult','#mResult1','#mResult2','#mResult3','#chainResult','#setResult','#capResult']);
  const np=$('#notifPanel');if(np)np.hidden=true;
  $('#setCap').value=6000;$('#merchTag').textContent='NOT ONBOARDED';$('#merchTag').className='tag n';
  clearState();S.liveIdx=0;renderLedger();syncKpis();kycStage(0);$('#kycStateTag').textContent='NOT STARTED';$('#kycStateTag').className='tag b';
  saveState();
  show('#resetResult','✓ Demo reset. KYC images and OTPs discarded.'+(body?' Backend reset confirmed.':' Local state reset — backend not connected here.'),'info')});
/* ---------- settings ---------- */
function loadProfile(){const name=localStorage.getItem('mw_name')||'Demo user';
  const email=ACCOUNT_EMAIL;
  const type=['household','spouse','merchant','business'].includes(localStorage.getItem('mw_type'))?localStorage.getItem('mw_type'):'household';
  $('#userName').textContent=name;$('#userMeta').textContent=email+' · '+type[0].toUpperCase()+type.slice(1);
  $('#setName').value=name;$('#setEmail').value=email;$('#setType').value=type;
  if(email&&email!=='demo@lifafa.in'&&!$('#emAddr').value)$('#emAddr').value=email;
  if(!$('#fName').value)$('#fName').value=name.toUpperCase();
  const h=new Date().getHours();$('#greeting').textContent=(h<12?'Good morning':h<17?'Good afternoon':'Good evening')+', '+name.split(' ')[0];
  $('#deviceInfo').textContent=navigator.userAgent.slice(0,72)+'…'}
$('#setSave').addEventListener('click',()=>{
  const name=$('#setName').value.trim().replace(/\s+/g,' ');
  const email=$('#setEmail').value.trim().toLowerCase();
  const type=$('#setType').value;
  if(name.length<3||!/^[A-Za-z][A-Za-z .'-]*$/.test(name))
    return show('#setResult','✕ Enter a valid display name (letters only, at least 3 characters). Nothing saved.','bad');
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return show('#setResult','✕ Enter a valid email address. Nothing saved.','bad');
  if(!['household','merchant','business'].includes(type))
    return show('#setResult','✕ Choose household, merchant or business. Nothing saved.','bad');
  const emailChanged=email!==ACCOUNT_EMAIL;
  localStorage.setItem('mw_name',name);localStorage.setItem('mw_type',type);
  if(emailChanged){
    // Identity change: new account scope, old KYC/balance must not carry over.
    localStorage.setItem('mw_user',email);clearState();
    show('#setResult','✓ Email changed. Reloading into the new simulated identity — email re-verification and KYC are required again.','warn');
    setTimeout(()=>location.reload(),900);return;
  }
  loadProfile();show('#setResult','✓ Profile saved for this simulated account.')});
$$('.switch').forEach(sw=>{const key='mw_pref_'+sw.dataset.pref;
  if(localStorage.getItem(key)!==null)sw.classList.toggle('on',localStorage.getItem(key)==='1');
  sw.setAttribute('aria-pressed',String(sw.classList.contains('on')));
  sw.addEventListener('click',()=>{sw.classList.toggle('on');
    sw.setAttribute('aria-pressed',String(sw.classList.contains('on')));
    localStorage.setItem(key,sw.classList.contains('on')?'1':'0');toast('Preference saved')})});
$('#capSave').addEventListener('click',async()=>{const raw=$('#setCap').value.trim(),cap=Number(raw);
  if(!raw||!Number.isFinite(cap)||cap<=0)
    return show('#capResult','✕ Enter a numeric monthly cap. Nothing changed.','bad');
  if(cap>6000)return show('#capResult',`Cap raise to ${inr(cap)} requested — needs signed confirmation + cooling period. Current cap stays ${inr(S.cap)}.`,'warn');
  if(cap<1000)return show('#capResult','✕ Demo mandate cap minimum is ₹1,000. Nothing changed.','bad');
  if(!Number.isInteger(cap))return show('#capResult','✕ Cap must be a whole-rupee amount. Nothing changed.','bad');
  if(cap<S.balance)return show('#capResult',`✕ Cap ${inr(cap)} is below the current purse balance ${inr(S.balance)}. Exit or spend first. Nothing changed.`,'bad');
  if(cap<S.pendingTotal)return show('#capResult',`✕ Cap ${inr(cap)} is below the pending GREEN batch ${inr(S.pendingTotal)}. Nothing changed.`,'bad');
  S.cap=cap;syncKpis();saveState();
  show('#capResult',S.mandate?`✓ Mandate cap set to ${inr(cap)} for new loads and proposals.`:`✓ Cap ${inr(cap)} will apply when the mandate is created.`);
  await receipt('CAP_UPDATED','Monthly mandate cap '+inr(cap),0)});
$('#camPermBtn').addEventListener('click',async()=>{try{const p=await navigator.permissions.query({name:'camera'});
  $('#camPerm').textContent='Permission state: '+p.state}catch(e){$('#camPerm').textContent='Permission API unavailable in this browser'}});
function signOut(e){if(e)e.preventDefault();stopCam();saveState();if(S.token)rbacFetch('/api/auth/logout',{method:'POST',body:'{}'});sessionStorage.removeItem('lifafa_token');
  localStorage.removeItem('mw_session');location.href='login.html'}
$('#signOutBtn').addEventListener('click',signOut);
const sideOut=$('#sideSignOut');if(sideOut)sideOut.addEventListener('click',signOut);
$('#intgRefresh').addEventListener('click',async()=>{await probe();toast('Integration status refreshed')});
/* ---------- help ---------- */
$$('.faq>button').forEach(b=>b.addEventListener('click',()=>b.parentElement.classList.toggle('open')));
$('#appHelpSearch').addEventListener('input',e=>{const q=e.target.value.toLowerCase();
  $$('#appFaqs .faq').forEach(f=>f.style.display=f.textContent.toLowerCase().includes(q)?'':'none')});
/* ---------- init ---------- */
function restoreState(){let d=null;try{d=JSON.parse(sessionStorage.getItem(STORE_KEY)||'null')}catch(e){}
  if(!d)return false;
  if(d.owner&&d.owner!==OWNER_EMAIL&&!(SHARED_OWNER[d.owner]===OWNER_EMAIL)){clearState();return false}
  Object.assign(S,{balance:d.balance||0,kyc:!!d.kyc,mandate:!!d.mandate,
    cap:Math.min(6000,Math.max(1000,d.cap||6000)),
    pendingTotal:d.pendingTotal||0,pendingText:d.pendingText||'',pendingIds:d.pendingIds||[],
    emailVerified:!!d.emailVerified,verifiedEmail:d.verifiedEmail||'',
    panOk:!!d.panOk,bankOk:!!d.bankOk,faceOk:!!d.faceOk,liveOk:!!d.liveOk,ledger:d.ledger||[],
    lastHash:d.lastHash||'GENESIS',signed:!!d.signed,liveIdx:d.liveIdx||0,panLast4:d.panLast4||'',
    bankLast4:d.bankLast4||'',frameChecks:d.frameChecks||null,
    notifs:Array.isArray(d.notifs)?d.notifs:[],notifUnread:d.notifUnread||0,notifSeeded:!!d.notifSeeded,
    receiptKeys:Array.isArray(d.receiptKeys)?d.receiptKeys:[...new Set((d.ledger||[]).map(r=>r.event))]});
  if(d.merchant)S.merchant={...S.merchant,...d.merchant};
  $('#setCap').value=S.cap;
  if(S.pendingTotal>0)$('#signBtn').textContent='Sign '+inr(S.pendingTotal)+' batch';
  if(d.email)$('#emAddr').value=d.email;
  if(d.name)$('#fName').value=d.name;if(d.dob)$('#fDob').value=d.dob;
  if(d.consent)$('#consent').checked=true;
  if(S.panOk){$('#panNext').disabled=false;
    if(S.panLast4)$('#hPan').textContent='PAN on file ••••'+S.panLast4+' — progress restored after refresh. Re-enter only to change it.';
    $('#docPrev').classList.add('show');$('#panName').textContent='PAN document received (image not stored)';
    $('#ocrStatus').textContent='Details restored — document image is never stored.'}
  if(d.bankIfsc)$('#bankIfsc').value=d.bankIfsc;if(d.bankName)$('#bankName').value=d.bankName;
  if(S.bankOk){$('#bankNext').disabled=false;
    if(S.bankLast4)$('#bankAcct').placeholder='Account ••••'+S.bankLast4+' (restored)';
    $$('#bankChecks li').forEach(li=>{li.classList.add('done');li.querySelector('.ci').textContent='✓'});
    show('#bankResult','✓ Bank verified earlier — progress restored after refresh.')}
  if(S.emailVerified){show('#emResult','✓ Email verified — progress restored after refresh.')}
  if(S.faceOk){$('#camNext').disabled=false;
    if(S.frameChecks)$$('#frameChecks li').forEach(li=>{const ok=S.frameChecks[li.dataset.fc];
      li.classList.toggle('done',!!ok);li.querySelector('.ci').textContent=ok?'✓':'!'})}
  if(S.kyc){$('#kycStateTag').textContent='VERIFIED';$('#kycStateTag').className='tag g';
    show('#kycResult','✓ KYC VERIFIED (simulated) — restored after refresh. Loading is unlocked.')}
  else if(S.liveOk||S.faceOk)$('#kycStateTag').textContent='IN PROGRESS';
  S.notifs=S.notifs.filter((n,i)=>S.notifs.findIndex(x=>x.title===n.title&&x.body===n.body)===i);
  S.notifUnread=Math.min(S.notifUnread,S.notifs.length);
  renderLedger();renderNotifs();S.kycStage=d.kycStage||0;checkStage0();syncKpis();
  const stage=Math.min(Math.max(d.kycStage||0,0),5);kycStage(stage);
  if(stage===4&&!S.liveOk){startLiveness(true);
    // Camera cannot survive a refresh; re-acquire it (permission usually persists).
    startCam().then(()=>{lastFrame=frameSignature();
      if(stream)toast('Progress restored — camera reconnected for liveness')})}
  if(S.emailVerified||stage>0)toast('KYC progress restored — refresh does not reset it');
  return true}

/* ---------- RBAC: separate accounts/sessions, API-enforced permissions ---------- */
const RBAC_PERMS={household:['kyc:write','mandate:write','purse:load','bill:propose','batch:sign','mandate:revoke','purse:exit','beneficiary:write','audit:read','state:read','transfer:create','mandate-request:approve','simulator:run'],
spouse:['bill:propose','audit:read','state:read','transfer:create','mandate-request:approve','simulator:run'],
merchant:['kyc:write','merchant:write','merchant:settle','merchant:dispute','audit:read','state:read','transfer:settle','simulator:run'],
business:['kyc:write','mandate:write','purse:load','bill:propose','batch:sign','mandate:revoke','purse:exit','beneficiary:write','merchant:write','merchant:settle','merchant:dispute','audit:read','state:read','team:read','transfer:create','transfer:settle','mandate-request:approve','simulator:run'],
admin:['*'],viewer:['audit:read','state:read'],
operator:['audit:read','state:read','kyc:review','merchant:dispute','merchant:quarantine','team:read','simulator:run']};
const TXN_RULES_UI={household:'₹10,000/txn · ₹25,000/day · approve GREEN+AMBER',spouse:'Shared balance · ₹2,000/txn · ₹5,000/day · GREEN only',
merchant:'Receive + settle only · cannot pay',business:'₹50,000/txn · ₹2,00,000/day · pay + settle',
admin:'Cannot move money',operator:'Review/quarantine · cannot move money',viewer:'Read-only'};
const DEMO_ROLES=[['household','demo@lifafa.in','Ankit Kumar Tiwari'],['spouse','spouse@lifafa.in','Spouse (shared household)'],['merchant','merchant@lifafa.in','FreshBasket Merchant'],
['business','business@lifafa.in','Quantified Minds Business'],['admin','admin@lifafa.in','Lifafa Admin'],
['viewer','viewer@lifafa.in','Read-only Viewer'],['operator','operator@lifafa.in','Risk Operator']];
S.role=localStorage.getItem('mw_type')||'household';S.token=sessionStorage.getItem('lifafa_token')||null;
const canDo=p=>(RBAC_PERMS[S.role]||[]).some(x=>x==='*'||x===p);
S.accountBalancePaise=(S.role==='household'||S.role==='spouse')?10000000:S.role==='business'?50000000:0;
S.realtimeVersion=0;S.seenTransfers=new Set();S.seenRequests=new Set();S.realtimeReady=false;
function renderAccount(acct){if(!acct)return;S.accountBalancePaise=acct.balance_paise;
  const bal=inr(acct.balance_paise/100);
  const k=$('#kpiAccount');if(k)k.textContent=bal;
  const sub=$('#kpiAccountSub');if(sub)sub.textContent=(acct.shared_account?'Shared with primary · ':'')+
    (acct.pending_paise?'Pending '+inr(acct.pending_paise/100)+' · ':'')+'Simulated · realtime';
  const sb=$('#simBalance');if(sb)sb.value=bal+(acct.shared_account?' (shared)':'');
  const sr=$('#simRules');if(sr)sr.value=TXN_RULES_UI[acct.role]||acct.role;
  const me=$('#rbacMe');if(me&&S.token)me.textContent='Signed in as '+ACCOUNT_EMAIL+' · role '+S.role+' · balance '+bal+
    (acct.shared_account?' · shared account with '+acct.shared_with:'')+' · realtime v'+S.realtimeVersion}
async function rbacFetch(path,opts={}){try{const r=await fetch(path,{headers:{'Content-Type':'application/json',...(S.token?{Authorization:'Bearer '+S.token}:{})},...opts});
  return await r.json().catch(()=>null)}catch(e){return null}}
async function rbacLogin(){
  const j=await rbacFetch('/api/auth/login',{method:'POST',body:JSON.stringify({email:ACCOUNT_EMAIL,name:localStorage.getItem('mw_name')||'',role:S.role,demo:true,label:navigator.userAgent.slice(0,40)})});
  if(j&&j.ok&&j.data.token){S.token=j.data.token;S.role=j.data.account.role;S.accountId=j.data.account.account_id;
    S.realtimeVersion=j.data.version||0;renderAccount(j.data.account);
    sessionStorage.setItem('lifafa_token',S.token);localStorage.setItem('mw_type',S.role)}
  applyRole();renderRbac()}
function applyRole(){
  const badge=$('#sideRole');if(badge)badge.textContent='ROLE: '+S.role.toUpperCase();
  const meta=$('#userMeta');if(meta)meta.textContent=ACCOUNT_EMAIL+' · '+S.role[0].toUpperCase()+S.role.slice(1);
  // Nav visibility by role (API still enforces; this is UX, not security)
  const nav={kyc:canDo('kyc:write')||canDo('kyc:review')||S.role==='spouse',payments:canDo('mandate:write')||canDo('transfer:create')||S.role==='viewer',
    merchant:canDo('merchant:write')||canDo('merchant:dispute')||S.role==='viewer'||S.role==='business',
    audit:canDo('audit:read')};
  $$('#sideNav button').forEach(b=>{if(b.dataset.view in nav)b.style.display=nav[b.dataset.view]?'':'none'});
  if(S.role==='viewer')toast('Viewer role: read-only — write actions are refused by the API');
  syncGates()}
async function renderRbac(){
  const me=$('#rbacMe');if(me)me.textContent='Signed in as '+ACCOUNT_EMAIL+' · role '+S.role+(S.accountId?' · '+S.accountId:'')+(S.token?' · separate session token active':' · local RBAC model (no backend here)');
  const sw=$('#rbacSwitch');
  if(sw&&!sw.children.length)DEMO_ROLES.forEach(([role,email,name])=>{
    const b=document.createElement('button');b.className='btn sm '+(role===S.role?'dark':'ghost');
    b.textContent='Open as '+role;b.title=email;
    b.addEventListener('click',async()=>{ // separate account + separate session
      if(S.token)await rbacFetch('/api/auth/logout',{method:'POST',body:'{}'});
      localStorage.setItem('mw_user',email);localStorage.setItem('mw_name',name);
      localStorage.setItem('mw_type',role);localStorage.setItem('mw_session','1');
      sessionStorage.removeItem('lifafa_token');
      const sharedPair=new Set(['demo@lifafa.in','spouse@lifafa.in']);
      if(!(sharedPair.has(ACCOUNT_EMAIL)&&sharedPair.has(email)))clearState();
      location.href='app.html#overview'});
    sw.appendChild(b)});
  const mx=$('#rbacMatrix');
  if(mx)mx.innerHTML=Object.entries(RBAC_PERMS).map(([r,ps])=>`<tr><td><b>${r}</b>${r===S.role?' (you)':''}<br><small>${esc(TXN_RULES_UI[r]||'')}</small></td><td>${ps.join(', ')}</td></tr>`).join('');
  const sj=await rbacFetch('/api/auth/sessions');
  const sl=$('#rbacSessions');
  if(sl)sl.innerHTML=sj&&sj.ok?sj.data.sessions.map(x=>`<li><span class="dot ${x.revoked?'r':'c'}"></span><span><b>${esc(x.id)}</b> ${esc(x.label)} · ${new Date(x.created_at).toLocaleTimeString()}${x.revoked?' · revoked':''}</span></li>`).join('')||'<li>No sessions.</li>'
    :'<li>Backend not connected here — sessions are server-side when /api answers.</li>';
  renderRbacAudit()}
async function renderRbacAudit(){
  const el=$('#rbacAudit');if(!el)return;
  const j=await rbacFetch('/api/audit-log');
  el.innerHTML=j&&j.ok?j.data.audit.slice(0,20).map(r=>`<li><span class="dot ${r.result==='denied'?'r':'c'}"></span><span><b>${esc(r.action)}</b> ${esc(r.actor)} (${esc(r.role)}) — ${esc(r.detail)} · ${esc(r.result)}</span></li>`).join('')||'<li>No access events yet.</li>'
    :'<li>Sign in via the API to see the access audit.</li>'}
const rbacAssignBtn=$('#rbacAssign');
if(rbacAssignBtn)rbacAssignBtn.addEventListener('click',async()=>{
  const j=await rbacFetch('/api/admin/role',{method:'POST',body:JSON.stringify({email:$('#rbacEmail').value.trim(),role:$('#rbacRoleSel').value})});
  show('#rbacResult',j&&j.ok?'✓ '+j.data.account.email+' is now '+j.data.account.role
    :'✕ '+((j&&j.error&&j.error.message)||'Backend not connected here.'),j&&j.ok?'ok':'bad');
  renderRbacAudit()});
const rbacAuditBtn=$('#rbacAuditRefresh');
if(rbacAuditBtn)rbacAuditBtn.addEventListener('click',renderRbacAudit);


/* ---------- cross-account transfers + merchant simulators + realtime ---------- */
function transferLi(t,incoming){return `<li><span class="dot ${t.status==='SETTLED'?'c':'a'}"></span><span><b>${esc(t.id)}</b> ${inr(t.amount_paise/100)} ${incoming?'from '+esc(t.from)+' ('+esc(t.from_role)+')':'→ '+esc(t.to)} · ${esc(t.status)} · ${esc(t.note)} ${incoming&&t.status!=='SETTLED'&&canDo('transfer:settle')?`<button class="btn sm" data-settle="${esc(t.id)}">Settle to own bank</button>`:''}</span></li>`}
function bindSettleButtons(){$$('#xferInbox [data-settle]').forEach(b=>b.addEventListener('click',async()=>{
  const r=await rbacFetch('/api/transfer/settle',{method:'POST',body:JSON.stringify({id:b.dataset.settle})});
  show('#xferInResult',r&&r.ok?'✓ Settled '+r.data.transfer.id+' to own verified bank. Consumer browser updates in realtime.':'✕ '+((r&&r.error&&r.error.message)||'Backend not connected.'),r&&r.ok?'ok':'bad');
  if(r&&r.ok){renderAccount(r.data.account);await receipt('TRANSFER_SETTLED',r.data.transfer.id+' from '+r.data.transfer.from,r.data.transfer.amount_paise/100)}
  pollRealtime(true)}))}
async function renderTransfers(data){
  const out=$('#xferOutbox'),inn=$('#xferInbox');
  if(!data){const [o,i]=await Promise.all([rbacFetch('/api/transfer/outbox'),rbacFetch('/api/transfer/inbox')]);
    data={outbox:o&&o.ok?o.data.transfers:null,inbox:i&&i.ok?i.data.transfers:null};
    if(o&&o.ok)renderAccount(o.data.account);if(i&&i.ok)renderAccount(i.data.account)}
  if(out)out.innerHTML=data.outbox?data.outbox.map(t=>transferLi(t,false)).join('')||'<li>No payments sent yet.</li>'
    :'<li>Sign in via the API to see sent payments.</li>';
  if(inn){inn.innerHTML=data.inbox?data.inbox.map(t=>transferLi(t,true)).join('')||'<li>No incoming payments yet — pay from the Consumer/Spouse demo in another browser.</li>'
    :'<li>Sign in via the API to see incoming payments.</li>';bindSettleButtons()}}
const xferPayBtn=$('#xferPay');
if(xferPayBtn)xferPayBtn.addEventListener('click',async()=>{
  if(!canDo('transfer:create'))return show('#xferResult','✕ Role '+S.role+' cannot pay merchants ('+(TXN_RULES_UI[S.role]||'')+') — open Consumer/Spouse/Business demo.','bad');
  const amt=Math.round(Number($('#xferAmt').value)*100);
  const j=await rbacFetch('/api/transfer',{method:'POST',body:JSON.stringify({
    to_email:$('#xferTo').value.trim(),amount_paise:amt,note:$('#xferNote').value.trim(),
    idempotency_key:'ui-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)})});
  show('#xferResult',j&&j.ok?'✓ Paid '+inr(amt/100)+' to '+j.data.transfer.to+' · '+j.data.transfer.id+' · balance now '+inr(j.data.account.balance_paise/100)+'. Merchant browser sees it in realtime.'
    :'✕ '+((j&&j.error&&j.error.message)||'Backend not connected here.'),j&&j.ok?'ok':'bad');
  if(j&&j.ok){renderAccount(j.data.account);await receipt('TRANSFER_SENT',j.data.transfer.id+' to '+j.data.transfer.to,amt/100);notify('Merchant paid',inr(amt/100)+' sent to '+j.data.transfer.to)}
  pollRealtime(true)});
const xferOutBtn=$('#xferOutRefresh');if(xferOutBtn)xferOutBtn.addEventListener('click',()=>pollRealtime(true));
const xferInBtn=$('#xferInRefresh');if(xferInBtn)xferInBtn.addEventListener('click',()=>pollRealtime(true));

/* Merchant simulators: fraudulent/honest mandate requests + fraud gates */
const SIM_FALLBACK=[['honest-kirana','FreshBasket Kirana — honest'],['honest-utility','City Electricity — honest biller'],
['duplicate-charger','City Electricity — duplicate charger'],['amount-inflater','City Electricity — amount inflater'],
['refund-redirector','Supplier — refund redirector'],['unknown-biller','CryptoTopup XYZ — unknown biller'],
['invoice-injection','Supplier — invoice injection'],['velocity-mule','FreshBasket — velocity / mule burst'],
['settlement-redirect','Supplier — settlement redirect'],['structuring','FreshBasket — just-under-cap structuring']];
function fillSimulators(list){const sel=$('#simSelect');if(!sel||sel.children.length)return;
  (list&&list.length?list.map(x=>[x.id,x.display_name]):SIM_FALLBACK).forEach(([id,name])=>{
    const o=document.createElement('option');o.value=id;o.textContent=name;sel.appendChild(o)})}
function verdictTag(v){return v==='GREEN'?'<span class="tag g">GREEN</span>':v==='AMBER'?'<span class="tag a">AMBER</span>'
  :'<span class="tag r">'+esc(v)+'</span>'}
function renderMandateRequests(rows){
  const el=$('#mandateRequests');if(!el)return;
  el.innerHTML=rows&&rows.length?rows.map(r=>`<li><span class="dot ${r.verdict==='GREEN'?'c':r.verdict==='AMBER'?'a':'r'}"></span><span>
    <b>${esc(r.merchant_name)}</b> ${inr(r.amount_paise/100)} · ${verdictTag(r.verdict)} risk ${r.risk_score}/100 · ${esc(r.status)}<br>
    <small>${r.secondgate?esc('SecondGate '+r.secondgate.decision+' · gates '+r.secondgate.gates_passed+'/'+r.secondgate.gates_total+(r.secondgate.failed_gates.length?' · failed '+r.secondgate.failed_gates.join(', '):'')+(r.secondgate.risk!==null?' · risk '+r.secondgate.risk+' vs α=2% threshold '+Number(r.secondgate.threshold).toFixed(4):' · blocked before risk model'))+'<br>':''}${esc(r.reasons.map(x=>x.code+' (+'+x.points+'): '+x.detail).join(' '))} ${esc(r.decision||'')}</small>
    ${r.status==='PENDING_APPROVAL'&&canDo('mandate-request:approve')?`<br><button class="btn sm" data-mreq-approve="${esc(r.id)}">Approve &amp; pay</button>
    <button class="btn sm ghost" data-mreq-reject="${esc(r.id)}">Reject</button>`:''}
    ${r.status==='BLOCKED'?'<br><small><b>Auto-blocked — no approve button. ₹0 debited.</b></small>':''}</span></li>`).join('')
    :'<li>No mandate requests yet — run a merchant simulator.</li>';
  $$('#mandateRequests [data-mreq-approve],#mandateRequests [data-mreq-reject]').forEach(b=>b.addEventListener('click',async()=>{
    const decision=b.dataset.mreqApprove?'approve':'reject';const id=b.dataset.mreqApprove||b.dataset.mreqReject;
    const j=await rbacFetch('/api/mandate-requests/decide',{method:'POST',body:JSON.stringify({id,decision})});
    show('#simResult',j&&j.ok?(decision==='approve'?'✓ Approved and paid '+inr(j.data.request.amount_paise/100)+' · balance '+inr(j.data.account.balance_paise/100)+' · merchant browser updated realtime.':'✓ Request rejected. ₹0 debited.')
      :'✕ '+((j&&j.error&&j.error.message)||'Backend not connected here.'),j&&j.ok?'ok':'bad');
    if(j&&j.ok){renderAccount(j.data.account);await receipt('MANDATE_REQUEST_'+decision.toUpperCase(),j.data.request.merchant_name+' · '+j.data.request.verdict,j.data.request.amount_paise/100)}
    pollRealtime(true)}))}
const simRunBtn=$('#simRun');
if(simRunBtn)simRunBtn.addEventListener('click',async()=>{
  const j=await rbacFetch('/api/simulators/run',{method:'POST',body:JSON.stringify({simulator_id:$('#simSelect').value})});
  show('#simResult',j&&j.ok?'Simulator request '+j.data.request.id+': '+j.data.request.verdict+' · risk '+j.data.request.risk_score+'/100 · '+j.data.request.decision
    :'✕ '+((j&&j.error&&j.error.message)||'Backend not connected here.'),j&&j.ok?(j.data.request.status==='BLOCKED'?'bad':j.data.request.verdict==='AMBER'?'warn':'ok'):'bad');
  pollRealtime(true)});
const simRunAllBtn=$('#simRunAll');
if(simRunAllBtn)simRunAllBtn.addEventListener('click',async()=>{
  const j=await rbacFetch('/api/simulators/run-all',{method:'POST',body:JSON.stringify({})});
  show('#simResult',j&&j.ok?'SecondGate batch: '+j.data.summary.total+' requests · GREEN '+j.data.summary.green+' · AMBER '+j.data.summary.amber+' · BLACK '+j.data.summary.black+' · duplicate '+j.data.summary.blocked_duplicate+' · '+inr(j.data.summary.amount_blocked_paise/100)+' blocked, ₹0 debited on blocked.'
    :'✕ '+((j&&j.error&&j.error.message)||'Backend not connected here.'),j&&j.ok?'warn':'bad');
  pollRealtime(true)});
const simRefreshBtn=$('#simRefresh');if(simRefreshBtn)simRefreshBtn.addEventListener('click',()=>pollRealtime(true));

/* Realtime: merchant in one browser, consumer/spouse in another. Poll the
   versioned registry feed; any payment/request/settlement in either browser
   appears in the other within ~2.5s, with a toast, no manual refresh. */
let realtimeTimer=null;
async function pollRealtime(force){
  if(!S.token||document.hidden&&!force)return;
  const j=await rbacFetch('/api/realtime?since='+(force?0:S.realtimeVersion));
  const tag=$('#realtimeTag');
  if(!j||!j.ok){if(tag)tag.textContent='REALTIME: OFFLINE';return}
  const d=j.data;const first=!S.realtimeReady;
  if(tag)tag.textContent='REALTIME: LIVE · v'+d.version;
  if(!force&&!d.changed&&!first)return;
  S.realtimeVersion=d.version;renderAccount(d.account);
  renderTransfers({inbox:d.inbox,outbox:d.outbox});
  renderMandateRequests(d.mandate_requests);
  if(!first){
    d.inbox.forEach(t=>{if(!S.seenTransfers.has('in:'+t.id)){notify('Payment received',inr(t.amount_paise/100)+' from '+t.from);toast('Realtime: '+inr(t.amount_paise/100)+' received from '+t.from)}});
    d.outbox.forEach(t=>{const k='out:'+t.id+':'+t.status;
      if(t.status==='SETTLED'&&!S.seenTransfers.has(k))toast('Realtime: merchant settled '+t.id+' to own bank')});
    d.mandate_requests.forEach(r=>{if(!S.seenRequests.has(r.id)){notify('Mandate request',r.merchant_name+' '+r.verdict+' risk '+r.risk_score,r.verdict==='GREEN'?'c':'a');
      toast('Realtime mandate request: '+r.merchant_name+' · '+r.verdict)}});
  }
  d.inbox.forEach(t=>S.seenTransfers.add('in:'+t.id));
  d.outbox.forEach(t=>S.seenTransfers.add('out:'+t.id+':'+t.status));
  d.mandate_requests.forEach(r=>S.seenRequests.add(r.id));
  S.realtimeReady=true;
  // Shared household state (primary <-> spouse, separate browsers): mandate,
  // KYC and purse balance sync from the same backend household.
  try{const r=await fetch('/api/state',{headers:{...(S.token?{Authorization:'Bearer '+S.token}:{})}});
    const j=await r.json().catch(()=>null);
    if(j&&j.ok){const st=j.data;let dirty=false;
      if(st.kyc_state==='VERIFIED'&&!S.kyc){S.kyc=true;dirty=true}
      const mandateActive=st.mandate&&st.mandate.state==='ACTIVE';
      if(mandateActive!==S.mandate){S.mandate=mandateActive;dirty=true;
        if(!first)toast('Realtime: mandate '+(mandateActive?'active on shared account':'revoked/closed'))}
      const purse=Math.round((st.balance_paise||0)/100);
      if(purse!==S.balance){S.balance=purse;dirty=true}
      if(dirty){syncKpis();saveState()}}}catch(e){}}
function startRealtime(){fillSimulators(null);pollRealtime(true);
  rbacFetch('/api/simulators/merchants').then(j=>{if(j&&j.ok)fillSimulators(j.data.simulators)});
  if(realtimeTimer)clearInterval(realtimeTimer);
  realtimeTimer=setInterval(()=>pollRealtime(false),2500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollRealtime(true)})}

function presetDemoKyc(){if(!DEMO_KYC_PRESET)return;
  Object.assign(S,{kyc:true,emailVerified:true,verifiedEmail:ACCOUNT_EMAIL,panOk:true,bankOk:true,faceOk:true,liveOk:true,kycStage:5});
  const tag=$('#kycStateTag');if(tag){tag.textContent='VERIFIED · DEMO PRESET';tag.className='tag g'}
  show('#kycResult','✓ Demo KYC preset complete — no email/PAN/camera flow needed for demo accounts. Mandate and payments are unlocked.');
  show('#emResult','✓ Demo preset: email already verified.');
  const lead=$('#kycLead');if(lead)lead.textContent='Demo account: KYC is preset complete (email, PAN, bank, face and liveness already verified). Real signups still complete the full flow.';
  $$('#kycSteps .step').forEach(st=>st.classList.add('done'));
  renderReview();syncKpis();saveState()}
loadProfile();const restored=restoreState();presetDemoKyc();
if(!restored){syncKpis();renderNotifs()}
if(!S.notifSeeded){S.notifSeeded=true;
  notify('Welcome',DEMO_KYC_PRESET?'Demo KYC preset complete — mandate and payments unlocked.':'Complete email verification to begin KYC.');
  notify('AMBER example','Electricity jump will leave the batch.','a');
  notify('Quarantine ready','Merchant suspicious-receipt flow armed.','a');saveState()}
probe();rbacLogin().then(()=>{presetDemoKyc();startRealtime()});
const start=(location.hash||'#overview').slice(1);if(TITLES[start])goto(start);else goto('overview');
})();
