// Shared marketing-site behaviour: reveal, counters, tabs, FAQ, calculator, auth forms.
const $$=(s,c=document)=>[...c.querySelectorAll(s)];
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.12});
$$('.reveal').forEach(el=>io.observe(el));
$$('[data-count]').forEach(el=>{const end=+el.dataset.count,pre=el.dataset.prefix||'',suf=el.dataset.suffix||'';
 const final=pre+end.toLocaleString('en-IN')+suf;
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){el.textContent=final;return}
 const run=()=>{let cur=0;const step=Math.max(1,Math.round(end/55));const t=setInterval(()=>{cur+=step;if(cur>=end){cur=end;clearInterval(t)}el.textContent=pre+cur.toLocaleString('en-IN')+suf},26)};
 const obs=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){obs.disconnect();run()}}),{threshold:.35});obs.observe(el)});
$$('.meter i[data-w]').forEach(el=>setTimeout(()=>el.style.width=el.dataset.w+'%',350));
$$('.mock .bar i[data-w]').forEach(el=>setTimeout(()=>el.style.width=el.dataset.w+'%',350));
$$('.tabbtn').forEach(b=>b.addEventListener('click',()=>{const g=b.dataset.group;$$('.tabbtn[data-group="'+g+'"]').forEach(x=>x.classList.toggle('on',x===b));$$('.tabpane[data-group="'+g+'"]').forEach(p=>p.classList.toggle('on',p.id===b.dataset.pane))}));
$$('.faq>button').forEach(b=>b.addEventListener('click',()=>b.parentElement.classList.toggle('open')));
// Pricing calculator (illustrative pilot economics)
const calcUsers=document.getElementById('calcUsers'),calcAttach=document.getElementById('calcAttach');
function runCalc(){if(!calcUsers)return;const u=+calcUsers.value,a=+calcAttach.value;document.getElementById('calcUsersVal').textContent=u.toLocaleString('en-IN');document.getElementById('calcAttachVal').textContent='₹'+a;const net=(a-43.19)*u;const el=document.getElementById('calcOut');el.textContent=(net>=0?'₹':'−₹')+Math.abs(Math.round(net)).toLocaleString('en-IN')+' / month';el.style.color=net>=0?'var(--green)':'var(--red)';document.getElementById('calcNote').textContent=(net>=0?'Above':'Below')+' the ≈₹43.19/user/month break-even line: ₹20.97 wallet cost + ₹22.22 servicing, support and compliance = ₹43.19.'}
if(calcUsers){calcUsers.addEventListener('input',runCalc);calcAttach.addEventListener('input',runCalc);runCalc()}
// Help search
const helpSearch=document.getElementById('helpSearch');
if(helpSearch)helpSearch.addEventListener('input',()=>{const q=helpSearch.value.toLowerCase();$$('.faq').forEach(f=>f.style.display=f.textContent.toLowerCase().includes(q)?'':'none')});
// Auth forms (simulated, local only). A session flag gates app.html; changing
// identity clears the previous simulated dashboard state so KYC/balance never
// leak across accounts in the same tab.
function wireForm(id,fn){const f=document.getElementById(id);if(f)f.addEventListener('submit',e=>{e.preventDefault();fn(f)})}
function showResult(id,msg,cls){const r=document.getElementById(id);if(r){r.className='result show '+cls;r.textContent=msg;r.scrollIntoView({block:'nearest',behavior:'smooth'})}}
const emailOk=v=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
function setIdentity({name,email,type}){const prev=(localStorage.getItem('mw_user')||'').toLowerCase();
  const sharedPair=new Set(['demo@lifafa.in','spouse@lifafa.in']);
  const sameSharedAccount=sharedPair.has(prev)&&sharedPair.has(email.toLowerCase());
  if(prev&&prev!==email.toLowerCase()&&!sameSharedAccount){try{sessionStorage.removeItem('lifafa_state_v1')}catch(e){}}
  localStorage.setItem('mw_user',email);localStorage.setItem('mw_name',name);
  localStorage.setItem('mw_type',type||'household');localStorage.setItem('mw_session','1')}
wireForm('loginForm',f=>{const em=f.email.value.trim().toLowerCase(),pw=f.password.value;
  if(!emailOk(em))return showResult('loginResult','Enter a valid email address.','bad');
  if(pw.length<6)return showResult('loginResult','Password must be at least 6 characters in this simulated sign-in.','bad');
  const same=(localStorage.getItem('mw_user')||'').toLowerCase()===em;
  const name=same&&localStorage.getItem('mw_name')?localStorage.getItem('mw_name')
    :em.split('@')[0].replace(/[._-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  const type=same?(localStorage.getItem('mw_type')||'household'):'household';
  setIdentity({name,email:em,type});
  showResult('loginResult','Signed in (simulated). Opening your dashboard…','ok');
  setTimeout(()=>location.href='app.html',500)});
const demoBtn=document.getElementById('demoLogin');
if(demoBtn)demoBtn.addEventListener('click',()=>{
  setIdentity({name:'Ankit Kumar Tiwari',email:'demo@lifafa.in',type:'household'});
  location.href='app.html'});
const consumerBtn=document.getElementById('consumerDemo');
if(consumerBtn)consumerBtn.addEventListener('click',()=>{
  setIdentity({name:'Ankit Kumar Tiwari',email:'demo@lifafa.in',type:'household'});
  location.href='app.html#payments'});
const spouseBtn=document.getElementById('spouseDemo');
if(spouseBtn)spouseBtn.addEventListener('click',()=>{
  setIdentity({name:'Spouse (shared household)',email:'spouse@lifafa.in',type:'spouse'});
  location.href='app.html#payments'});
const merchantBtn=document.getElementById('merchantDemo');
if(merchantBtn)merchantBtn.addEventListener('click',()=>{
  setIdentity({name:'FreshBasket Merchant',email:'merchant@lifafa.in',type:'merchant'});
  location.href='app.html#merchant'});
$$('.seg button').forEach(b=>b.addEventListener('click',()=>{$$('.seg button').forEach(x=>x.classList.toggle('on',x===b));const t=document.getElementById('acctType');if(t)t.value=b.dataset.type}));
wireForm('signupForm',f=>{const el=n=>f.elements.namedItem(n);const name=el('name').value.trim().replace(/\s+/g,' '),em=el('email').value.trim().toLowerCase();
  const mobile=(el('mobile').value||'').replace(/[\s()-]/g,'');
  if(name.length<3||!/^[A-Za-z][A-Za-z .'-]*$/.test(name))return showResult('signupResult','Enter your full name as on PAN (letters only).','bad');
  if(!emailOk(em))return showResult('signupResult','Enter a valid email address — the verification code is emailed there.','bad');
  if(mobile&&!/^(\+91)?[6-9]\d{9}$/.test(mobile))return showResult('signupResult','Mobile looks invalid. Use a 10-digit Indian mobile starting 6–9, or leave it blank.','bad');
  if(el('password').value.length<6)return showResult('signupResult','Password must be at least 6 characters.','bad');
  if(el('password').value!==el('confirm').value)return showResult('signupResult','Passwords do not match.','bad');
  if(!el('consent').checked)return showResult('signupResult','Consent is required to begin simulated onboarding.','warn');
  setIdentity({name,email:em,type:document.getElementById('acctType').value});
  if(mobile)localStorage.setItem('mw_mobile',mobile);else localStorage.removeItem('mw_mobile');
  showResult('signupResult','Account created (simulated). Next: identity verification in the dashboard.','ok');
  setTimeout(()=>location.href='app.html#kyc',700)});

// Integration status (developers page): live from /api/integrations/status,
// labelled static fallback when the API is absent (local preview).
const intgEl=document.getElementById('integrationsStatus');
if(intgEl&&window.LifafaAPI)LifafaAPI.renderInto(intgEl);
