'use strict';

// Every actor, observation and receipt in this suite is fictional. The existing
// offline SDK transport never contacts Testnet, a browser extension or a signer.
const test = require('node:test');
const a = require('node:assert/strict');
const {fixture} = require('./independent-receipts-fixture.cjs');
const {memory,supplied,alter} = require('./independent-handoff-fixture.cjs');
const {frames,profile} = require('./independent-workflow-fixture.cjs');
const {review,proposeDates,expectedRole} = require('../app/round-start.cjs');
const {verifyReceiptPrefix} = require('../app/organizer-round-receipts.cjs');
const {isCommittee,choices,transition,initialState,pickId,actionKey,roundIdentitySha256} = require('../app/round-independent.cjs');
const {parseReport} = require('../app/operator-state-change.cjs');
const {SCHEMA,COMMITTEE} = require('../app/round-independent-files.cjs');
const read = (f,plan=f.plan,rows=f.rawReceipts)=>verifyReceiptPrefix({plan,round:f.round,rawReceipts:rows});
const example = (votes,options={})=>fixture(votes,{committee:true,...options});
const first = example('YNN',{capped:0,order:['C','base0','B','bonus2','base2'],
  relays:{base0:2,base2:1,bonus2:1,close:2}});
const trace = frames(first);
const point = (p=first.plan)=>{
  let s=initialState(),n=0;
  const at=(l=p.planningLedger)=>choices(p,s,n,l);
  const take=(key,l=p.planningLedger)=>{
    const t=at(l).find(x=>x.actionKey===key);
    a.ok(t,key); s=transition(p,s,n,t,l);n++;return t;
  };
  take('deploy:-');take('fund:-');
  return {at,take,get state(){return s;},get ordinal(){return n;}};
};
const visible = x=>x.workflow.snapshot();
const legacyModes=['reviewer-a-relay','reviewer-a-relay'];
const legacy = f=>review(f.inputs.manifestRaw,legacyModes,'independent').plan;
const vote = t=>t.role==='reviewer';
const starts = ['approve','reject'];
test('committee intake supports either capped recipient and keeps the original guide strict',()=>{
  for(const capped of [0,2]){
    const f=example('NN',{capped,order:['A','B','bonus'+(2-capped)]});
    const draft=review(f.inputs.manifestRaw,f.plan.claimModes,'independent');
    a.ok(isCommittee(draft.plan));a.equal(isCommittee({...draft.plan}),false);
    a.equal(draft.plan.bonusStroops[capped],'0');
    a.equal(draft.plan.bonusStroops[2-capped],'1000000');
    a.throws(()=>legacy(f),{code:'BONUSES'});
    a.throws(()=>review(f.inputs.manifestRaw,['committee-relay',legacyModes[1]],'independent'));
    a.throws(()=>review(f.inputs.manifestRaw,f.plan.claimModes,'reject-all'));
    const {next}=proposeDates(draft,{ledger:8000,hash:'a'.repeat(64),closedAtMs:1600000000000});
    a.ok(isCommittee(next.plan));a.deepEqual(next.plan.claimModes,draft.plan.claimModes);
    a.equal(next.plan.claimThrough,11600);a.equal(next.plan.decisionThrough,10400);
    a.notEqual(next.plan.policyDigest,draft.plan.policyDigest);
    a.equal(next.plan.paymentAuthority,false);a.equal(next.plan.maySign,false);
  }
});
test('each of six reviewer orders admits all eight vote vectors, ending at the first two matching votes',()=>{
  const p=first.plan;
  let combinations=0;
  for(const [i,j,k] of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]) {
    for(const firstVote of starts)for(const secondVote of starts)for(const lastVote of starts){
      const x=point();
      a.equal(x.at().filter(vote).length,6);
      const action=x.take(firstVote+':'+i);
      a.equal(action.actor,p.policy.reviewers[i]);a.equal(action.destination,null);
      a.equal(action.amountStroops,'0');a.equal(x.at().filter(vote).length,4);
      a.ok(!x.at().some(t=>vote(t)&&t.index===i));
      x.take(secondVote+':'+j);
      if(firstVote!==secondVote){
        a.deepEqual(x.at().filter(vote).map(t=>t.index),[k,k]);
        a.equal(x.state.decision[0],'Pending');
        a.equal(x.at().filter(t=>t.method==='claim_base').length,6);
        a.equal(x.at().filter(t=>t.method==='claim_tranche').length,0);
        x.take(lastVote+':'+k);
      }
      const result=firstVote===secondVote?firstVote:lastVote;
      a.equal(x.state.decision[0],result==='approve'?'Approved':'Rejected');
      a.equal(x.state.total_paid,'0');a.equal(x.state.total_refunded,'0');
      a.equal(x.at().filter(vote).length,0);
      const payouts=x.at().filter(t=>t.method==='claim_tranche');
      a.deepEqual(payouts.map(t=>t.index),result==='approve'?[1,1,1]:[2,2,2]);
      a.ok(payouts.every(t=>t.amountStroops==='1000000'));combinations++;
    }
  }
  a.equal(combinations,48);
});
test('each action binds one payer and one beneficiary, repeated and zero claims disappear for every payer',()=>{
  const x=point(),p=first.plan;
  for(const key of ['reject:2','claim_base:0@1','reject:1','claim_tranche:2@2','claim_base:2@0']){
    const options=x.at();
    a.equal(new Set(options.map(actionKey)).size,options.length);
    a.equal(new Set(options.map(pickId)).size,options.length);
    const step=options.find(t=>t.actionKey===key);
    if(!vote(step)){
      a.equal(step.destination,p.policy.recipients[step.index]);
      a.equal(step.actor,p.policy.reviewers[step.relayIndex]);
      for(const changed of [{actor:p.policy.sponsor},{destination:p.policy.sponsor},
        {relayIndex:7},{relayIndex:-0},{index:null},{amountStroops:'0'},{actionKey:key.split('@')[0]}]){
        a.throws(()=>transition(p,x.state,x.ordinal,{...step,...changed},p.planningLedger));
      }
    }
    x.take(key);
    a.equal(x.at().some(t=>t.method===step.method&&t.index===step.index),false);
    a.ok(!x.at().some(t=>t.method==='claim_tranche'&&t.index===0));
  }
  a.equal(x.state.total_paid,'8000000');
  a.equal(x.at(p.claimThrough).length,0);
  a.equal(x.at(p.claimThrough+1).length,3);
  const close=x.take('close:-@2',p.claimThrough+1);
  a.equal(close.destination,null);a.equal(close.amountStroops,'0');
  a.equal(x.at(p.claimThrough+1).length,0);
});
test('a missed voter never prevents another reviewer from closing to the sponsor, even without A',()=>{
  const x=point(),p=first.plan;
  x.take('approve:2'); x.take('claim_base:2@1');
  a.ok(x.at(p.decisionThrough).some(vote));
  a.ok(!x.at(p.decisionThrough+1).some(vote));
  a.ok(!x.at(p.claimThrough).some(t=>t.method==='close'));
  const closing=x.at(p.claimThrough+1);
  a.deepEqual(closing.map(t=>t.actor),p.policy.reviewers);
  a.ok(closing.every(t=>t.destination===p.policy.sponsor&&t.amountStroops==='6000000'));
  x.take('close:-@1',p.claimThrough+1);
  a.equal(x.state.decision[0],'Expired');a.equal(x.state.total_refunded,'6000000');
});
test('old and committee handoffs cannot silently change modes or replace one another in a journal',async()=>{
  const f=example('YNN'),p=legacy(f),raw=supplied(f,2),q=profile(f,frames(f)[2]);
  a.equal(p.policyDigest,f.plan.policyDigest);a.notEqual(p.reviewSha256,f.plan.reviewSha256);
  a.notEqual(roundIdentitySha256(p,f.saltHex,f.round),roundIdentitySha256(f.plan,f.saltHex,f.round));
  a.equal(JSON.parse(raw).schema,COMMITTEE);
  for(const change of [{schema:SCHEMA},{claimModes:legacyModes},{schema:SCHEMA,claimModes:legacyModes},
    {path:'reject-residual'},{roundIdentitySha256:'0'.repeat(64)}]){
    a.throws(()=>q.records.reopen(alter(raw,change)));
  }
  await q.open(raw);
  const v3=q.records.reopen(supplied({...f,plan:p},2));
  a.throws(()=>q.records.save(v3),{code:'RECOVERY_CONFLICT'});
  a.ok(isCommittee(q.records.load(f.round).plan));
  a.throws(()=>read(f,{...f.plan}));
  a.throws(()=>read(first,p));
});
test('authenticating the chosen payer and beneficiary rejects receipt substitutions and impossible votes',()=>{
  const f=example('YNN',{order:['C','A','base0','base2','B','bonus2'],relays:{base0:2,base2:1,bonus2:2,close:1}});
  const r=read(f);
  a.deepEqual(r.history.slice(2,5).map(t=>t.actionKey),['reject:2','approve:0','claim_base:0@2']);
  a.equal(r.totalFeeStroops, String(1000*r.count));
  a.throws(()=>read(f,legacy(f)));
  const copy=f.rawReceipts.slice();copy[3]=copy[2];a.throws(()=>read(f,f.plan,copy));
  for(const fault of ['destination','signer','claim-index','vote-transfer']){
    a.throws(()=>read(example('YNN',{fault,order:['C','A','base0','base2','B','bonus2']})));
  }
  for(const order of [['B','B'],['C','B','A'],['A','B','held'],['C','B','bonus0']]){
    a.throws(()=>read(example('YNN',{capped:0,order})));
  }
});
async function journey(f,events,status,paid,refunded){
  let packet;
  const stores=new Map();
  for(const [i,event] of events.entries()){
    const {actor,method,actionKey}=event.step;
    if(!stores.has(actor))stores.set(actor,memory());
    const x=profile(f,event,{storage:stores.get(actor)}),w=x.workflow;
    await x.open(packet);
    a.equal(visible(x).session.selection,null);
    a.ok(visible(x).options.some(t=>t.actionKey===actionKey));
    const before=visible(x).session.proof?.state;
    const quote=await x.estimate();
    a.equal(quote.actor,actor);a.equal(expectedRole(visible(x).session).account,actor);
    a.equal(quote.amountStroops,event.step.amountStroops);
    a.equal(await w.sign(quote),event.hash);
    a.throws(()=>x.records.serialize(visible(x).session));
    a.equal(await w.send(quote),'PENDING');
    a.throws(()=>x.records.serialize(visible(x).session));
    x.included();a.equal(await w.lookup(),'RECONCILED');
    const {session:s,observation}=visible(x);
    a.equal(s.proof.stages[i].source,actor);
    a.equal(s.proof.history[i].actionKey,actionKey);
    if(['approve','reject'].includes(method))a.equal(s.proof.state.total_paid,before.total_paid);
    a.equal(s.proof.state.total_refunded,i===events.length-1?refunded:'0');
    const report=parseReport(x.statements.exportData(s,observation).report);
    a.equal(report.totals.remainingCommittedStroops,s.proof.remainingStroops);
    a.equal(report.paymentAuthority,false);a.equal(report.receiptProvenanceVerified,false);
    packet=x.records.serialize(s);
    a.equal(JSON.parse(packet).schema,COMMITTEE);
    a.doesNotMatch(packet,/simulationRaw|pending|signedXdr|unsignedXdr|Synthetic /);
  }
  const fresh=profile(f,events.at(-1)),end=fresh.records.reopen(packet);
  a.equal(end.reconciled,false);a.equal(end.proof.state.closed,true);
  a.equal(end.proof.state.decision[0],status);
  a.equal(end.proof.state.total_paid,paid);
  a.equal(end.proof.state.total_refunded,refunded);a.equal(end.proof.remainingStroops,'0');
  a.deepEqual(end.proof.stages.map(r=>r.txHash),events.map(e=>e.hash));
  a.equal(fresh.test.log.length,0);
  return stores;
}
test('rejection with A absent, C first, B deciding, one positive bonus and C closing',async()=>{
  const profiles=await journey(first,trace,'Rejected','8000000','0');
  a.equal(profiles.has(first.plan.policy.reviewers[0]),false);
});
test('approval by B and C, C relays held claim before a clear, and B refunds the remainder',async()=>{
  const f=example('NYY',{capped:2,order:['B','C','held','base0'],relays:{held:2,base0:1,close:1}});
  await journey(f,frames(f),'Approved','3000000','5000000');
});
test('C starts, A breaks a split, all reviewers relay and two bonuses settle in reverse order',async()=>{
  const f=example('YNY',{order:['C','B','base2','base0','A','held'],relays:{base0:1,base2:2,held:0,close:2}});
  await journey(f,frames(f),'Approved','9000000','0');
  const r=example('YNN',{order:['A','C','base2','B','bonus2','bonus0','base0'],relays:{base0:1,base2:2,bonus0:2,bonus2:1,close:1}});
  await journey(r,frames(r),'Rejected','9000000','0');
});
test('one C ballot expires and B closes with the exact unpaid amount',async()=>{
  const f=example('YNN',{order:['C','base0'],relays:{base0:1,close:1}});
  await journey(f,frames(f),'Expired','4000000','5000000');
});

test('another reviewer cannot sign the selected relay or reuse its old estimate',async()=>{
  const x=profile(first,trace[3]),w=x.workflow;
  await x.open();
  const quote=await x.estimate();
  a.equal(quote.actor,first.plan.policy.reviewers[2]);
  w.choose('claim_base:0@1');
  a.equal(visible(x).quote,null);
  await a.rejects(w.access(),/WALLET_ACCOUNT/);
  await a.rejects(w.sign(quote));
  a.equal(x.test.log.includes('prompt'),false);
  a.equal(x.test.log.includes('sendTransaction'),false);
});
test('a lost answer keeps the exact original locked against reassignment, replacement and export',async()=>{
  const x=profile(first,trace[3]),w=x.workflow;
  await x.open();
  const q=await x.estimate();
  await w.sign(q);x.test.interrupt=true;
  await w.send(q).catch(()=>{});
  const s=x.records.load(first.round);
  a.equal(s.pending.sent,true);a.equal(s.pending.txHash,trace[3].hash);
  a.equal(s.pending.actor,first.plan.policy.reviewers[2]);
  a.throws(()=>w.choose('claim_base:0@1'));a.throws(()=>x.records.serialize(s));
  await a.rejects(w.send(q));
  a.equal(x.test.log.filter(v=>v==='sendTransaction').length,1);
  const y=profile(first,trace[3],{storage:x.storage});
  y.workflow.select(y.records.load(first.round),true);
  y.included();a.equal(await y.workflow.lookup(),'RECONCILED');
  a.equal(visible(y).session.proof.stages.at(-1).source,first.plan.policy.reviewers[2]);
  a.equal(y.test.log.includes('sendTransaction'),false);
});
test('the practice workspace flags a single bonus in either position without changing an ordinary plan',()=>{
  const {workspace}=require('../app/product-view.cjs');
  const {importPracticeManifest}=require('../app/product-model.cjs');
  for(const capped of [0,2,null]){
    const f=example('NN',{capped,order:['C','B']});
    const html=workspace(importPracticeManifest(f.inputs.manifestRaw),'browser-local-no-token');
    if(capped===null)a.doesNotMatch(html,/One bonus on rejection/);
    else{
      a.ok(html.includes('Recipient '+(capped+1)+' has no extra claim.'));
      a.ok(html.includes('Recipient '+(3-capped)+' can claim the full rejected amount.'));
      a.ok(html.includes('Choose Committee review'));
    }
  }
});
function render(f,n,ledger,selected=null){
  const {sessionAt}=require('./independent-observe-fixture.cjs');
  const {view}=require('../app/round-views.cjs');
  const {plan}=f;
  const session={...sessionAt(f,n),inputs:f.inputs,reconciled:true};
  const options=choices(plan,session.proof.state,n,ledger);
  if(selected)session.selection=options.find(t=>t.actionKey===selected);
  const observation={ledger,closedAtMs:1600000000000,codeUntil:plan.requiredLiveUntil,instanceUntil:plan.requiredLiveUntil};
  const byId=new Map();
  const doc={createElement(tag){return {tag,children:[],attrs:{},append(...items){this.children.push(...items);},
    setAttribute(k,v){this.attrs[k]=v;},addEventListener(){}};}};
  const root=view({doc,snapshot:{session,options,saved:true,mode:'enabled',observation},online:true,
    can:()=>true,canSave:true,canCreate:true,on(){throw Error('No gesture in rendering');}});
  function text(node){
    if(node.id){a.ok(!byId.has(node.id));byId.set(node.id,node);}
    return [node.textContent,...node.children.map(text)].filter(Boolean).join(' ');
  }
  return {text:text(root),get:id=>byId.get('rc-'+id)};
}
test('the guide names the actual unused reviewer during a tie and drops stale action prompts at both cutoffs',()=>{
  const f=example('YNY',{order:['C','B','A','held']});
  const y=render(f,4,1900);
  a.match(y.text,/Reviewer A can decide/);
  a.doesNotMatch(y.text,/Reviewer C can decide|If tied/);
  a.equal(y.get('pick-approve-0').disabled,false);a.equal(y.get('pick-reject-1'),undefined);
  const margin=render(f,4,f.plan.decisionThrough-36);
  a.equal(margin.get('pick-approve-0').disabled,true);a.doesNotMatch(margin.text,/can decide/);
  const missed=render(f,4,f.plan.decisionThrough);
  a.equal(missed.get('pick-approve-0'),undefined);a.match(missed.text,/Voting has ended/);
  const last=render(f,4,f.plan.claimThrough);
  a.equal(last.get('pick-claim_base-2-by-1'),undefined);a.equal(last.get('pick-close-by-2'),undefined);
  const closing=render(f,4,f.plan.claimThrough+1);
  a.equal(closing.get('pick-close-by-2').disabled,false);
  a.match(closing.get('pick-close-by-2').attrs['aria-label'],/Reviewer C/);
});
test('reviewer choice labels name the caller and the selected review names the correct fixed destination',()=>{
  const x=render(first,5,1900);
  a.match(x.text,/Recipient 1 keeps the clear award with no extra claim/);
  for(let j=0;j<3;j++){
    a.equal(x.get('pick-claim_tranche-0-by-'+j),undefined);
    const b=x.get('pick-claim_tranche-2-by-'+j);
    a.ok(b.attrs['aria-label'].endsWith('Reviewer '+'ABC'[j]));
    const checked=render(first,5,1900,'claim_tranche:2@'+j);
    a.ok(checked.text.includes('Fee payer · Reviewer '+'ABC'[j]+' '+first.plan.policy.reviewers[j]));
    a.ok(checked.text.includes('Recipient 3 '+first.plan.policy.recipients[2]));
  }
  const close=render(first,5,3210,'close:-@1');
  a.match(close.text,/Fee payer · Reviewer B/);
  a.ok(close.text.includes('Refund to sponsor '+first.plan.policy.sponsor));
});
