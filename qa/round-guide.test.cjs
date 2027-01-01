'use strict';
// Synthetic decisions over a published policy. These are UI and historical
// boundary checks, never a new observation, wallet prompt or network request.
const test=require('node:test'),a=require('node:assert/strict');
const {inputsFor}=require('./independent-adapter.cjs');
const {initialState,choices,transition}=require('../app/round-independent.cjs');
const {view}=require('../app/round-views.cjs');
const {review,ceiling}=require('../app/round-start.cjs');
const {policy}=require('../evidence/jdbs/intended-policy.json');
const {round}=require('../evidence/jdbs/receipt-index.json');
const planning=policy.decision_end-2400,D=policy.decision_end,C=policy.claim_end;
const manifest=inputsFor(policy,planning).manifestRaw;
const draft=path=>review(manifest,['reviewer-a-relay','reviewer-a-relay'],path);
const {plan,inputs}=draft('independent');
function replay(...keys){
 let state=initialState(),completed=0;
 for(const key of keys){
  const step=choices(plan,state,completed,planning).find(t=>t.actionKey===key);
  a.ok(step,key);
  state=transition(plan,state,completed++,step,planning);
 }
 const remainingStroops=String(BigInt(plan.poolStroops)-BigInt(state.total_paid)-BigInt(state.total_refunded));
 return {plan,inputs,completed,reconciled:true,round,proof:{state,remainingStroops,stages:[]}};
}
const deployed=replay('deploy:-');
const funded=(...k)=>replay('deploy:-','fund:-',...k);
const tie=funded('approve:0','reject:1');
function render(session,ledger,overrides={},otherDraft){
 const observation=ledger?{ledger,closedAtMs:1600000000000,codeUntil:plan.requiredLiveUntil,
  instanceUntil:plan.requiredLiveUntil}:null;
 const options=ledger&&session?choices(plan,session.proof.state,session.completed,ledger):[];
 const doc={createElement(tag){return {tag,children:[],append(...items){this.children.push(...items)},
  setAttribute(){},addEventListener(){}}}};
 const tree=view({doc,draft:otherDraft,snapshot:{saved:!!session,session,options,observation,mode:'enabled',...overrides},
  online:true,can:()=>true,canCreate:true,canSave:true,on(){throw Error('Unexpected gesture')}});
 const all=node=>[node,...node.children.flatMap(all)],nodes=all(tree);
 return {text:nodes.map(n=>n.textContent).filter(Boolean).join(' '),
  get:id=>nodes.find(n=>n.id==='rc-'+id)};
}

test('split voting guidance distinguishes the signing margin from the closed decision ledger',()=>{
 const early=render(tie,D-37);
 a.match(early.text,/Reviewer C can decide/);
 a.equal(early.get('pick-reject-2').disabled,false);
 for(const ledger of [D-36,D-1]){
  const x=render(tie,ledger);
  a.doesNotMatch(x.text,/Reviewer C can decide|Choose a ballot|Voting has ended/);
  a.match(x.text,/more than 36 ledgers/);
  a.equal(x.get('pick-approve-2').disabled,true);
  a.equal(x.get('pick-claim_base-0').disabled,false);
 }
 for(const ledger of [D,D+1]){
  const x=render(tie,ledger);
  a.match(x.text,/Voting has ended/);
  a.match(x.text,/No majority was reached/);
  a.doesNotMatch(x.text,/Reviewer C can decide|Choose a ballot|The vote is split/);
  a.equal(x.get('pick-approve-2'),undefined);
  a.equal(x.get('pick-reject-2'),undefined);
  a.equal(x.get('pick-claim_base-2').disabled,false);
 }
});
test('claim guidance and first close respect the exact ledger boundary for every decision',()=>{
 for(const session of [funded(),tie,funded('approve:0','approve:1'),funded('reject:0','reject:1')]){
  const early=render(session,C-37);
  a.match(early.text,/Unpaid clear awards remain available/);
  a.equal(early.get('pick-claim_base-0').disabled,false);
  for(const ledger of [C-36,C-1]){
   const x=render(session,ledger);
   a.equal(x.get('pick-claim_base-0').disabled,true);
   a.match(x.text,/more than 36 ledgers/);
   a.doesNotMatch(x.text,/Unpaid clear awards remain available/);
  }
  const cutoff=render(session,C);
  a.match(cutoff.text,/claim cutoff ledger has closed/);
  a.ok(cutoff.text.includes((C+1).toLocaleString('en-US')));
  a.doesNotMatch(cutoff.text,/Unpaid clear awards remain available|separate claims/);
  for(const id of ['pick-claim_base-0','pick-claim_base-2','pick-claim_tranche-0',
    'pick-claim_tranche-1','pick-claim_tranche-2','pick-close'])a.equal(cutoff.get(id),undefined);
  const next=render(session,C+1);
  a.equal(next.get('pick-close').disabled,false);
  a.equal(next.get('pick-claim_base-0'),undefined);
  a.doesNotMatch(next.text,/Unpaid clear awards remain available/);
 }
});
test('a vote and a claim in their respective last ledgers still count in historical replay',()=>{
 const apply=(s,ledger,method)=>{
  const option=choices(plan,s.proof.state,s.completed,ledger).find(t=>t.method===method);
  a.ok(option);
  return transition(plan,s.proof.state,s.completed,option,ledger);
 };
 a.deepEqual(apply(tie,D,'reject').decision,['Rejected']);
 a.equal(apply(tie,C,'claim_base').total_paid,'4000000');
});
test('receipt-only and unreconciled views give no current voting, claim, or handoff permission',()=>{
 for(const x of [render(tie,null),render({...tie,reconciled:false},D-500),
   render(tie,D-500,{saved:false})]){
  a.match(x.text,/supplied receipts show a split vote/i);
  a.doesNotMatch(x.text,/Reviewer C can decide|Unpaid clear awards remain available|No majority was reached/);
  for(const id of ['pick-approve-2','pick-claim_base-0','handoff','state'])a.equal(x.get(id),undefined);
 }
});
test('the independent setup explains its first download and never shows a preset receipt or statement export',()=>{
 const planOnly=render(null,null,{},draft('independent'));
 a.equal(planOnly.get('choose').textContent,'Assign a contract address');
 a.match(planOnly.text,/Leaving without voting keeps the same reviewer next/);
 a.match(planOnly.text,/first round file.*creation receipt and state match/);
 a.equal(planOnly.get('handoff'),undefined);
 a.ok(planOnly.get('plan-export'));a.ok(planOnly.get('policy-export'));
 const initial=render(replay(),planning);
 a.equal(initial.get('handoff'),undefined);a.equal(initial.get('state'),undefined);
 const confirmed=render(deployed,planning+1);
 a.equal(confirmed.get('handoff').textContent,'Download round file');
 a.equal(confirmed.get('state').textContent,'Download state report');
 for(const id of ['receipts','statement'])a.equal(confirmed.get(id),undefined);
 for(const id of [undefined,'reject-all','reject-residual'])
  a.equal(render(null,null,{},draft(id)).get('choose').textContent,'Make a round file');
});
test('historical creation charges explain the limit without raising it or approving an estimate',()=>{
 for(const id of ['sbwd','jdbs','o3e3']){
  const index=require('../evidence/'+id+'/receipt-index.json');
  a.equal(index.receipts[0].ordinal,0);
  a.ok(BigInt(index.receipts[0].feeChargedStroops)>1000000n);
 }
 for(const s of [replay(),deployed]){
  const selection=choices(plan,s.proof.state,s.completed,planning)[0];
  const page=render({...s,selection},planning,{identity:'match'});
  a.equal(page.get('cap').value,'0.1');
  a.equal(ceiling(s,page.get('cap').value).creationReview,null);
  a.ok(!page.get('approve-estimate').checked);
  a.equal(page.get('sign'),undefined);
  if(s.completed===0){
   a.match(page.text,/SBWD, JDBS and O3E3/);
   a.equal(ceiling(s,'1.5').feeCapStroops,'15000000');
   a.throws(()=>ceiling(s,'1.5000001'));
  }else{
   a.doesNotMatch(page.text,/SBWD, JDBS and O3E3/);
   a.throws(()=>ceiling(s,'0.1000001'));
  }
 }
});
