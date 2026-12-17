// Shared marketing-site behaviour: reveal, counters, tabs, FAQ, calculator, auth forms.
const $$=(s,c=document)=>[...c.querySelectorAll(s)];
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.12});
$$('.reveal').forEach(el=>io.observe(el));
$$('[data-count]').forEach(el=>{const end=+el.dataset.count,pre=el.dataset.prefix||'',suf=el.dataset.suffix||'';let cur=0;const step=Math.max(1,Math.round(end/55));const t=setInterval(()=>{cur+=step;if(cur>=end){cur=end;clearInterval(t)}el.textContent=pre+cur.toLocaleString('en-IN')+suf},26)});
$$('.meter i[data-w]').forEach(el=>setTimeout(()=>el.style.width=el.dataset.w+'%',350));
$$('.mock .bar i[data-w]').forEach(el=>setTimeout(()=>el.style.width=el.dataset.w+'%',350));
$$('.tabbtn').forEach(b=>b.addEventListener('click',()=>{const g=b.dataset.group;$$('.tabbtn[data-group="'+g+'"]').forEach(x=>x.classList.toggle('on',x===b));$$('.tabpane[data-group="'+g+'"]').forEach(p=>p.classList.toggle('on',p.id===b.dataset.pane))}));
$$('.faq>button').forEach(b=>b.addEventListener('click',()=>b.parentElement.classList.toggle('open')));
// Pricing calculator (illustrative pilot economics)
const calcUsers=document.getElementById('calcUsers'),calcAttach=document.getElementById('calcAttach');
function runCalc(){if(!calcUsers)return;const u=+calcUsers.value,a=+calcAttach.value;document.getElementById('calcUsersVal').textContent=u.toLocaleString('en-IN');document.getElementById('calcAttachVal').textContent='₹'+a;const net=(a-43.19)*u;const el=document.getElementById('calcOut');el.textContent=(net>=0?'₹':'−₹')+Math.abs(Math.round(net)).toLocaleString('en-IN')+' / month';el.style.color=net>=0?'var(--green)':'var(--red)';document.getElementById('calcNote').textContent=net>=0?'Above the ≈₹43.19/user/month break-even line (wallet cost ₹20.97 + servicing).':'Below break-even: attach revenue must clear ≈₹43.19/user/month before this scales.'}
if(calcUsers){calcUsers.addEventListener('input',runCalc);calcAttach.addEventListener('input',runCalc);runCalc()}
// Help search
const helpSearch=document.getElementById('helpSearch');
if(helpSearch)helpSearch.addEventListener('input',()=>{const q=helpSearch.value.toLowerCase();$$('.faq').forEach(f=>f.style.display=f.textContent.toLowerCase().includes(q)?'':'none')});
// Auth forms (simulated, local only)
function wireForm(id,fn){const f=document.getElementById(id);if(f)f.addEventListener('submit',e=>{e.preventDefault();fn(f)})}
function showResult(id,msg,cls){const r=document.getElementById(id);if(r){r.className='result show '+cls;r.textContent=msg}}
wireForm('loginForm',f=>{const em=f.email.value.trim(),pw=f.password.value;if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))return showResult('loginResult','Enter a valid email address.','bad');if(pw.length<6)return showResult('loginResult','Password must be at least 6 characters in this simulated sign-in.','bad');showResult('loginResult','Signed in (simulated). Opening your dashboard…','ok');localStorage.setItem('mw_user',em);setTimeout(()=>location.href='app.html',700)});
const demoBtn=document.getElementById('demoLogin');
if(demoBtn)demoBtn.addEventListener('click',()=>{localStorage.setItem('mw_user','demo@lifafa.in');location.href='app.html'});
$$('.seg button').forEach(b=>b.addEventListener('click',()=>{$$('.seg button').forEach(x=>x.classList.toggle('on',x===b));const t=document.getElementById('acctType');if(t)t.value=b.dataset.type}));
wireForm('signupForm',f=>{const name=f.name.value.trim(),em=f.email.value.trim();if(name.length<3)return showResult('signupResult','Enter your full name as on PAN.','bad');if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))return showResult('signupResult','Enter a valid email address.','bad');if(!f.consent.checked)return showResult('signupResult','Consent is required to begin simulated onboarding.','warn');showResult('signupResult','Account created (simulated). Next: identity verification in the dashboard.','ok');localStorage.setItem('mw_user',em);localStorage.setItem('mw_name',name);localStorage.setItem('mw_type',document.getElementById('acctType').value);setTimeout(()=>location.href='app.html#kyc',900)});

// Integration status (developers page): live from /api/integrations/status,
// labelled static fallback when the API is absent (local preview).
const intgEl=document.getElementById('integrationsStatus');
if(intgEl&&window.LifafaAPI)LifafaAPI.renderInto(intgEl);
