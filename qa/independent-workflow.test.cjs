'use strict';

const test=require('node:test');
const a=require('node:assert/strict');
const {scenario,fixture}=require('./independent-receipts-fixture.cjs');
const {memory,supplied}=require('./independent-handoff-fixture.cjs');
const {observationInput}=require('./independent-observe-fixture.cjs');
const {frames,profile}=require('./independent-workflow-fixture.cjs');
const {expectedRole,review,proposeDates}=require('../app/round-start.cjs');
const {SCHEMA,LAST,LOCAL}=require('../app/round-independent-files.cjs');
const {parseReport}=require('../app/operator-state-change.cjs');
const branch=scenario(),f=branch('YNN'),other=branch('YNY');
const trace=frames(f),approve=frames(other);
const effects=x=>x.test.log.filter(m=>['prompt','sendTransaction'].includes(m));
const current=x=>x.workflow.snapshot();
function reload(x,mode='enabled',i=6){
 const y=profile(f,trace[i],{mode,storage:x.storage});
 y.workflow.select(y.records.load(f.round),true);
 return y;
}
async function selected(i=6){
 const x=profile(f,trace[i]);await x.open();
 return {...x,q:await x.estimate()};
}

test('independent intake is a separate choice, with stable roster, fresh cutoffs and no votes assigned',()=>{
 const d=review(f.inputs.manifestRaw,f.inputs.claimModes,'independent');
 a.equal(d.plan.path,'independent');a.equal(d.plan.stages,undefined);
 const next=proposeDates(d,{ledger:7600,hash:'f'.repeat(64),closedAtMs:1600000000000}).next;
 a.deepEqual(next.plan.policy.reviewers,f.plan.policy.reviewers);
 a.deepEqual(next.plan.policy.recipients,f.plan.policy.recipients);
 a.deepEqual([next.plan.decisionThrough,next.plan.claimThrough,next.plan.requiredLiveUntil],[10000,11200,132160]);
 a.notEqual(next.plan.policyDigest,d.plan.policyDigest);
 a.throws(()=>review(f.inputs.manifestRaw,['recipient','reviewer-a-relay'],'independent'));
 a.equal(review(f.inputs.manifestRaw,f.inputs.claimModes).plan.stages.length,7);
});

async function exercise(round,events,decision,expectedRefund){
 let file=null;
 const stores=new Map();
 const sends=[];
 for(const event of events){
  const {actor,actionKey,method}=event.step;
  if(!stores.has(actor))stores.set(actor,memory());
  const x=profile(round,event,{storage:stores.get(actor)}),w=x.workflow;
  await x.open(file);
  a.equal(current(x).session.selection,null);
  a.equal(current(x).quote,null);
  a.ok(current(x).options.some(t=>t.actionKey===actionKey));
  a.deepEqual(effects(x),[]);
  a.equal(x.records.last(true),round.round);
  a.equal(x.storage.map.has(LAST),true);
  a.equal(x.records.last(false),null);
  const before=current(x).session.proof?.state;
  const q=await x.estimate();
  a.equal(expectedRole(current(x).session).account,actor);
  if(event.step.index===2&&event.step.role==='reviewer'){
   a.equal(q.actor,round.plan.policy.reviewers[2]);
   a.equal(before.decision[0],'Pending');
  }
  a.deepEqual(effects(x),[]);
  a.equal(await w.sign(q),event.hash);
  a.deepEqual(effects(x),['prompt']);
  a.throws(()=>x.records.serialize(current(x).session));
  a.equal(await w.send(q),'PENDING');
  a.equal(current(x).signed,false);
  a.deepEqual(effects(x),['prompt','sendTransaction']);
  x.included();a.equal(await w.lookup(),'RECONCILED');
  const {session:s,observation}=current(x);
  a.equal(s.pending,null);a.equal(s.selection,null);a.equal(s.completed,sends.length+1);
  if(['approve','reject'].includes(method)){
   a.equal(s.proof.state.total_paid,before.total_paid);
   a.equal(s.proof.state.total_refunded,before.total_refunded);
  }
  const report=parseReport(x.statements.exportData(s,observation).report);
  a.equal(report.round,round.round);a.deepEqual(report.state,s.proof.state);
  a.equal(report.totals.remainingCommittedStroops,s.proof.remainingStroops);
  a.equal(report.receiptProvenanceVerified,false);a.equal(report.paymentAuthority,false);
  sends.push(event.hash);
  file=x.records.serialize(s);
  a.equal(JSON.parse(file).schema,SCHEMA);
  a.doesNotMatch(file,/signedXdr|unsignedXdr|simulationRaw|pending|Synthetic /);
  if(s.proof.state.closed)a.deepEqual(current(x).options,[]);
 }
 const x=profile(round,events.at(-1)),closed=x.records.reopen(file);
 a.equal(closed.proof.state.closed,true);a.equal(closed.proof.state.decision[0],decision);
 a.equal(closed.proof.state.total_refunded,expectedRefund);
 a.equal(closed.proof.remainingStroops,'0');
 a.deepEqual(closed.proof.stages.map(t=>t.txHash),sends);a.equal(sends.length,new Set(sends).size);
 a.equal(closed.reconciled,false);
 a.deepEqual(x.test.log,[]);
}
test('the same funded history splits, pays both clears during the tie and supports either C decision across profiles',async()=>{
 a.deepEqual(trace.slice(0,6).map(x=>x.hash),approve.slice(0,6).map(x=>x.hash));
 a.deepEqual(trace.slice(2,6).map(x=>x.step.actionKey),['approve:0','reject:1','claim_base:2','claim_base:0']);
 a.deepEqual([trace.length,approve.length],[10,9]);
 await exercise(f,trace,'Rejected','0');
 await exercise(other,approve,'Approved','0');
});
test('a late close returns only unpaid principal, including a split with no C, or the missing bonus',async()=>{
 for(const [votes,options,decision,amount] of [
  ['YN',{},'Expired','3000000'],['NY',{skipBase0:true},'Expired','7000000'],
  ['YNN',{skipBonus0:true},'Rejected','1000000'],['NYY',{alternate:true},'Approved','0']
 ]){
  const round=fixture(votes,options);await exercise(round,frames(round),decision,amount);
 }
});
test('fresh state precedes any choice, C has both ballots, leaving or reselecting drops the quote',async()=>{
 const x=profile(f,trace[6]),w=x.workflow;
 w.select(x.records.reopen(supplied(f,6)));await w.persist();
 a.deepEqual(current(x).options,[]);a.throws(()=>w.choose('approve:2'),/STATE_REQUIRED/);
 await w.checkState();
 a.deepEqual(current(x).options.map(t=>t.actionKey),['approve:2','reject:2']);
 const q=await x.estimate();
 w.choose('approve:2');
 a.equal(current(x).quote,null);a.equal(current(x).identity,null);
 a.equal(current(x).session.selection.method,'approve');
 w.choose(null);
 a.equal(current(x).session.selection,null);
 await a.rejects(w.sign(q));
 a.deepEqual(effects(x),[]);
});
test('only exact session, actor, network and state survive to the extension prompt',async()=>{
 for(const reason of ['actor','network','changed','hide','stale']){
  const x=await selected(),w=x.workflow;
  if(reason==='actor')x.test.address=f.plan.policy.reviewers[0];
  if(reason==='network')x.test.network='PUBLIC';
  if(reason==='changed')x.test.data=trace[6].after;
  if(reason==='hide')w.invalidate();
  if(reason==='stale')x.test.now+=421000;
  await a.rejects(w.sign(x.q));
  a.deepEqual(effects(x),[]);a.equal(current(x).quote,null);
  a.equal(x.records.load(f.round).pending,null);
 }
});
test('permission checks never grant themselves and an account switch during a prompt leaves the original locked',async()=>{
 const x=profile(f,trace[6]),w=x.workflow;await x.open();w.choose('reject:2');
 x.test.allowed=false;a.equal(await w.access(),'permission');
 await a.rejects(w.estimate('0.1'),/ADDRESS_FIRST/);
 await w.checkState();w.choose('reject:2');a.equal(await w.access(),'permission');
 a.equal(await w.access(true),'match');
 const q=await w.estimate('0.1');
 x.test.prompt=()=>{x.test.address=f.plan.policy.reviewers[1];};
 await a.rejects(w.sign(q),/WALLET_ACCOUNT/);
 a.deepEqual(effects(x),['prompt']);a.equal(current(x).signed,false);
 const y=reload(x);a.equal(current(y).session.pending.txHash,q.txHash);
 await a.rejects(y.workflow.send(q));a.deepEqual(effects(y),[]);
});
test('lost dispatch response stays locked across reload, with exactly one attempt and receipt-only recovery',async()=>{
 const x=await selected(),w=x.workflow;
 await w.sign(x.q);x.test.interrupt=true;
 await a.rejects(w.send(x.q),/RESPONSE_LOST/);
 await a.rejects(w.send(x.q));
 a.deepEqual(effects(x),['prompt','sendTransaction']);
 const y=reload(x,'inspect');
 y.test.receipt='NOT_FOUND';a.equal(await y.workflow.lookup(),'NOT_FOUND');
 a.equal(current(y).canRetire,false);await a.rejects(y.workflow.retire());
 await a.rejects(y.workflow.sign(x.q));await a.rejects(y.workflow.send(x.q));
 y.included();y.test.receipt='SUCCESS';a.equal(await y.workflow.lookup(),'RECONCILED');
 a.equal(current(y).session.completed,7);a.ok(y.records.serialize(current(y).session));
 a.deepEqual(current(y).options,[]);a.deepEqual(effects(y),[]);
});
test('cancelled signing permits retirement only after an exact NOT_FOUND and both expiry boundaries',async()=>{
 const x=await selected(),w=x.workflow;
 x.test.prompt=()=>{throw Error('cancel')};await a.rejects(w.sign(x.q),/WALLET_CANCELLED/);
 const y=reload(x);
 y.test.receipt='FAILED';await y.workflow.lookup();await a.rejects(y.workflow.retire());
 y.test.receipt='NOT_FOUND';await y.workflow.lookup();
 await a.rejects(y.workflow.retire(),{code:'RECOVERY_OBSERVATION'});
 const input=observationInput(current(y).session,x.q.maxLedger+1);
 y.test.data={getNetwork:input.networkRaw,getLedgerEntries:input.batchRaw,getLedgers:input.checkpointRaw,horizon:input.horizonRaw};
 y.test.now=input.nowMs;
 await y.workflow.lookup();a.equal(await y.workflow.retire(),'RETIRED');
 a.equal(current(y).session.pending,null);a.equal(current(y).session.retired.length,1);
 a.deepEqual(effects(x),['prompt']);a.deepEqual(effects(y),[]);
});
test('receipt saved before failed state read survives restart with export and further action blocked',async()=>{
 const x=await selected(),w=x.workflow;
 await w.sign(x.q);await w.send(x.q);x.included();x.test.readFailure=true;
 await a.rejects(w.lookup(),/TEST_READ/);a.equal(current(x).outcome,'RECEIPT');
 const y=reload(x,'recovery',7);a.equal(current(y).session.completed,7);
 a.equal(current(y).session.reconciled,false);a.throws(()=>y.records.serialize(current(y).session));
 a.deepEqual(current(y).options,[]);
 await y.workflow.checkState();a.ok(y.records.serialize(current(y).session));
 a.equal(current(y).options.length,2);a.deepEqual(effects(y),[]);
});
test('disabled starts, inspect and recovery respect existing journals without loading the wrong mode',async()=>{
 for(const mode of ['off','inspect','recovery']){
  const x=profile(f,trace[6],{mode});
  a.throws(()=>x.records.start(f.inputs,f.saltHex),/INDEPENDENT_START_OFF/);
  if(mode==='off'){a.throws(()=>x.records.reopen(supplied(f,6)),/INDEPENDENT_DISABLED/);continue;}
  await x.open();a.equal(current(x).options.length,mode==='recovery'?2:0);
  if(mode==='inspect')await a.rejects(x.workflow.access(),/INDEPENDENT_DISABLED/);
  a.ok(x.records.serialize(current(x).session));
  const y=profile(f,trace[1],{mode});await y.open();
  a.equal(current(y).options.length,0);await a.rejects(y.workflow.access());
 }
});
test('unavailable storage, foreign record and a busy round lock cannot open a signing request',async()=>{
 const store=memory();let locked=false;
 const x=profile(f,trace[6],{storage:store,lock:(id,action)=>{if(locked)throw Error('OTHER_TAB');return action()}});
 await x.open();const q=await x.estimate();locked=true;await a.rejects(x.workflow.sign(q),/OTHER_TAB/);
 a.deepEqual(effects(x),[]);
 locked=false;await x.workflow.checkState();const next=await x.estimate();
 const key=LOCAL+'/'+f.round;store.map.set(key,store.map.get(key)+' ');
 await a.rejects(x.workflow.sign(next),{code:'RECOVERY_STALE'});a.deepEqual(effects(x),[]);
 const y=profile(f,trace[2],{storage:{...memory(),setItem(){throw Error('storage disabled')}}});
 await a.rejects(y.open(),{code:'RECOVERY_STORAGE'});a.deepEqual(y.test.log,[]);
});

test('a disabled origin clears the selected ballot and quote before the signature prompt',async()=>{
 let visible=true;
 const x=profile(f,trace[6],{enabled:()=>visible});
 await x.open();const q=await x.estimate();visible=false;
 await a.rejects(x.workflow.sign(q),/UNAVAILABLE/);
 const snap=current(x);
 a.equal(snap.observation,null);a.equal(snap.session.selection,null);
 a.equal(snap.quote,null);a.equal(snap.identity,null);a.equal(snap.signed,false);
 visible=true;await a.rejects(x.workflow.sign(q));a.deepEqual(effects(x),[]);
});
test('inspect permits original lookup but cannot retire even a local reservation with no dispatch',async()=>{
 const x=await selected();x.test.prompt=()=>{throw Error('cancel')};
 await a.rejects(x.workflow.sign(x.q),/WALLET_CANCELLED/);
 const y=reload(x,'inspect');y.test.receipt='NOT_FOUND';
 a.equal(await y.workflow.lookup(),'NOT_FOUND');a.equal(current(y).canRetire,false);
 await a.rejects(y.workflow.retire(),/INDEPENDENT_DISABLED/);
 a.equal(current(y).session.pending.txHash,x.q.txHash);a.deepEqual(effects(y),[]);
});
test('an independent ten-receipt file cannot be summarized with the fixed-sequence organizer importer',async()=>{
 const {fromSelection}=require('../app/organizer-round-files.cjs');
 await a.rejects(fromSelection({manifestRaw:f.inputs.manifestRaw,claimModes:f.inputs.claimModes,
  history:{round:f.round,receipts:[new Blob([supplied(f,10)])],report:new Blob(['{}'])}}),
  e=>e.code==='FILE_SELECTION'&&/independent review file on Run a round/.test(e.message));
});
