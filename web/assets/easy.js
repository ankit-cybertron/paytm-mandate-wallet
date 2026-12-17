/* Easy layer: 1-minute guided tour + simple-words glossary. No logic changes. */
(function(){
"use strict";
var page=(location.pathname.split('/').pop()||'index.html').replace(/\.html$/,'')||'index';
function el(html){var d=document.createElement('div');d.innerHTML=html;return d.firstElementChild}
function q(s){return document.querySelector(s)}

/* ---- "New here?" start bar ---- */
var bar=el('<div class="easy-start"><div class="in"><b>New here? Start simple:</b><span class="steps">'+
 '<a href="index.html#simple">1 · Understand in 1 minute</a><span class="arr">→</span>'+
 '<a href="login.html">2 · Try the demo (no real money)</a><span class="arr">→</span>'+
 '<a href="security.html">3 · See how fraud is stopped</a></span></div></div>');
if(page==='app'){var m=q('main');if(m)m.insertBefore(bar,m.firstChild)}
else if(page!=='login'&&page!=='signup'){var h=q('header.site');if(h&&h.parentNode)h.parentNode.insertBefore(bar,h.nextSibling)}

/* ---- floating buttons ---- */
var fab=el('<div class="easy-fab"><button class="words" type="button">Simple words</button><button class="guide" type="button">1-minute guide</button></div>');
document.body.appendChild(fab);

/* ---- glossary ---- */
var WORDS=[
 ['Lifafa','An envelope. Here, a small purse that holds only the money you put in for named bills.'],
 ['Mandate','Your permission list: who may be paid, and the most they may get. Nothing outside the list can be paid.'],
 ['Cap','A hard maximum. Example: electricity can never take more than ₹2,000 in a month.'],
 ['KYC','Identity check. We confirm you are you (email, PAN, bank, face) before any money can be added.'],
 ['Exact load','You add only the amount needed, like ₹2,839 for three bills. No extra money sits waiting.'],
 ['GREEN','Looks normal. Safe to approve.'],
 ['AMBER','Something looks odd, like a bill suddenly doubling. It waits for you to check. It never pays on its own.'],
 ['BLACK','Dangerous or fake, like a hidden instruction in an invoice. Blocked. There is no approve button.'],
 ['Duplicate','The same bill charged twice. The second one is stopped and ₹0 moves.'],
 ['Quarantine','Suspicious money held safely for 24 hours while a human checks it.'],
 ['Receipt / record','A tamper-proof record of every payment, so anyone can check later what happened and who approved it.'],
 ['Demo / simulated','Practice mode. Buttons work like the real thing, but no real money moves.']];
function glossary(){
 var g=el('<div class="gloss" role="dialog" aria-modal="true" aria-label="Simple words"><div class="box">'+
  '<h3>Simple words</h3><p class="sub">Every hard word on this site, in plain language.</p><dl>'+
  WORDS.map(function(w){return '<div class="row"><dt>'+w[0]+'</dt><dd>'+w[1]+'</dd></div>'}).join('')+
  '</dl><div class="tour-row" style="margin-top:20px"><span class="sp"></span><button class="tour-next" type="button">Got it</button></div></div></div>');
 document.body.appendChild(g);
 function close(){g.remove();document.removeEventListener('keydown',key)}
 function key(e){if(e.key==='Escape')close()}
 document.addEventListener('keydown',key);
 g.addEventListener('click',function(e){if(e.target===g||e.target.closest('.tour-next'))close()});
 g.querySelector('.tour-next').focus();
}
fab.querySelector('.words').addEventListener('click',glossary);

/* ---- guided tour ---- */
var STEPS={
 index:[
  ['.hero h1','This is Lifafa, in one line','Think of a small envelope for bills. You decide who gets paid and how much. Nothing pays without your OK.'],
  ['.purse','Only the needed money goes in','Here ₹2,839 is loaded for three named bills, under a ₹6,000 limit. The duplicate electricity bill is already stopped: ₹0 moved.'],
  ['#simple','Three simple steps','1) Choose who can be paid. 2) Add only the needed money. 3) Approve. Wrong or duplicate bills are stopped before money moves.'],
  ['#traffic','Green, amber, black','Green = normal, approve. Amber = looks odd, you check first. Black = fake or dangerous, blocked with no approve button.'],
  ['.hero .cta','Try it yourself','Open the demo. It works like the real product, but no real money moves. Consumer, spouse and merchant logins are one click each.']],
 login:[
  ['#consumerDemo','Start as the customer','One click. You get a practice balance of ₹1,00,000 and identity check already done, so you can pay straight away.'],
  ['#merchantDemo','Or start as the shop','Open this in a second browser. Pay from the customer side and watch the shop receive it live, then settle to its bank.'],
  ['#spouseDemo','Family member view','Same household account, smaller limit. A spouse can request payments but cannot load money or change the rules.']],
 app:[
  ['#sideNav','Everything is on the left','Home shows your money. Pay bills is where payments happen. Shop is the merchant side. Records shows proof of every payment.'],
  ['.kpis','Your money at a glance','Account balance, purse balance, identity status and your permission list. Demo identity is already verified.'],
  ['[data-view="payments"]','Pay bills here','Choose who can be paid, add the exact amount, review, and approve. Try the fraud examples: duplicate, amount jump, fake invoice.'],
  ['[data-view="merchant"]','The shop side','See money received, settle it to the shop bank, and watch suspicious money get held for a check.'],
  ['[data-view="audit"]','Proof of everything','Every payment leaves a record that cannot be quietly changed. If something goes wrong, this shows who approved what.']],
 generic:[
  ['h1','What this page is about','Read the big heading first. Everything below is detail you can skip until you need it.'],
  ['nav.main','Move around simply','How it works, who it is for, pricing, safety and rules. The demo is under Sign in.'],
  ['.easy-start','Lost? Follow 1, 2, 3','Understand in one minute, try the demo, then see how fraud is stopped. That order works for everyone.']]};
var steps=(STEPS[page]||STEPS.generic).filter(function(s){return q(s[0])});
var i=0,dim=null,card=null,hl=null;
function cleanup(){
 if(hl){hl.classList.remove('tour-hl');hl=null}
 if(dim)dim.remove();if(card)card.remove();dim=card=null;
 document.removeEventListener('keydown',key);
 try{localStorage.setItem('lifafa-tour-seen','1')}catch(e){}
}
function show(){
 if(hl)hl.classList.remove('tour-hl');
 var s=steps[i];hl=q(s[0]);
 if(hl){hl.classList.add('tour-hl');hl.scrollIntoView({behavior:'smooth',block:'center'})}
 card.querySelector('.kicker').textContent='Guide · Step '+(i+1)+' of '+steps.length;
 card.querySelector('h3').textContent=s[1];
 card.querySelector('p').textContent=s[2];
 card.querySelector('.tour-dots').innerHTML=steps.map(function(_,j){return '<i class="'+(j===i?'on':'')+'"></i>'}).join('');
 card.querySelector('.tour-back').style.visibility=i?'visible':'hidden';
 card.querySelector('.tour-next').textContent=i===steps.length-1?'Finish':'Next';
}
function key(e){
 if(!card)return;
 if(e.key==='Escape')cleanup();
 else if(e.key==='ArrowRight')next();
 else if(e.key==='ArrowLeft'&&i>0){i--;show()}
}
function next(){if(i>=steps.length-1)cleanup();else{i++;show()}}
function tour(){
 if(card||!steps.length)return;
 i=0;
 dim=el('<div class="tour-dim"></div>');
 card=el('<div class="tour-card" role="dialog" aria-modal="true" aria-label="Guided tour"><div class="kicker"></div><h3></h3><p></p><div class="tour-dots"></div>'+
  '<div class="tour-row"><button class="tour-skip" type="button">Skip guide</button><span class="sp"></span>'+
  '<button class="tour-back" type="button">Back</button><button class="tour-next" type="button">Next</button></div></div>');
 document.body.appendChild(dim);document.body.appendChild(card);
 dim.addEventListener('click',cleanup);
 card.querySelector('.tour-skip').addEventListener('click',cleanup);
 card.querySelector('.tour-back').addEventListener('click',function(){if(i>0){i--;show()}});
 card.querySelector('.tour-next').addEventListener('click',next);
 document.addEventListener('keydown',key);
 show();card.querySelector('.tour-next').focus();
}
fab.querySelector('.guide').addEventListener('click',tour);
document.querySelectorAll('[data-tour-start]').forEach(function(b){b.addEventListener('click',function(e){e.preventDefault();tour()})});
var force=/[?&]tour=1/.test(location.search),seen=false;
try{seen=localStorage.getItem('lifafa-tour-seen')==='1'}catch(e){}
if(force||(page==='index'&&!seen))setTimeout(tour,700);
})();
