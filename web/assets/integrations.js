// Paytm Lifafa — Mandate Wallet: backend integration client.
// Talks to the real /api/* endpoints when they answer; when the API is absent
// (local preview, static hosting) every call returns null and the caller runs
// its labelled simulated model instead. Nothing here fakes a live result:
// simulated mode is always shown as "Simulated" in the UI.
(function(){
'use strict';
const ABSENT=new Set([404,405,501]); // no such route on this origin
function timeoutFetch(url,opts,ms){
  const ctl=('AbortController' in window)?new AbortController():null;
  const t=ctl?setTimeout(()=>ctl.abort(),ms||5000):null;
  return fetch(url,Object.assign({},opts,ctl?{signal:ctl.signal}:{}))
    .finally(()=>{if(t)clearTimeout(t)});
}
// POST JSON. Resolves to {status,data} when the endpoint exists (even on a
// validation error, so the caller can surface it), or null when absent.
async function post(path,payload){
  if(location.protocol==='file:')return null;
  try{
    const r=await timeoutFetch(path,{method:'POST',
      headers:{'Content-Type':'application/json',
        'Idempotency-Key':'lifafa-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)},
      body:JSON.stringify(payload||{})});
    if(ABSENT.has(r.status))return null;
    const data=await r.json().catch(()=>null);
    return{status:r.status,ok:r.ok,data};
  }catch(e){return null}
}
async function get(path){
  if(location.protocol==='file:')return null;
  try{
    const r=await timeoutFetch(path,{headers:{'Accept':'application/json'}});
    if(ABSENT.has(r.status)||!r.ok)return null;
    return await r.json().catch(()=>null);
  }catch(e){return null}
}
// Static fallback shown when GET /api/integrations/status does not answer.
// Key names are the expected environment variables; the status endpoint is
// the source of truth once the backend is deployed alongside this site.
const FALLBACK=[
 {id:'otp_sms',label:'SMS OTP',endpoints:'POST /api/otp/send · /api/otp/verify',
  mode:'simulated',missing_keys:['MSG91_AUTH_KEY','MSG91_TEMPLATE_ID','or TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_VERIFY_SERVICE_SID']},
 {id:'kyc_pan',label:'PAN verification',endpoints:'POST /api/kyc/pan',
  mode:'simulated',missing_keys:['SANDBOX_API_KEY','SANDBOX_API_SECRET']},
 {id:'face',label:'Face + liveness',endpoints:'POST /api/kyc/face',
  mode:'simulated',missing_keys:['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','or AZURE_FACE_ENDPOINT','AZURE_FACE_KEY']},
 {id:'bank_pennydrop',label:'Bank penny-drop',endpoints:'POST /api/bank/pennydrop',
  mode:'simulated',missing_keys:['RAZORPAYX_KEY_ID','RAZORPAYX_KEY_SECRET','or CASHFREE_CLIENT_ID','CASHFREE_CLIENT_SECRET']},
 {id:'email',label:'Email OTP',endpoints:'POST /api/otp/send · /api/otp/verify',
  mode:'simulated',missing_keys:['RESEND_API_KEY','RESEND_FROM_EMAIL']},
 {id:'auth_db',label:'Auth + database',endpoints:'JWT session · Cloudflare D1',
  mode:'simulated',missing_keys:['JWT_SECRET','D1 binding DB']},
 {id:'payments',label:'Paytm payments order',endpoints:'POST /api/payments/order',
  mode:'simulated',missing_keys:['PAYTM_MERCHANT_ID','PAYTM_MERCHANT_KEY']},
 {id:'ai_bill_parsing',label:'AI bill parsing',endpoints:'POST /api/ai/parse-bill',
  mode:'simulated',missing_keys:['GEMINI_API_KEY','or OPENAI_API_KEY','or ANTHROPIC_API_KEY']},
];
const BY_ID={};FALLBACK.forEach(i=>BY_ID[i.id]=i);
// Accept the shapes a status endpoint plausibly returns:
//  {integrations:[{id|name,label,mode|status,missing_keys|missing|env}]}
//  {integrations:{sms_otp:{mode,missing_keys}}}  or the same at top level.
const ALIAS={sms_otp:'otp_sms',email_otp:'email',pan_kyc:'kyc_pan',face_kyc:'face',ai_bill_parse:'ai_bill_parsing'};
function normalise(raw){
  if(!raw||typeof raw!=='object')return null;
  if(raw.data&&typeof raw.data==='object')raw=raw.data; // {ok,data:{integrations:[...]}} envelope
  let list=raw.integrations||raw.services||raw;
  if(list&&!Array.isArray(list)&&typeof list==='object')
    list=Object.keys(list).filter(k=>list[k]&&typeof list[k]==='object')
      .map(k=>Object.assign({id:k},list[k]));
  if(!Array.isArray(list)||!list.length)return null;
  return list.map(it=>{
    let id=String(it.id||it.name||it.key||'').toLowerCase().replace(/[\s-]+/g,'_');id=ALIAS[id]||id;
    const base=BY_ID[id]||{};
    const modeRaw=String(it.mode||it.status||it.state||
      (it.configured||it.live||it.enabled?'sandbox':'simulated')).toLowerCase();
    const live=/sandbox|test|live|prod|configured|enabled|ok/.test(modeRaw)&&
               !/simulat|mock|disabled|missing|off/.test(modeRaw);
    let missing=it.missing_keys||it.missing||it.missing_env||it.env_missing||[];
    if(typeof missing==='string')missing=missing.split(/[,\s]+/).filter(Boolean);
    return{id:id||base.id,label:it.label||it.title||base.label||id,
      endpoints:it.endpoints||it.endpoint||base.endpoints||'',
      mode:live?'sandbox':'simulated',modeRaw,
      missing_keys:Array.isArray(missing)?missing:[]};
  });
}
let cache=null;
async function status(force){
  if(cache&&!force)return cache;
  const raw=await get('/api/integrations/status');
  const list=normalise(raw);
  cache=list?{source:'api',integrations:list}
            :{source:'fallback',integrations:FALLBACK};
  return cache;
}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,
  c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function render(el,st){
  if(!el)return;
  const live=st.integrations.filter(i=>i.mode==='sandbox').length;
  const head=st.source==='api'
    ?`<p class="intg-note">Live from <code>GET /api/integrations/status</code> · `+
     `${live} of ${st.integrations.length} integrations in sandbox mode. `+
     `Anything marked Simulated runs the labelled local model.</p>`
    :`<p class="intg-note"><code>GET /api/integrations/status</code> did not answer on this origin `+
     `(local preview / static hosting), so every integration below is in labelled `+
     `<b>Simulated</b> mode. Key names are the expected environment variables — `+
     `the status endpoint becomes the source of truth once the backend is deployed.</p>`;
  const rows=st.integrations.map(i=>`<tr>
    <td><b>${esc(i.label)}</b>${i.endpoints?`<br><code class="intg-ep">${esc(i.endpoints)}</code>`:''}</td>
    <td>${i.mode==='sandbox'
      ?'<span class="tag g">SANDBOX LIVE</span>'
      :'<span class="tag a">SIMULATED</span>'}</td>
    <td>${i.missing_keys&&i.missing_keys.length
      ?i.missing_keys.map(k=>`<code class="intg-key">${esc(k)}</code>`).join(' ')
      :'<span class="intg-none">none reported</span>'}</td></tr>`).join('');
  el.innerHTML=head+`<div class="intg-scroll"><table class="intg-table">
    <thead><tr><th>Integration</th><th>Mode</th><th>Missing keys</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
async function renderInto(el,force){
  if(!el)return null;
  el.innerHTML='<p class="intg-note">Checking <code>/api/integrations/status</code>…</p>';
  const st=await status(force);
  render(el,st);
  return st;
}
window.LifafaAPI={post,get,status,renderInto,normalise,FALLBACK};
})();
