/* Product layer: ? help tooltips + sub-tabs. Designer team, 17 Dec 2026. */
(function(){
'use strict';
const HELP={
 'Mandate':'Named payees with hard caps. Spouse shares this account: ₹2,000/txn, GREEN approvals only. Parents are outside pilot scope (risk-based expansion later).',
 'Exact load':'Load only what the batch needs, from your own verified bank. No idle spendable balance.',
 'AI proposal + gates':'AI proposes and expresses uncertainty. It never authorises money. Gates decide GREEN / AMBER / BLOCK / BLACK; you sign.',
 'Duplicate — BLOCK':'Same biller, same period, second attempt: refused before debit, ₹0 moves, dispute auto-filed.',
 'Amount jump — AMBER':'Unusual amount leaves the batch for separate review and signature.',
 'Injection — BLACK':'Hidden instructions in invoice text are refused. There is no approve button.',
 'Merchant simulators':'SecondGate: 16 hard gates first, risk model on survivors, conformal abstention at α=2%. GREEN waits for approval, AMBER needs primary/business, BLACK is auto-blocked. Updates are realtime across browsers.',
 'Pay merchant account':'Separate consumer and merchant accounts/sessions. Consumer starts ₹1,00,000 simulated; spouse shares it with a smaller cap; merchant/admin/viewer cannot pay. Open Merchant demo in another browser to watch both sides sync.',
 'Revoke & exit':'Revoke kills pending proposals instantly. Exit returns funds only to your own verified bank.',
 'Onboard + receipts':'Onboarding verifies merchant KYC and locks the settlement bank before any receipt can settle.',
 'Double-charge & dispute':'Second debit of the same invoice is refused; disputes refund provisionally.',
 'Settlement & quarantine':'Wrong-bank settle is refused. Suspicious receipts freeze 24h; release needs cooldown plus review.',
 'Incoming consumer payments':'Payments from consumer accounts land here. Settle to your own verified bank.',
 'Liability ledger':'Each receipt chains to the previous SHA-256 hash. Export and verify independently.',
 'Liability rules':'Mandate/firewall failure: Paytm. Warned and approved: user. Biller lied: merchant, Paytm provisional.',
 'Access audit (RBAC)':'Logins, role changes, denials. Admin/operator see everyone; others only their own.',
 'Judge reset':'Passcode reset of demo state; discards KYC images and OTPs.',
 'Team & roles (RBAC)':'Each role has its own session and transaction rules, enforced by the API. Spouse shares the household balance; merchant and consumer in separate browsers sync in realtime.',
 'Integrations':'Sandbox-live calls the provider sandbox; simulated runs the labelled local model with the same gates. Missing keys are shown, never hidden.',
 'Email verification':'6-digit code, 5-minute expiry, 3 attempts. While the Resend test sender is in use it only delivers to the Resend account-owner email.',
 'How verification works':'Server stores only a salted hash. Loading stays blocked until VERIFIED.',
 'PAN document':'File type, size and dimensions are really checked; extraction is simulated and labelled. Stays on device.',
 'Bank penny-drop':'Format validated, then ₹1 penny-drop + name match (simulated model when no keys). Loads accept only this bank.',
 'What this proves':'Account exists, name matches PAN, own-bank lock, one PAN one wallet.',
 'Frame checks (real pixel analysis)':'Brightness/contrast/sharpness computed on-device. Face-match scoring is simulated and labelled.',
 'Liveness prompts':'Motion between frames is measured; turn/blink scoring is simulated and labelled.',
 'Verification review':'Production: licensed KYC provider, CKYCR, risk screening, retention limits. Same state machine here, simulated scoring labelled.',
 'Spend by payee (simulated month)':'Simulated month. Blocked items moved ₹0.',
 'Activity':'Latest account events. Full proof is in Records.',
 'Your journey, step by step':'Verify, mandate, load, sign, settle, audit, exit.',
 'Profile':'Changing email requires re-verification before payments unlock.',
 'Mandate limits':'Demo cap ₹1,000–₹6,000. Raising above needs signed confirmation and a cooling period.',
 'Devices & security':'Session, camera permission and backend status.'
};
function qhelp(text){
 const s=document.createElement('span');s.className='qhelp';s.tabIndex=0;s.setAttribute('role','button');
 s.setAttribute('aria-label','More about this feature');s.textContent='?';
 const t=document.createElement('span');t.className='qtip';t.textContent=text;s.appendChild(t);
 s.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();document.querySelectorAll('.qhelp.open').forEach(x=>{if(x!==s)x.classList.remove('open')});s.classList.toggle('open')});
 return s;
}
document.addEventListener('click',()=>document.querySelectorAll('.qhelp.open').forEach(x=>x.classList.remove('open')));
/* Attach ? to known headings; strip long explanatory <p> in panels into the tooltip */
document.querySelectorAll('.panel h3,.gate h3').forEach(h=>{
 const key=Object.keys(HELP).find(k=>h.textContent.includes(k));
 if(!key)return;
 h.appendChild(qhelp(HELP[key]));
 const p=h.parentElement.querySelector(':scope > p');
 if(p&&!p.id&&p.textContent.trim().length>90)p.remove();
});
/* vhead paragraphs: keep one short line only */
document.querySelectorAll('.vhead p').forEach(p=>{
 const t=p.textContent.trim();
 if(t.length>110){p.dataset.full=t;p.textContent=t.split('. ')[0]+'.';const h=p.parentElement.querySelector('h2');if(h)h.appendChild(qhelp(t));}
});
/* Sub-tabs builder */
function subtabs(viewId,tabs){
 const view=document.getElementById(viewId);if(!view)return;
 const head=view.querySelector('.vhead');
 const bar=document.createElement('div');bar.className='subtabs';bar.setAttribute('role','tablist');
 const panes=tabs.map((tab,i)=>{
  const b=document.createElement('button');b.type='button';b.textContent=tab.label;b.className=i===0?'on':'';b.setAttribute('role','tab');
  const pane=document.createElement('div');pane.className='subpane'+(i===0?' on':'');
  tab.nodes.forEach(n=>{if(n)pane.appendChild(n)});
  b.addEventListener('click',()=>{bar.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');
   panes.forEach(p=>p.classList.remove('on'));pane.classList.add('on');view.scrollTop=0;});
  bar.appendChild(b);return pane;
 });
 head.after(bar);panes.forEach(p=>bar.after(p));panes.reverse().forEach(p=>bar.after(p));
}
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const pay=$('#view-payments');
if(pay){
 const grids=$$('#view-payments > .grid3'),panels=$$('#view-payments > .panel');
 subtabs('view-payments',[
  {label:'Pay bills',nodes:[grids[0]]},
  {label:'Safety checks',nodes:[grids[1]]},
  {label:'Merchant requests',nodes:[panels[0]]},
  {label:'Send money',nodes:[panels[1]]},
  {label:'Revoke & exit',nodes:[panels[2]]}
 ]);
}
const mer=$('#view-merchant');
if(mer){
 const grid=$('#view-merchant > .grid3');
 const inbox=grid?[...grid.children].find(c=>c.querySelector('#xferInbox')):null;
 if(inbox){inbox.style.marginTop='0';subtabs('view-merchant',[
  {label:'Shop actions',nodes:[grid]},
  {label:'Incoming payments',nodes:[inbox]}
 ]);}
}
const aud=$('#view-audit');
if(aud){
 const panels=$$('#view-audit > .panel'),grid=$('#view-audit > .grid2'),res=$('#chainResult');
 subtabs('view-audit',[
  {label:'Ledger',nodes:[res,panels[0]]},
  {label:'Rules & access',nodes:[grid]}
 ]);
}
const set=$('#view-settings');
if(set){
 const grid=$('#view-settings > .grid2'),panels=$$('#view-settings > .panel');
 panels.forEach(p=>p.style.marginTop='0');
 subtabs('view-settings',[
  {label:'Profile & limits',nodes:[grid]},
  {label:'Team & roles',nodes:[panels[0]]},
  {label:'Integrations',nodes:[panels[1]]}
 ]);
}
/* Clean jargon titles */
document.querySelectorAll('h3').forEach(h=>{if(h.textContent.includes('Merchant simulators'))h.childNodes[0].textContent='Merchant requests ';});
const sr=document.querySelector('#simRules');if(sr){const fix=()=>{sr.value=sr.value.replace('approve GREEN','GREEN').replace('approve AMBER','AMBER')};fix();new MutationObserver(fix).observe(sr,{attributes:true});setInterval(fix,2000);}
/* Marketing headings get ? where a long paragraph follows */
if(!pay){
 document.querySelectorAll('.sec-head h2,.card h3').forEach(h=>{
  const p=h.parentElement.querySelector('p');
  if(p&&p.textContent.trim().length>180){h.appendChild(qhelp(p.textContent.trim()));p.remove();}
 });
}
})();
