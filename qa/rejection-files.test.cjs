'use strict';

// Synthetic, expired SDK fixtures only. These checks exercise the file reader
// and report comparison. They do not establish a Testnet receipt or account.
const test=require('node:test');
const a=require('node:assert/strict');
const {fixture}=require('./rejection-receipts-fixture.cjs');
const {fromSelection}=require('../app/organizer-round-files.cjs');
const {buildReport}=require('../app/operator-state-reconciliation.cjs');
const {TESTED_WASM}=require('../app/organizer-testnet-identity.cjs');
const {pretty}=require('../app/organizer-round-progress.cjs');
const file=raw=>new Blob([raw],{type:'application/json'});
const all=fixture('reject-all',['reviewer-a-relay','recipient']);
const residual=fixture('reject-residual',['recipient','reviewer-a-relay']);

// A separately encoded report from fixture policy and explicit accounting.
// No receipt content is copied into the report or used to derive balances.
function report(f,n){
 const full=f.inputs.path==='reject-all',closed=n===(full?9:8);
 const ledger=closed?3201:[0,1300,1400,1500,1600,1700,2200,full?2300:3200,3200][n];
 const funded=n>=2,decision=n>=6?'Rejected':'Pending';
 const paid=String([0,0,0,4,6,6,6,full?7:8,full?9:8,9][n]*1000000);
 const refunded=closed&&!full?'1000000':'0';
 const remaining=String((funded?9000000:0)-Number(paid)-Number(refunded));
 const view={schema:'roundclose/read-only-state/v1',network:'Stellar Testnet',round:f.round,ledger,
  hash:'a'.repeat(64),closedAt:new Date((1600000000+ledger*5)*1000).toISOString(),wasmHash:TESTED_WASM,
  funded,closed,state:decision,paid,refunded,remaining,committedPool:'9000000',
  nativeBalance:funded?remaining:null,nativeSurplus:funded?'0':null,
  receiptProvenanceVerified:false,maySign:false,maySend:false,mayAdvance:false};
 const state={funded,closed,decision:[decision],approvals:0,rejections:n>=6?3:n===5?1:0,
  base_paid:n>=4?5:n===3?1:0,tranche_paid:n<7?0:!full?4:n===7?1:5,
  total_paid:paid,total_refunded:refunded,tranche_expired:false};
 return pretty(buildReport(view,f.plan.policy,state,['1000000','0','2000000']));
}
function bundle(f,n=f.rawReceipts.length){
 return {schema:'roundclose/recorded-receipt-files/v2',network:'Stellar Testnet',round:f.round,
  path:f.inputs.path,claimModes:[...f.inputs.claimModes],rawReceipts:f.rawReceipts.slice(0,n)};
}
function selection(f,n=f.rawReceipts.length){
 return {manifestRaw:null,manifestFile:file(f.inputs.manifestRaw),policyFile:file(f.inputs.artifactRaw),
  path:f.inputs.path,claimModes:[...f.inputs.claimModes],
  history:{round:f.round,receipts:[file(pretty(bundle(f,n)))],report:file(report(f,n))}};
}
function inert(x){
 for(const key of ['receiptProvenanceVerified','ledgerEntryInclusionProven','currentAuthority','paymentAuthority',
  'liveStateVerified','maySign','maySend','mayPrepare','mayAdvance','ACTUAL_ENABLED','transportEnabled'])
  a.equal(x.progress[key],false,key);
 a.doesNotMatch(pretty(x),/rawReceipts|envelopeXdr|resultMetaXdr|signatureHint/);
}
test('independently chosen Workspace path keeps approval as the default and imports no history from a plan',async()=>{
 for(const path of [undefined,'reject-all','reject-residual']){
  const x=await fromSelection({manifestRaw:all.inputs.manifestRaw,claimModes:all.inputs.claimModes,history:null,
   ...(path?{path}:{})});
  a.equal(x.policySource,'derived');
  a.equal(x.plan.stages.length,path==='reject-all'?9:path?8:7);
  a.equal(x.progress.schema,'roundclose/organizer-round-progress/'+(path?'v2':'v1'));
  a.equal(Object.hasOwn(x.plan,'path'),Boolean(path));
  a.equal(x.progress.path,path);a.equal(x.progress.receiptCount,0);a.equal(x.statement,null);
  a.equal(x.progress.observation,null);a.equal(x.progress.next.status,'PLAN_ONLY');inert(x);
 }
});

for(const f of [all,residual]){
 const full=f===all,count=full?9:8;
 test(f.inputs.path+' matches one set and ordered individual files, keeping fee payers distinct from each recipient',async()=>{
  const s=selection(f), x=await fromSelection(s);
  const y=await fromSelection({...s,history:{...s.history,receipts:f.rawReceipts.map(file)}});
  a.deepEqual(x,y);inert(x);
  a.equal(x.policySource,'selected');a.equal(x.progress.path,f.inputs.path);
  const g=x.progress,q=g.observation;
  a.equal(g.receiptCount,count);a.equal(g.next.status,'CLOSED_IN_FILES');a.equal(g.next.step,null);
  a.equal(g.reportedFeesStroops,String(count*1000));
  a.deepEqual([q.decision,q.rejections,q.approvals,q.remainingStroops],['Rejected',3,0,'0']);
  a.deepEqual([q.paidStroops,q.refundToSponsorStroops],full?['9000000','0']:['8000000','1000000']);
  a.deepEqual(q.recipients.map(r=>r.paidStroops),[full?'5000000':'4000000','0','4000000']);
  a.deepEqual(q.recipients.map(r=>r.refundAttributionStroops),[full?'0':'1000000','0','0']);
  const r=g.receiptStages,p=x.plan.policy;
  a.deepEqual(r.slice(4,6).map(v=>[v.method,v.index,v.source,v.destination,v.amountStroops]),
   [['reject',0,p.reviewers[0],null,'0'],['reject',1,p.reviewers[1],null,'0']]);
  for(const row of r.filter(v=>v.method.startsWith('claim_'))){
   a.equal(row.destination,p.recipients[row.index]);
   a.equal(row.source,((row.index===2)===full)?row.destination:p.reviewers[0]);
  }
  a.equal(r.at(-1).destination,full?null:p.sponsor);
  a.equal((x.statement.match(/voted to reject\. No transfer\./g)||[]).length,2);
  if(full){
   a.match(x.statement,/Closed with no transfer/);
   a.doesNotMatch(x.statement,/back to Sponsor|bonus returned|agree on the sponsor refund/);
  }else a.match(x.statement,/0\.1 test XLM back to Sponsor/);
 });
}

test('both bases precede votes and a partial file review never invents a close',async()=>{
 for(const [n,status,method,actor] of [[4,'Pending','reject',0],[5,'Pending','reject',1],[6,'Rejected','claim_tranche',0]]){
  const x=await fromSelection(selection(all,n)),g=x.progress;
  a.equal(g.observation.paidStroops,'6000000');a.equal(g.observation.decision,status);
  a.equal(g.next.step.method,method);a.equal(g.next.step.feePayer,x.plan.policy.reviewers[actor]);
  a.equal(g.observation.closed,false);inert(x);
 }
 for(const f of [all,residual]){
  const x=await fromSelection(selection(f,f.rawReceipts.length-1)),g=x.progress;
  a.equal(g.next.status,'RECHECK_UNCLAIMED_BALANCE');a.equal(g.next.step.method,'close');
  a.equal(g.next.step.conditionalRefund,f===residual);
  a.equal(g.next.step.destination,f===all?null:f.plan.policy.sponsor);
  a.equal(g.next.step.transferSource,f===all?null:f.round);
  a.equal(g.observation.refundToSponsorStroops,'0');a.equal(g.observation.closed,false);
 }
});

test('a receipt set cannot select its own sequence or fee payers, even before any claim has occurred',async()=>{
 const s=selection(all,1),record=bundle(all,1);
 const select=raw=>fromSelection({...s,history:{...s.history,receipts:[file(raw)]}});
 const original=await select(pretty(record));
 a.equal(original.progress.receiptCount,1);a.equal(original.progress.observation.funded,false);
 a.deepEqual(await select(record.rawReceipts[0]),original);
 // A deployment alone does not distinguish future claims or decisions.
 // The independent choices must therefore match even this shared prefix.
 for(const edit of [
  {path:'reject-residual'}, {path:undefined}, {path:'approve'}, {path:null},
  {claimModes:['reviewer-a-relay','reviewer-a-relay']},{claimModes:['recipient','recipient']}
 ])await a.rejects(()=>fromSelection({...s,...edit}),{code:'FILE_SELECTION'});
 for(const edit of [
  {network:'Public'}, {round:residual.round}, {path:'reject-residual'}, {path:undefined},
  {claimModes:undefined}, {claimModes:['recipient']}, {claimModes:['recipient','reviewer-a-relay']},
  {claimModes:[...record.claimModes,'recipient']}, {rawReceipts:[]}, {rawReceipts:[{}]},
  {extra:true}, {schema:'roundclose/recorded-receipt-files/v1'}
 ])await a.rejects(()=>select(pretty({...record,...edit})),{code:'FILE_SELECTION'});
 const {path,claimModes,...legacy}=record;
 legacy.schema='roundclose/recorded-receipt-files/v1';
 await a.rejects(()=>select(pretty(legacy)),{code:'FILE_SELECTION'});
 await a.rejects(()=>select('{"path":"reject-all",'+pretty(record).slice(1)),{code:'FILE_SELECTION'});
});

test('the importer bounds each route and rejects mixed originals, altered ordering and conflicting reports',async()=>{
 for(const f of [all,residual]){
  const s=selection(f), record=bundle(f);
  const select=edit=>fromSelection({...s,history:{...s.history,...edit}});
  const tooMany=[...f.rawReceipts,f.rawReceipts.at(-1)];
  await a.rejects(()=>select({receipts:tooMany.map(file)}),{code:'FILE_SELECTION'});
  await a.rejects(()=>select({receipts:[file(pretty({...record,rawReceipts:tooMany}))]}),{code:'FILE_SELECTION'});
  await a.rejects(()=>select({report:null}),{code:'FILE_SELECTION'});
  await a.rejects(()=>select({report:file(report(f===all?residual:all,f===all?8:9))}),{code:'ROUND_MISMATCH'});
  await a.rejects(()=>select({report:file(report(f,f.rawReceipts.length-1))}),{code:'OLDER_REPORT'});
  await a.rejects(()=>select({receipts:[...f.rawReceipts].reverse().map(file)}),{code:'RECEIPT_MISMATCH'});
  await a.rejects(()=>select({receipts:[file(pretty(record)),file(f.rawReceipts[0])]}),{code:'RECEIPT_MISMATCH'});
  await a.rejects(()=>select({receipts:f.rawReceipts.slice(0,-1).map(file)}),{code:'STATE_MISMATCH'});
  await a.rejects(()=>select({receipts:[file(f.rawReceipts[0].padEnd(1000001))]}),{code:'FILE_SELECTION'});
  await a.rejects(()=>select({receipts:[{size:8000001}]}),{code:'FILE_SELECTION'});
  if(f===all)await a.rejects(()=>select({receipts:Array.from({length:9},()=>({size:900000}))}),{code:'FILE_SELECTION'});
 }
});
