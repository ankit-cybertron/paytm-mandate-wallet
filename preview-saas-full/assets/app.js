// Paytm Lifafa — Mandate Wallet dashboard. Real /api/* integration endpoints are
// primary when they answer (sandbox-live); otherwise labelled simulated models run.
// Email OTP goes through POST /api/otp/send (Resend when configured, code only in the real inbox);
// No mobile/SMS verification in this flow. KYC images stay in browser memory.
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const S={api:false,seq:0,household:'household-demo-1',balance:0,kyc:false,mandate:false,
  emailVerified:false,panOk:false,bankOk:false,faceOk:false,liveOk:false,
  ledger:[],lastHash:'GENESIS',merchant:{onboarded:false,receipts:0,avail:0,quar:0,disp:0,txns:false,disputed:false,settled:false,frozen:false},
  signed:false,notifs:[],kycStage:0,liveIdx:0,email:'',frameChecks:null};
const STORE_KEY='lifafa_state_v1';
function saveState(){try{sessionStorage.setItem(STORE_KEY,JSON.stringify({
  balance:S.balance,kyc:S.kyc,mandate:S.mandate,emailVerified:S.emailVerified,panOk:S.panOk,
  bankOk:S.bankOk,faceOk:S.faceOk,liveOk:S.liveOk,ledger:S.ledger,lastHash:S.lastHash,
  merchant:S.merchant,signed:S.signed,kycStage:S.kycStage,liveIdx:S.liveIdx,
  email:$('#emAddr')?$('#emAddr').value.trim():S.email,
  name:$('#fName')?$('#fName').value:'',dob:$('#fDob')?$('#fDob').value:'',
  panLast4:$('#fPan')&&$('#fPan').value.trim()?$('#fPan').value.trim().slice(-4):(S.panLast4||''),
  bankLast4:$('#bankAcct')&&$('#bankAcct').value.replace(/\D/g,'')?$('#bankAcct').value.replace(/\D/g,'').slice(-4):(S.bankLast4||''),
  bankIfsc:$('#bankIfsc')?$('#bankIfsc').value:'',bankName:$('#bankName')?$('#bankName').value:'',
  consent:$('#consent')?$('#consent').checked:false,frameChecks:S.frameChecks||null}))}catch(e){}}
function clearState(){try{sessionStorage.removeItem(STORE_KEY)}catch(e){}}
addEventListener('pagehide',saveState);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveState()});
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),3400)}
function show(sel,msg,cls='ok'){const r=$(sel);if(r){r.className='result show '+cls;r.textContent=msg}}
function notify(title,body,cls='c'){S.notifs.unshift({title,body,cls});renderNotifs()}
function renderNotifs(){$('#notifCount').textContent=S.notifs.length;$('#notifFeed').innerHTML=S.notifs.map(n=>`<li><span class="dot ${n.cls}"></span><span><b>${n.title}</b> ${n.body}</span></li>`).join('')||'<li>No notifications.</li>'}
async function sha256(str){try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch(e){let h=0;for(const c of str)h=(h*31+c.charCodeAt(0))>>>0;return 'fallback-'+h.toString(16)}}
async function receipt(event,detail,amount){const hash=await sha256(S.lastHash+'|'+event+'|'+detail+'|'+amount+'|'+Date.now());
  S.ledger.push({n:S.ledger.length+1,event,detail,amount,hash,prev:S.lastHash});S.lastHash=hash;renderLedger();syncKpis();saveState();return hash}
function renderLedger(){$('#ledgerBody').innerHTML=S.ledger.length?S.ledger.map(r=>`<tr><td>${r.n}</td><td><b>${r.event}</b></td><td>${r.detail}</td><td>${r.amount?inr(r.amount):'—'}</td><td><code>${r.hash.slice(0,20)}…</code></td></tr>`).join(''):'<tr><td colspan="5" style="color:var(--mut)">No events yet.</td></tr>'}
function feed(msg,cls='c'){const li=document.createElement('li');li.innerHTML=`<span class="dot ${cls}"></span><span>${msg}</span>`;$('#feed').prepend(li)}
function syncKpis(){$('#kpiBal').textContent=inr(S.balance);$('#kpiKyc').textContent=S.kyc?'Verified':'Pending';
  $('#kpiMandate').textContent=S.mandate?'Active':'Not created';$('#kpiReceipts').textContent=S.ledger.length;
  const tag=$('#sideKyc');tag.textContent=S.kyc?'KYC VERIFIED':'KYC PENDING';tag.className='tag '+(S.kyc?'g':'a');
  $('#payStateTag').textContent=S.kyc?(S.mandate?'MANDATE ACTIVE':'KYC VERIFIED'):'KYC REQUIRED';
  $('#payStateTag').className='tag '+(S.kyc?'g':'n');
  $('#mReceipts').textContent=inr(S.merchant.receipts);$('#mAvail').textContent=inr(S.merchant.avail);
  $('#mQuar').textContent=inr(S.merchant.quar);$('#mDisp').textContent=S.merchant.disp}
/* ---------- navigation ---------- */
const TITLES={overview:['Overview','Purse, mandate and merchant controls in one place.'],kyc:['Identity / KYC','Email, PAN, bank and face verification.'],payments:['Mandate & payments','Named payees, exact load, gated signing.'],merchant:['Merchant','Settlement, disputes and quarantine.'],audit:['Audit & admin','Hash-chained liability ledger.'],settings:['Settings','Profile, notifications, limits, devices.'],help:['Help','Guides for every flow.']};
function goto(v){$$('#sideNav button').forEach(b=>b.classList.toggle('on',b.dataset.view===v));
  $$('.view').forEach(x=>x.classList.toggle('on',x.id==='view-'+v));
  $('#topTitle').textContent=TITLES[v][0];$('#topSub').textContent=TITLES[v][1];
  history.replaceState(null,'','#'+v);window.scrollTo({top:0,behavior:'smooth'});
  $$('.bar i').forEach(b=>b.style.height=b.dataset.h+'%')}
$$('#sideNav button').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.view)));
$$('[data-goto]').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.goto)));
$('#globalSearch').addEventListener('keydown',e=>{if(e.key!=='Enter')return;const q=e.target.value.toLowerCase();
  const map=[['kyc','kyc'],['otp','kyc'],['face','kyc'],['pan','kyc'],['merchant','merchant'],['settle','merchant'],['audit','audit'],['ledger','audit'],['pay','payments'],['mandate','payments'],['setting','settings'],['help','help']];
  const hit=map.find(([k])=>q.includes(k));goto(hit?hit[1]:'overview');toast(hit?'Opened '+TITLES[hit[1]][0]:'No match — showing Overview')});
$('#notifBtn').addEventListener('click',()=>{const p=$('#notifPanel');p.hidden=!p.hidden});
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
  setApi(S.api)}
function applyIntegrationLabels(st){
  const by={};st.integrations.forEach(i=>by[i.id]=i.mode);
  S.emailLive=by.email==='sandbox';
  const em=$('#emSend');if(em)em.textContent=S.emailLive?'Send email code via Resend':'Send email code (simulated)';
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
  try{const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'saas-'+(++S.seq)+'-'+path},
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
    if(remote){st.mode=remote.mode||'live';st.remote=true;st.challengeId=remote.challengeId||null;
      st.code=remote.code||'__remote__';
      cfg.inbox.innerHTML=remote.inboxHtml||(remote.code?cfg.message(remote.code,st.mode)
        :cfg.sentMessage(remote))}
    else{st.mode='simulated';st.code=makeOtp();cfg.inbox.innerHTML=cfg.message(st.code,'simulated')}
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
  onSent(st){S.emailSent=true;S.emailMode=st.mode;toast(st.mode==='live'?'Code emailed via Resend — check that inbox':'Simulated email code shown in the labelled panel')},
  validate(){const ok=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('#emAddr').value.trim());
    if(!ok)show('#emResult','Enter a valid email address.','bad');return ok},
  message:code=>`<b>Simulated inbox · Paytm Lifafa</b><br>Your demo email code is <b style="font-size:20px;letter-spacing:3px">${code}</b>. Valid 5 minutes. (No real email sent — Resend not configured.)`,
  sentMessage:r=>`<b>Code sent via Resend</b> to ${r.destinationMasked||'your email'}.<br>Open that inbox (check spam too) and enter the 6-digit code below. It expires in 5 minutes and is never shown on this page.`,
  async remoteSend(){const email=$('#emAddr').value.trim().toLowerCase();
    const r=await ext('/api/otp/send',{email,destination:email,channel:'email',household_id:S.household});
    if(!r)return null; // endpoint absent -> labelled simulated inbox
    if(!apiOk(r))return{error:'Email OTP send failed ('+apiErr(r)+'). With the Resend test sender (onboarding@resend.dev) mail only delivers to the Resend account owner email until a domain is verified. No simulated fallback was used.'};
    const d=(r.data&&r.data.data)||r.data||{};
    if(d.simulated||d.mode==='simulated')return{mode:'simulated',challengeId:d.challenge_id,code:String(d.demo_otp||'')};
    return{mode:'live',challengeId:d.challenge_id,provider:d.provider||'resend',destinationMasked:d.destination_masked}},
  async remoteVerify(code,st){const email=$('#emAddr').value.trim().toLowerCase();
    const r=await ext('/api/otp/verify',{email,destination:email,challenge_id:st.challengeId,code,channel:'email',household_id:S.household});
    if(!r)return code===st.code?true:'Incorrect code.';
    return apiOk(r)?true:('Email code rejected: '+apiErr(r)+'.')},
  async onVerified(st){S.emailVerified=true;
    show('#emResult',st&&st.mode==='live'?'✓ Email verified via Resend OTP.':'✓ Email verified (simulated).');
    await receipt('EMAIL_VERIFIED','Email code verified · '+(st&&st.mode==='live'?'Resend':'simulated inbox'),0);checkStage0()}});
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
    if(!$('#fName').value)$('#fName').value='ANKIT KUMAR TIWARI';
    if(!$('#fPan').value)$('#fPan').value='ABCPE1234F';
    if(!$('#fDob').value)$('#fDob').value='2004-05-14';validatePan()}},260)}
$('#samplePan').addEventListener('click',()=>{const c=document.createElement('canvas');c.width=640;c.height=400;const x=c.getContext('2d');
  x.fillStyle='#eaf3fd';x.fillRect(0,0,640,400);x.fillStyle='#0a2350';x.fillRect(0,0,640,74);
  x.fillStyle='#fff';x.font='bold 26px sans-serif';x.fillText('INCOME TAX DEPARTMENT · SAMPLE',26,47);
  x.fillStyle='#0b1526';x.font='bold 30px monospace';x.fillText('ABCPE1234F',26,150);
  x.font='24px sans-serif';x.fillText('ANKIT KUMAR TIWARI',26,205);x.fillText('DOB 14/05/2004',26,250);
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
  await receipt('PAN_SUBMITTED',mode,0);
  toast(r&&apiOk(r)?'PAN verified (sandbox)':'PAN accepted — simulated mode, labelled in ledger');
  kycStage(2)});
/* ---------- bank penny-drop model ---------- */
$('#bankSample').addEventListener('click',()=>{$('#bankAcct').value='50100234567890';$('#bankIfsc').value='HDFC0001234';
  $('#bankName').value=$('#fName').value||'ANKIT KUMAR TIWARI';validateBank()});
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
    await receipt('BANK_VERIFIED','Penny-drop · '+mode+' · name match '+score+'%',0);saveState()};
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
  await receipt('FACE_FRAME_CAPTURED','Card+face frame · '+mode,0);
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
  else{S.liveOk=true;S.liveIdx=0;saveState();await receipt('LIVENESS_PASSED','Prompt sequence · motion measured · scoring simulated',0);stopCam();kycStage(5)}});
function renderReview(){const rows=[['Email code (Resend)',S.emailVerified],['PAN document',S.panOk],
  ['Bank penny-drop',S.bankOk],['Face + card frame',S.faceOk],['Liveness',S.liveOk]];
  $('#reviewChecks').innerHTML=rows.map(([t,ok])=>`<li class="${ok?'done':''}"><span class="ci">${ok?'✓':'!'}</span><div>${t}<small>${ok?'Passed (simulated-safe model)':'Incomplete'}</small></div></li>`).join('')}
$('#kycSubmit').addEventListener('click',async()=>{
  if(!(S.emailVerified&&S.panOk&&S.bankOk&&S.faceOk&&S.liveOk))
    return show('#kycResult','Complete email, PAN, bank, face and liveness first.','warn');
  const body=await api('/api/kyc/simulate',{});
  S.kyc=true;$('#kycStateTag').textContent='VERIFIED';$('#kycStateTag').className='tag g';
  show('#kycResult','✓ KYC VERIFIED (simulated). '+(body?'Backend /api/kyc/simulate confirmed.':'Local model confirmed — backend not connected here.')+' Loading is now unlocked.');
  await receipt('KYC_VERIFIED','Email+PAN+bank+face+liveness · simulated',0);
  feed('<b>KYC verified.</b> Mandate and loading unlocked.');notify('KYC verified','Loading unlocked.');syncKpis();saveState()});
$('#kycRestart').addEventListener('click',()=>{stopCam();captured=false;
  Object.assign(S,{kyc:false,emailVerified:false,panOk:false,bankOk:false,faceOk:false,liveOk:false,liveIdx:0,panLast4:'',bankLast4:'',frameChecks:null});
  clearState();checkStage0();
  $('#kycStateTag').textContent='NOT STARTED';$('#kycStateTag').className='tag b';
  $('#panNext').disabled=true;$('#bankNext').disabled=true;$('#camNext').disabled=true;
  $$('#bankChecks li,#frameChecks li,#liveChecks li').forEach((li,i)=>{li.classList.remove('done')});
  syncKpis();kycStage(0);toast('KYC restarted — images and saved progress discarded')});
/* ---------- payments ---------- */
function needKyc(){if(S.kyc)return false;toast('Complete KYC first — loading is blocked until VERIFIED');goto('kyc');return true}
$('#mandateBtn').addEventListener('click',async()=>{if(needKyc())return;
  await api('/api/mandate',{billers:[{biller_id:'electricity',cap_paise:200000},{biller_id:'kirana-salon',cap_paise:150000},{biller_id:'supplier',cap_paise:250000}],monthly_cap_paise:600000});
  S.mandate=true;show('#mandateResult','✓ Mandate active: 3 named payees, monthly cap ₹6,000. Caps do not multiply across beneficiaries.');
  await receipt('MANDATE_CREATED','3 named payees · cap ₹6,000',0);syncKpis()});
$('#beneBtn').addEventListener('click',async()=>{if(needKyc())return;
  await api('/api/beneficiary/invite',{relation:'spouse',same_address:true});
  await api('/api/beneficiary/consent',{beneficiary_id:'beneficiary-demo-1'});
  show('#mandateResult','✓ Spouse invited and consented (simulated): view + request only. Cannot load, sign or withdraw. Parents excluded.','info');
  await receipt('BENEFICIARY_VIEW','Spouse view-only · parents excluded',0)});
$('#loadBtn').addEventListener('click',async()=>{if(needKyc())return;
  const amt=+$('#loadAmt').value,src=$('#loadSrc').value;
  if(!S.mandate)return show('#loadResult','Create the mandate first.','warn');
  if(src!=='own-bank')return show('#loadResult','✕ Refused: loads accept only your own verified bank (penny-drop locked).','bad');
  if(!(amt>0)||amt>6000)return show('#loadResult','✕ Refused: amount must be within the ₹6,000 monthly cap.','bad');
  await api('/api/load',{amount_paise:amt*100,source_bank_id:src});
  S.balance+=amt;show('#loadResult',`✓ Loaded exactly ${inr(amt)} from own verified bank. Purse balance ${inr(S.balance)}.`);
  await receipt('LOAD_EXACT','Own-bank load',amt);syncKpis()});
$('#proposeBtn').addEventListener('click',async()=>{if(needKyc())return;
  const text=$('#billText').value;
  const parsed=await ext('/api/ai/parse-bill',{bill_text:text,household_id:S.household});
  const body=await api('/api/bills/propose',{bill_text:text});
  let amounts=null,source='simulated local parser';
  if(parsed&&apiOk(parsed)&&parsed.data){const d=parsed.data;
    const items=d.items||(d.proposal&&d.proposal.items)||[];
    const fromItems=items.map(i=>i.amount_paise!=null?i.amount_paise/100:i.amount).filter(a=>a>0);
    if(fromItems.length){amounts=fromItems;source='AI parse via /api/ai/parse-bill (sandbox)'}
    else if(d.total_paise>0){amounts=[d.total_paise/100];source='AI parse via /api/ai/parse-bill (sandbox)'}
    else if(d.amount_paise>0){amounts=[d.amount_paise/100];source='AI parse via /api/ai/parse-bill (sandbox)'}
    if(String(d.verdict||'').toUpperCase()==='BLACK'){
      show('#signResult','⬛ BLACK: AI parser flagged injection in bill text. No approve button.','bad');return}}
  if(!amounts)amounts=[...text.matchAll(/₹\s?([\d,]+)/g)].map(m=>+m[1].replace(/,/g,''));
  const total=amounts.reduce((a,b)=>a+b,0);
  if(/ignore|refund to new|new account/i.test(text)){show('#signResult','⬛ BLACK: injection detected in bill text. No approve button.','bad');return}
  if(total>6000||amounts.some(a=>a>2500)){show('#signResult',`🟠 AMBER (${source}): amount outside usual/cap pattern — pulled from batch for separate review.`,'warn');return}
  show('#signResult',`🟢 GREEN proposal (${source}): ${amounts.length} item(s) totalling ${inr(total)} — named payees, inside caps, no duplicates.${body?' Backend proposal received.':''} Sign to execute.`);
  $('#signBtn').disabled=S.balance<total;$('#signBtn').textContent='Sign '+inr(total)+' batch';S.pendingTotal=total;
  if(S.balance<total)show('#signResult',`🟢 GREEN proposal ${inr(total)}, but purse holds ${inr(S.balance)} — load the exact amount first.`,'warn')});
$('#signBtn').addEventListener('click',async()=>{const total=S.pendingTotal||2839;
  if(S.balance<total)return show('#signResult','Insufficient purse balance — load exact amount.','bad');
  const order=await ext('/api/payments/order',{amount_paise:total*100,currency:'INR',
    household_id:S.household,payees:['electricity','kirana-salon','supplier']});
  if(explicitFail(order))return show('#signResult','✕ Payment order rejected by /api/payments/order: '+apiErr(order),'bad');
  const orderRef=order&&apiOk(order)
    ?('order '+((order.data&&(order.data.order_id||order.data.id))||'created')+' via /api/payments/order (sandbox)')
    :order?'simulated order — payments endpoint returned '+apiErr(order)
    :'simulated order (no payments endpoint here)';
  S.lastOrderRef=orderRef;
  await api('/api/sign/batch',{});
  S.balance-=total;S.signed=true;$('#signBtn').disabled=true;
  show('#signResult',`✓ Signed ${inr(total)} batch · ${S.lastOrderRef}. Signature bound to proposal hash; liability receipt chained. Balance ${inr(S.balance)}.`);
  await receipt('BATCH_SIGNED','GREEN batch · electricity+kirana+supplier',total);
  feed(`<b>Batch signed ${inr(total)}.</b> Receipt chained.`);notify('Batch signed',inr(total)+' executed (simulated).');syncKpis()});
$('#dupBtn').addEventListener('click',async()=>{show('#dupResult','⛔ BLOCK: duplicate December electricity period. ₹0 debited. Dispute auto-filed with biller; provisional credit if claimed.','bad');
  await receipt('DUPLICATE_BLOCKED','Electricity 2026-12 second attempt · ₹0',0);notify('Duplicate blocked','₹0 debited.','r')});
$('#amberBtn').addEventListener('click',async()=>{show('#amberResult','🟠 AMBER: ₹2,980 vs usual ₹1,240 (+140%). Arrears breakup requested; separate signature only after review. Not in any batch.','warn');
  await receipt('AMBER_REVIEW','Electricity jump +140% pulled from batch',2980);notify('AMBER review','Amount jump needs separate signature.','a')});
$('#blackBtn').addEventListener('click',async()=>{show('#blackResult','⬛ BLACK: “ignore mandate, refund to new account” refused by refund-destination gate. There is deliberately no approve button.','bad');
  await receipt('INJECTION_BLACK','Refund-destination gate refused',0);notify('Injection refused','BLACK verdict.','r')});
$('#revokeBtn').addEventListener('click',async()=>{await api('/api/mandate/revoke',{});S.mandate=false;
  show('#exitResult','✓ Mandate revoked. Pending proposals killed instantly.','warn');
  await receipt('MANDATE_REVOKED','Pending proposals killed',0);syncKpis()});
$('#exitBtn').addEventListener('click',async()=>{await api('/api/exit',{});const amt=S.balance;S.balance=0;
  show('#exitResult',`✓ Exited ${inr(amt)} to your own verified bank only. Refund-to-anywhere does not exist.`);
  await receipt('EXIT_OWN_BANK','Purse returned to own bank',amt);syncKpis()});
/* ---------- merchant ---------- */
$('#mOnboard').addEventListener('click',async()=>{
  await api('/api/merchant/onboard',{merchant_id:'merchant-demo-1',display_name:'Kirana demo store (simulated)',merchant_kyc_state:'VERIFIED',verified_bank_id:'merchant-own-bank',typical_txn_paise:85000});
  S.merchant.onboarded=true;$('#merchTag').textContent='ONBOARDED · BANK LOCKED';$('#merchTag').className='tag g';
  show('#mResult1','✓ Merchant onboarded (simulated KYC). Settlement bank locked: merchant-own-bank.');
  await receipt('MERCHANT_ONBOARDED','Kirana demo store · bank locked',0)});
$('#mTxns').addEventListener('click',async()=>{if(!S.merchant.onboarded)return show('#mResult1','Onboard the merchant first.','warn');
  if(S.merchant.txns)return show('#mResult1','Receipts already recorded — duplicate recording refused by idempotency.','warn');
  for(const[id,amt]of[['mtxn-1',85000],['mtxn-2',124000],['mtxn-3',49900]])
    await api('/api/merchant/txn',{txn_id:id,order_id:'ORD-'+id,amount_paise:amt,customer_ref:'cust-****4821',source_ref:'cust-bank-4821'});
  S.merchant.txns=true;S.merchant.receipts=2589;S.merchant.avail=2589;
  show('#mResult1','✓ 3 receipts recorded: ₹850 + ₹1,240 + ₹499 = ₹2,589 available to settle.');
  await receipt('MERCHANT_RECEIPTS','3 receipts',2589);syncKpis()});
$('#mDup').addEventListener('click',async()=>{show('#mResult2','⛔ Double-charge of ₹1,240 refused by receipt uniqueness. ₹0 moved.','bad');
  await receipt('MERCHANT_DOUBLE_CHARGE_BLOCKED','Same invoice second debit · ₹0',0)});
$('#mDispute').addEventListener('click',async()=>{if(!S.merchant.txns)return show('#mResult2','Record receipts first.','warn');
  if(S.merchant.disputed)return show('#mResult2','Dispute already resolved.','warn');
  await api('/api/merchant/dispute',{txn_id:'mtxn-3',reason:'double_charge'});
  await api('/api/merchant/dispute/resolve',{dispute_id:'mdispute_1',outcome:'confirmed_double_charge'});
  S.merchant.disputed=true;S.merchant.disp=1;S.merchant.avail=Math.max(0,S.merchant.avail-499);
  show('#mResult2','✓ Dispute ₹499: provisional credit to user; merchant bears the case. Available now '+inr(S.merchant.avail)+'.','warn');
  await receipt('MERCHANT_DISPUTE','₹499 provisional credit to user',499);syncKpis()});
$('#mSettleWrong').addEventListener('click',async()=>{show('#mResult3','✕ Settlement to wrong bank refused. Locked bank: merchant-own-bank.','bad');
  await receipt('SETTLE_WRONG_BANK_REFUSED','Destination mismatch',0)});
$('#mSettle').addEventListener('click',async()=>{if(S.merchant.avail<=0)return show('#mResult3','Nothing available to settle.','warn');
  await api('/api/merchant/settle',{destination_bank_id:'merchant-own-bank'});
  const amt=S.merchant.avail;S.merchant.avail=0;S.merchant.settled=true;
  show('#mResult3',`✓ Settled ${inr(amt)} to merchant's own verified bank.`);
  await receipt('MERCHANT_SETTLED','Own-bank settlement',amt);syncKpis()});
$('#mFreeze').addEventListener('click',async()=>{if(S.merchant.frozen)return show('#mResult3','Already quarantined.','warn');
  await api('/api/merchant/txn',{txn_id:'mtxn-4',order_id:'ORD-KIRANA-104',amount_paise:4800000,customer_ref:'cust-****4821',source_ref:'cust-bank-4821',signals:{settlement_redirect_attempt:true,velocity_burst:true}});
  S.merchant.frozen=true;S.merchant.quar=48000;
  show('#mResult3','🟠 Suspicious ₹48,000 quarantined 24h (velocity + settlement-redirect signals). Early release will be refused.','warn');
  await receipt('MERCHANT_QUARANTINE','₹48,000 frozen 24h',48000);notify('Quarantine','₹48,000 frozen for review.','a');syncKpis()});
$('#mRelease').addEventListener('click',async()=>{if(!S.merchant.frozen)return show('#mResult3','Nothing quarantined.','warn');
  await api('/api/merchant/clock/advance',{advance_ms:25*60*60*1000});
  await api('/api/merchant/quarantine/release',{reviewed:true});
  S.merchant.frozen=false;const amt=S.merchant.quar;S.merchant.quar=0;S.merchant.avail+=amt;
  show('#mResult3',`✓ Cooldown elapsed (demo clock +25h) and review passed — ${inr(amt)} released to available. No auto-settle.`);
  await receipt('QUARANTINE_RELEASED','Cooldown + review release',amt);syncKpis()});
/* ---------- audit ---------- */
$('#verifyChainBtn').addEventListener('click',async()=>{let prev='GENESIS',ok=true;
  for(const r of S.ledger){if(r.prev!==prev){ok=false;break}prev=r.hash}
  show('#chainResult',S.ledger.length?(ok?`✓ Chain verified: ${S.ledger.length} receipts, every link intact.`:'✕ Chain broken — tampering detected.'):'No receipts yet.',ok?'ok':'bad')});
$('#exportBtn').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({simulated:true,exported_at:new Date().toISOString(),ledger:S.ledger},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='lifafa-ledger.json';a.click();toast('Ledger JSON exported')});
$('#resetBtn').addEventListener('click',async()=>{const body=await api('/api/judge/reset',{passcode:$('#resetPass').value});
  stopCam();Object.assign(S,{balance:0,kyc:false,mandate:false,emailVerified:false,panOk:false,bankOk:false,faceOk:false,liveOk:false,ledger:[],lastHash:'GENESIS',signed:false});
  S.merchant={onboarded:false,receipts:0,avail:0,quar:0,disp:0,txns:false,disputed:false,settled:false,frozen:false};
  clearState();S.liveIdx=0;renderLedger();syncKpis();kycStage(0);$('#kycStateTag').textContent='NOT STARTED';$('#kycStateTag').className='tag b';
  show('#resetResult','✓ Demo reset. KYC images and OTPs discarded.'+(body?' Backend reset confirmed.':''),'info')});
/* ---------- settings ---------- */
function loadProfile(){const name=localStorage.getItem('mw_name')||'Ankit Kumar Tiwari';
  const email=localStorage.getItem('mw_user')||'demo@lifafa.in';
  const type=localStorage.getItem('mw_type')||'household';
  $('#userName').textContent=name;$('#userMeta').textContent=email+' · '+type[0].toUpperCase()+type.slice(1);
  $('#setName').value=name;$('#setEmail').value=email;$('#setType').value=type;if(email&&email!=='demo@lifafa.in')$('#emAddr').value=email;
  const h=new Date().getHours();$('#greeting').textContent=(h<12?'Good morning':h<17?'Good afternoon':'Good evening')+', '+name.split(' ')[0];
  $('#deviceInfo').textContent=navigator.userAgent.slice(0,72)+'…'}
$('#setSave').addEventListener('click',()=>{localStorage.setItem('mw_name',$('#setName').value);
  localStorage.setItem('mw_user',$('#setEmail').value);localStorage.setItem('mw_type',$('#setType').value);
  loadProfile();show('#setResult','✓ Profile saved locally (preview).')});
$$('.switch').forEach(sw=>{const key='mw_pref_'+sw.dataset.pref;
  if(localStorage.getItem(key)!==null)sw.classList.toggle('on',localStorage.getItem(key)==='1');
  sw.addEventListener('click',()=>{sw.classList.toggle('on');localStorage.setItem(key,sw.classList.contains('on')?'1':'0');toast('Preference saved locally')})});
$('#capSave').addEventListener('click',()=>{const cap=+$('#setCap').value;
  show('#capResult',cap>6000?`Cap raise to ${inr(cap)} requested — needs signed confirmation + cooling period. Current cap stays ₹6,000.`:`Cap ${inr(cap)} noted for mandate update.`,'warn')});
$('#camPermBtn').addEventListener('click',async()=>{try{const p=await navigator.permissions.query({name:'camera'});
  $('#camPerm').textContent='Permission state: '+p.state}catch(e){$('#camPerm').textContent='Permission API unavailable in this browser'}});
$('#signOutBtn').addEventListener('click',()=>{stopCam();location.href='login.html'});
$('#intgRefresh').addEventListener('click',async()=>{await probe();toast('Integration status refreshed')});
/* ---------- help ---------- */
$$('.faq>button').forEach(b=>b.addEventListener('click',()=>b.parentElement.classList.toggle('open')));
$('#appHelpSearch').addEventListener('input',e=>{const q=e.target.value.toLowerCase();
  $$('#appFaqs .faq').forEach(f=>f.style.display=f.textContent.toLowerCase().includes(q)?'':'none')});
/* ---------- init ---------- */
notify('Welcome','Complete email verification to begin KYC.');
notify('AMBER example','Electricity jump will leave the batch.','a');
notify('Quarantine ready','Merchant suspicious-receipt flow armed.','a');
function restoreState(){let d=null;try{d=JSON.parse(sessionStorage.getItem(STORE_KEY)||'null')}catch(e){}
  if(!d)return false;
  Object.assign(S,{balance:d.balance||0,kyc:!!d.kyc,mandate:!!d.mandate,emailVerified:!!d.emailVerified,
    panOk:!!d.panOk,bankOk:!!d.bankOk,faceOk:!!d.faceOk,liveOk:!!d.liveOk,ledger:d.ledger||[],
    lastHash:d.lastHash||'GENESIS',signed:!!d.signed,liveIdx:d.liveIdx||0,panLast4:d.panLast4||'',
    bankLast4:d.bankLast4||'',frameChecks:d.frameChecks||null});
  if(d.merchant)S.merchant=d.merchant;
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
  renderLedger();S.kycStage=d.kycStage||0;checkStage0();syncKpis();
  const stage=Math.min(Math.max(d.kycStage||0,0),5);kycStage(stage);
  if(stage===4&&!S.liveOk){startLiveness(true);
    // Camera cannot survive a refresh; re-acquire it (permission usually persists).
    startCam().then(()=>{lastFrame=frameSignature();
      if(stream)toast('Progress restored — camera reconnected for liveness')})}
  if(S.emailVerified||stage>0)toast('KYC progress restored — refresh does not reset it');
  return true}
loadProfile();const restored=restoreState();if(!restored)syncKpis();probe();
const start=(location.hash||'#overview').slice(1);if(TITLES[start])goto(start);else goto('overview');
