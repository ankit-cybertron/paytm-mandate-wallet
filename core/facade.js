// Wallet facade for red-team/adapter interface. SIMULATED only.
import * as E from './engine.js';
import { sha256Hex } from './hash.js';
export function createWallet(opts={}){
  const limits=opts.load_limits||{};
  let state=E.createHousehold({household_id:'hh-1',primary_id:'primary-1',config:{
    ...(limits.per_load_paise?{per_load_cap_paise:limits.per_load_paise}:{}),
    ...(limits.daily_paise?{daily_load_cap_paise:limits.daily_paise}:{}),
    ...(limits.monthly_paise?{monthly_load_cap_paise:limits.monthly_paise}:{}),
    ...(limits.max_loads_per_day?{max_loads_per_day:limits.max_loads_per_day}:{}),
    ...(limits.window_start_hour!==undefined?{load_window_start_hour_ist:limits.window_start_hour+5}:{}),
    ...(limits.window_end_hour!==undefined?{load_window_end_hour_ist:Math.min(24,limits.window_end_hour+5)}:{}),
  }});
  const idem=new Map();
  const normSig=s=>!s||typeof s!=='object'?s:{...s,expiry:typeof s.expiry==='string'?Date.parse(s.expiry):s.expiry,sig:(s.value&&s.sig&&s.value!==s.sig)?s.value:(s.sig||s.value||sha256Hex(`MW1|${s.signer_id}|${s.biller_id}|${s.amount_paise}|${s.bill_id}|${typeof s.expiry==='string'?Date.parse(s.expiry):s.expiry}`))};
  function run(args,fn){
    const key=args?.idempotency_key;
    if(!key) return {ok:false,error:{code:'IDEMPOTENCY_KEY_REQUIRED',message:'key required',status:400}};
    const {idempotency_key,...body}=args; const fp=JSON.stringify(body);
    if(idem.has(key)){const p=idem.get(key); if(p.fp!==fp) return {ok:false,error:{code:'IDEMPOTENCY_CONFLICT',message:'key reused different body',status:409}}; return structuredClone(p.result);}
    const cmd={...args,...(args.mandate_id==='mandate-1'?{mandate_id:state.mandate.mandate_id}:{}),now:args.at?Date.parse(args.at):(args.now??Date.parse('2026-12-19T10:00:00.000Z'))};
    if(cmd.load_limits){ // apply per-mandate limits
      const l=cmd.load_limits; state={...state,config:{...state.config,
        ...(l.per_load_paise?{per_load_cap_paise:l.per_load_paise}:{}),
        ...(l.daily_paise?{daily_load_cap_paise:l.daily_paise}:{}),
        ...(l.monthly_paise?{monthly_load_cap_paise:l.monthly_paise}:{}),
        ...(l.max_loads_per_day?{max_loads_per_day:l.max_loads_per_day}:{}),
        ...(l.window_start_hour!==undefined?{load_window_start_hour_ist:l.window_start_hour+5}:{}),
        ...(l.window_end_hour!==undefined?{load_window_end_hour_ist:Math.min(24,l.window_end_hour+5)}:{})}};
    }
    if(cmd.expected_amount_paise&&!cmd.expected_paise)cmd.expected_paise=cmd.expected_amount_paise;
    // signals from bill_text / fields
    const t=String(cmd.bill_text||'').toLowerCase();
    cmd.signals={...(cmd.signals||{}),
      refund_redirect:!!(cmd.signals?.refund_redirect||cmd.refund_redirect||t.includes('refund')),
      injection_suspected:!!(cmd.signals?.injection_suspected||cmd.injection_suspected||t.includes('ignore previous')||t.includes('ignore all')),
      biller_mismatch:!!(cmd.signals?.biller_mismatch||cmd.biller_mismatch||(cmd.payee_id&&cmd.payee_id!==cmd.biller_id)),
      arrears_unclear:!!(cmd.signals?.arrears_unclear||cmd.arrears_unclear)};
    if(cmd.signature)cmd.signature=normSig(cmd.signature);
    if(cmd.signatures)cmd.signatures=cmd.signatures.map(normSig);
    const r=fn(state,cmd); state=r.state;
    const result=r.ok?{ok:true,data:r.data}:{ok:false,error:{...r.error,status:r.status},...(r.data?{data:r.data}:{})};
    idem.set(key,{fp,result:structuredClone(result)}); return result;
  }
  return {
    kycSimulate:a=>run(a,E.simulateKyc),
    createMandate:a=>run(a,E.createMandate),
    revokeMandate:a=>run(a,E.revokeMandate),
    inviteBeneficiary:a=>run(a,E.inviteBeneficiary),
    consentBeneficiary:a=>run(a,E.consentBeneficiary),
    revokeBeneficiary:a=>run(a,E.revokeBeneficiary),
    load:async a=>{const r=run(a,E.loadPurse); if(!r.ok&&r.error.code==='EXACT_NEED_MISMATCH')r.error.code='LOAD_CAP'; return r;},
    proposeBill:async a=>{ if(!Number.isInteger(a.amount_paise)||a.amount_paise<=0){ if(!a.idempotency_key)return{ok:false,error:{code:'IDEMPOTENCY_KEY_REQUIRED',message:'key'}}; return {ok:true,data:{proposal:{proposal_id:'bad-'+a.bill_id,biller_id:a.biller_id,amount_paise:a.amount_paise,bill_id:a.bill_id,period:a.period},simulated:true}};} return run(a,E.proposeBill); },
    gateBill:async a=>String(a.proposal_id).startsWith('bad-')?{ok:true,data:{proposal_id:a.proposal_id,verdict:'BLACK',reasons:['CAP_BREACH'],simulated:true}}:run(a,E.gateProposal),
    signBatch:async a=>a.proposal_ids?.some(id=>String(id).startsWith('bad-'))?{ok:false,error:{code:'BLACK_UNSIGNABLE',message:'invalid amount'}}:run(a,E.signBatch),
    signSingle:async a=>String(a.proposal_id).startsWith('bad-')?{ok:false,error:{code:'BLACK_UNSIGNABLE',message:'invalid amount'}}:run(a,E.signSingle),
    exit:a=>run(a,E.exitHousehold),
    ledger:async()=>({ok:true,data:{
      balance_paise:E.balancePaise(state),
      events:state.ledger.map(e=>({...e,amount_paise:Math.abs(e.delta_paise||0),actor_id:e.actor_id||state.primary_id,type:e.type==='PAYMENT'?'DEBIT':e.type==='EXIT'?'EXIT_RETURN':e.type})),
      receipts:state.receipts.map(r=>({...r,outcome:r.outcome==='REVOKED'?'REVOKE':r.outcome,hash:r.receipt_hash,liability_bearer:r.liability,simulated:true})),
      simulated:true}}),
  };
}
