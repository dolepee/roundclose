'use strict';const {test}=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto'),P=require('../app/sbr7q-packet.cjs'),F=require('../app/sbr7q-fresh-check.cjs');
test('portable recorded rows conserve pool and contain exact seven refs; even a rehashed tampered row fails',()=>{const r=P.buildPacket(),p=r.packet;a.equal(p.receipts.length,7);a.deepEqual(p.rows.map(x=>x.entitledStroops),['6000000','2000000','1000000']);a.deepEqual(p.rows.map(x=>x.paidStroops),['6000000','2000000','0']);a.equal(p.rows[2].refundAttribution.actualRecipient,p.policy.sponsor);a.equal(P.verifyPacket(P.J(r)),true);a.equal(P.csv(r).trim().split('\n').length,4);const f=structuredClone(r);f.packet.rows[0].paidStroops='5999999';f.packetSha256=crypto.createHash('sha256').update(P.J(f.packet)).digest('hex');a.throws(()=>P.verifyPacket(P.J(f)),/PACKET_MISMATCH/);});
const receipt=r=>{const q=require('../evidence/sbr7q/'+r.stage+'.json').result;return {hash:r.hash,successful:true,ledger:r.ledger,fee_charged:r.feeStroops,created_at:r.createdAt,source_account:r.actor,operation_count:1,envelope_xdr:q.envelopeXdr,result_xdr:q.resultXdr}},state=()=>{const f=require('../evidence/sbr7q/final-state-derived.json');return require('../app/public-native-round-readonly.cjs').project({round:f.round,batchRaw:JSON.stringify(f.batch),horizonRaw:JSON.stringify(f.horizon),checkpointRaw:JSON.stringify(f.checkpoint),clock:f.clock,includeReport:true});};
test('fresh checker exact seven mocked read-only fields and state; mismatches and outages are explicit no retry',async()=>{let n=0,m=0;let r=await F.check({readReceipt:async x=>{n++;return receipt(x)},readState:async()=>{m++;return state()}});a.equal(r.status,'MATCH');a.equal(n,7);a.equal(m,1);r=await F.check({readReceipt:async x=>({...receipt(x),ledger:x.ledger+1}),readState:state});a.equal(r.status,'MISMATCH');r=await F.check({readReceipt:async()=>{throw Error()},readState:state});a.equal(r.status,'UNAVAILABLE');r=await F.check({readReceipt:receipt,readState:()=>({...state(),paid:'0'})});a.equal(r.status,'MISMATCH');r=await F.check({readReceipt:async x=>({...receipt(x),result_xdr:'AAAA'}),readState:state});a.equal(r.status,'MISMATCH');r=await F.check({readReceipt:async x=>({...receipt(x),result_xdr:undefined}),readState:state});a.equal(r.status,'UNAVAILABLE');});

test('default local report HTTP routes exact data and reject writes, raw paths remain private',async()=>{
 const M=require('../app/product-readonly-release.cjs'),d=await M.start();try{const root=d.origin,p=P.buildPacket(),json=await fetch(root+'/reports/sbr7q-reconciliation.json'),csv=await fetch(root+'/reports/sbr7q-reconciliation.csv');a.equal(json.status,200);a.equal(await json.text(),P.J(p));a.equal(csv.status,200);a.equal(await csv.text(),P.csv(p));a.equal((await fetch(root+'/reports/sbr7q-reconciliation.json',{method:'POST'})).status,405);a.equal((await fetch(root+'/evidence/sbr7q/clear.json')).status,404);const page=await(await fetch(root+'/evidence')).text();a.match(page,/Download verified JSON/);a.match(page,/Take the reconciliation with you/);}finally{await d.close();}
});

test('actual bounded Horizon transport rejects conflicting duplicate JSON fields rather than accepting last-wins',async()=>{
 const orig=global.fetch,p=P.buildPacket().packet;let requests=0;
 global.fetch=async(url,opts)=>{requests++;a.match(url,/^https:\/\/horizon-testnet.stellar.org\/transactions\/[a-f0-9]{64}$/);a.equal(opts.redirect,'error');a.equal(opts.credentials,'omit');a.equal(opts.method,undefined);const row=p.receipts.find(r=>url.endsWith(r.hash)),bad='{"successful":false,"ledger":1,'+JSON.stringify(receipt(row)).slice(1);const res=new Response(bad);Object.defineProperty(res,'url',{value:url});return res;};
 try{const out=await F.check({readState:state});a.equal(requests,7);a.equal(out.status,'UNAVAILABLE');a.equal(out.receipts.every(r=>r.status==='UNAVAILABLE'),true);}finally{global.fetch=orig;}
});

test('fresh SBR7Q state comparison requires the original policy, exact historical header and every recipient amount',()=>{
 const p=P.buildPacket().packet,v=state(),R=require('../app/operator-state-reconciliation.cjs'),{deterministicRejectedBonus}=require('../app/operator-model.cjs');
 a.equal(F.compareState(p,v),true);
 a.equal(F.compareState(p,{...v,reconciliation:undefined}),false);
 const rebuild=(view,policy,state=view.reconciliation.state)=>{const bonus=deterministicRejectedBonus(policy.baseline.map(BigInt),policy.dispute,BigInt(policy.recipient_cap));return {...view,reconciliation:R.buildReport(view,policy,state,bonus)};};
 const q=v.reconciliation.policy;
 // These are internally consistent alternate accounting fixtures, not chain observations.
 const cap=rebuild(v,{...q,recipient_cap:String(BigInt(q.recipient_cap)+1n)});
 a.equal(R.verifyReport(cap.reconciliation,cap),cap.reconciliation);a.equal(F.compareState(p,cap),false);
 const split=rebuild(v,{...q,baseline:[String(BigInt(q.baseline[0])-1n),String(BigInt(q.baseline[1])+1n),q.baseline[2]]});
 a.equal(split.paid,v.paid);a.equal(R.verifyReport(split.reconciliation,split),split.reconciliation);a.equal(F.compareState(p,split),false);
 const wrongHeader=rebuild({...v,hash:'a'.repeat(64)},q);a.equal(F.compareState(p,wrongHeader),false);
 const later=rebuild({...v,ledger:v.ledger+1,hash:'b'.repeat(64),closedAt:new Date(Date.parse(v.closedAt)+5000).toISOString(),nativeBalance:'25',nativeSurplus:'25'},q);
 a.equal(F.compareState(p,later),true);a.equal(later.reconciliation.totals.uncommittedNativeSurplusStroops,'25');
});

// A same-ledger observation cannot change the recorded native balance, even if
// committed accounting and all row totals still reconcile. Later observations
// remain state-only and may report unrelated surplus or no native balance entry.
test('same recorded ledger must preserve native balance; later uncommitted balance remains distinct',async()=>{
 const p=P.buildPacket().packet,v=state(),R=require('../app/operator-state-reconciliation.cjs');
 const rebuild=(balance,later=false)=>{const view={...v,nativeBalance:balance,nativeSurplus:balance};
  if(later){view.ledger++;view.hash='b'.repeat(64);view.closedAt=new Date(Date.parse(v.closedAt)+5000).toISOString();}
  return {...view,reconciliation:R.buildReport(view,v.reconciliation.policy,v.reconciliation.state,v.reconciliation.precomputedRejectionBonusStroops)};};
 a.equal(F.compareState(p,v),true);
 for(const balance of ['25',null]){
  const same=rebuild(balance),later=rebuild(balance,true);
  a.equal(R.verifyReport(same.reconciliation,same),same.reconciliation);
  a.equal(F.compareState(p,same),false);
  const checked=await F.check({readReceipt:receipt,readState:()=>same});
  a.equal(checked.status,'MISMATCH');a.equal(checked.state.recordedPolicyAndRecipientAccountingMatched,false);
  a.equal(F.compareState(p,later),true);
 }
});
