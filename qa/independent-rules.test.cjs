'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {reviewIndependent, isIndependent, initialState, choices, transition, roundIdentitySha256, actionKey} =
  require('../app/round-independent.cjs');
const {inputsFor} = require('./independent-adapter.cjs');
const {policy} = require('../evidence/jdbs/intended-policy.json');
const {deploymentId} = require('../app/organizer-testnet-identity.cjs');
const inputs = inputsFor(policy, policy.decision_end - 2400);
const plan = reviewIndependent(inputs);
const anchor = plan.planningLedger;

function exercise(p = plan) {
  let state = initialState(), ordinal = 0;
  const at = ledger => choices(p, state, ordinal, ledger ?? p.planningLedger);
  return {
    at,
    keys:ledger => at(ledger).map(actionKey),
    get state() {return state;},
    get count() {return ordinal;},
    take(key, ledger = p.planningLedger) {
      const action = at(ledger).find(s => s.actionKey === key);
      assert.ok(action, key);
      state = transition(p, state, ordinal, action, ledger);
      ordinal++;
      return action;
    }
  };
}
test('independent split leaves a held award pending while either clear can settle before C chooses', () => {
  const x = exercise();
  assert.deepEqual(x.keys(), ['deploy:-']);
  x.take('deploy:-');
  x.take('fund:-');
  x.take('approve:0');
  x.take('reject:1');
  assert.deepEqual(x.state.decision, ['Pending']);
  assert.equal(x.state.approvals, 1);
  assert.equal(x.state.rejections, 2);
  assert.deepEqual(x.keys().sort(), ['approve:2','claim_base:0','claim_base:2','reject:2']);
  x.take('claim_base:2');
  x.take('claim_base:0');
  assert.equal(x.state.total_paid, '6000000');
  assert.equal(x.take('reject:2').actor, policy.reviewers[2]);
  assert.equal(x.state.total_paid, '6000000');
  assert.deepEqual(x.state.decision, ['Rejected']);
  assert.deepEqual(x.keys(), ['claim_tranche:0','claim_tranche:2']);
});

const {reviewPlan,isReviewedPlan} = require('../app/organizer-round-intake.cjs');
const {historySha256} = require('../app/round-independent.cjs');
const {replay} = require('./independent-adapter.cjs');
const {accounting} = require('../app/round-accounting.cjs');
const modes = ['reviewer-a-relay','reviewer-a-relay'];
const fullInputs = {...inputs,path:'independent',claimModes:modes};

function funded(p=plan) {
  const x=exercise(p);
  x.take('deploy:-');
  x.take('fund:-');
  return x;
}
function immutable(o) {
  if (o && typeof o==='object') {
    assert.ok(Object.isFrozen(o));
    Object.values(o).forEach(immutable);
  }
}
test('independent intake issues only checked immutable policies with no predicted vote, claim or refund',()=>{
  assert.ok(isIndependent(plan));
  assert.equal(isReviewedPlan(plan),false);
  assert.equal(isIndependent(Object.freeze({...plan})),false);
  assert.equal(isIndependent(reviewPlan({...inputs,claimModes:modes})),false);
  assert.equal(isIndependent(reviewPlan({...inputs,claimModes:modes,path:'reject-all'})),false);
  assert.deepEqual(reviewIndependent(fullInputs),plan);
  assert.deepEqual(plan.policy,policy);
  assert.deepEqual(plan.bonusStroops,['1000000','0','2000000']);
  assert.deepEqual(plan.claimModes,modes);
  assert.equal(plan.requiredLiveUntil,policy.claim_end+120960);
  for (const key of ['stages','conditionalRefundStroops','unclaimedIndex','finalReceiptCount','predictedVote']) {
    assert.equal(Object.hasOwn(plan,key),false);
  }
  for (const field of ['mayAdvance','mayQuote','mayPrepare','maySign','maySend','mayDeploy','mayFund',
    'ACTUAL_ENABLED','ownershipVerified','paymentAuthority','liveStateVerified','transportEnabled']) {
    assert.equal(plan[field],false);
  }
  immutable(plan);
  immutable(initialState());
  immutable(funded().at());
  for (const input of [null,{...inputs,path:'independent'},{...inputs,hidden:1},
    {...fullInputs,claimModes:['recipient',modes[1]]},{...fullInputs,path:'reject-all'},
    {...inputs,manifestRaw:inputs.manifestRaw.replace('{','{"schema":"changed",')},
    {...inputs,artifactRaw:inputs.artifactRaw.replace('4000000','3999999')},
    Object.defineProperty({...inputs},'artifactRaw',{get:()=>{throw Error('must not be called')}})]) {
    assert.throws(()=>reviewIndependent(input),e=>!e.message.includes('must not be called'));
  }
  const noFirstBonus={...policy,baseline:['5000000','1000000','2000000']};
  assert.throws(()=>reviewIndependent(inputsFor(noFirstBonus,anchor)),{code:'BONUSES'});
  assert.throws(()=>reviewIndependent(inputsFor({...policy,dispute:2},anchor)));
  assert.throws(()=>reviewIndependent(inputsFor({...policy,claim_end:4294967295-120959},anchor)));
  assert.throws(()=>reviewIndependent(inputsFor({...policy,reviewers:[policy.recipients[0],...policy.reviewers.slice(1)]},anchor)));
});
test('review identity survives display-only redaction and binds the actual voter order, code, anchor, salt and policy',()=>{
  const redacted=reviewIndependent(inputsFor(policy,anchor,'Redacted'));
  const salt='37'.repeat(32),round=deploymentId(policy.sponsor,salt);
  const id=p=>roundIdentitySha256(p,salt,round);
  assert.notEqual(redacted.title,plan.title);
  assert.equal(redacted.reviewSha256,plan.reviewSha256);
  assert.equal(id(redacted),id(plan));
  assert.equal(historySha256(redacted,round),historySha256(plan,round,null));
  const otherSalt='89'.repeat(32),otherRound=deploymentId(policy.sponsor,otherSalt);
  assert.notEqual(roundIdentitySha256(plan,otherSalt,otherRound),id(plan));
  assert.throws(()=>roundIdentitySha256(plan,otherSalt,round));
  assert.throws(()=>roundIdentitySha256(plan,'00'.repeat(32),deploymentId(policy.sponsor,'00'.repeat(32))));
  assert.throws(()=>id({...plan}));
  for(const p of [reviewIndependent(inputsFor(policy,anchor+1)),
    reviewIndependent(inputsFor({...policy,reviewers:[...policy.reviewers].reverse()},anchor)),
    reviewIndependent(inputsFor({...policy,recipient_cap:'5000001'},anchor))]){
    assert.notEqual(id(p),id(plan));
    assert.notEqual(p.reviewSha256,plan.reviewSha256);
  }
});
test('each reviewer has both choices, a repeated bit cannot vote and a two-vote majority blocks C',()=>{
  for(const [votes,yes,no] of [['YY',3,0],['NN',0,3],['YNY',5,2],['YNN',1,6],['NYY',6,1],['NYN',2,5]]){
    const x=funded();
    for (const [i,ballot] of [...votes].entries()) {
      const available=x.at().filter(s=>s.role==='reviewer');
      assert.deepEqual(available.map(s=>s.method),['approve','reject']);
      for (const s of available) {
        assert.equal(s.index,i); assert.equal(s.feePayer,policy.reviewers[i]);
        assert.equal(s.actor,s.feePayer); assert.equal(s.amountStroops,'0');
        assert.equal(s.destination,null); assert.equal(s.authorization,'reviewer-only');
        assert.deepEqual(s.argumentList,[{type:'address',value:s.actor}]);
        assert.equal(s.stage,'reviewer-'+'abc'[i]);
      }
      const s=x.take((ballot==='Y'?'approve:':'reject:')+i);
      assert.equal(x.state.total_paid,'0');
      assert.throws(()=>transition(plan,x.state,x.count,{...s,ordinal:x.count},anchor));
    }
    assert.equal(x.state.approvals,yes); assert.equal(x.state.rejections,no);
    assert.equal(x.at().some(s=>s.role==='reviewer'),false);
  }
});
test('clear claims may precede voting or follow a decision, and a bonus can precede its base',()=>{
  for(const order of [
    ['claim_base:2','reject:0','claim_base:0','reject:1','claim_tranche:2','claim_tranche:0'],
    ['claim_base:0','reject:0','reject:1','claim_tranche:2','claim_base:2','claim_tranche:0'],
    ['reject:0','approve:1','claim_base:2','reject:2','claim_tranche:0','claim_tranche:2','claim_base:0'],
    ['reject:0','reject:1','claim_tranche:2','claim_tranche:0','claim_base:0','claim_base:2'],
    ['approve:0','approve:1','claim_tranche:1','claim_base:2','claim_base:0']]) {
    const x=funded();
    for (const key of order) {
      const stage=x.take(key);
      assert.ok(!x.keys().includes(key));
      if(key.startsWith('claim_')){
        assert.equal(stage.actor,policy.reviewers[0]);
        assert.equal(stage.destination,policy.recipients[stage.index]);
        assert.equal(stage.authorization,'none');
        assert.deepEqual(stage.argumentList,[{type:'u32',value:stage.index}]);
      }
      const a=accounting({policy,state:x.state,bonuses:plan.bonusStroops,pool:plan.poolStroops,ledger:anchor});
      assert.equal(a.paid+a.remaining+a.refunded,9000000n);
    }
    assert.equal(x.state.total_paid,'9000000');
    assert.deepEqual(x.keys(policy.claim_end),[]);
    const close=x.take('close:-',policy.claim_end+1);
    assert.equal(close.destination,null);assert.equal(close.amountStroops,'0');
    assert.equal(x.state.closed,true);
    assert.deepEqual(x.keys(policy.claim_end+1),[]);
  }
});
test('cutoff boundaries preserve the tie and unpaid clears, then close expires only an unresolved held award',()=>{
  const d=policy.decision_end,c=policy.claim_end;
  const z=exercise();
  assert.deepEqual(z.keys(d),[]);
  z.take('deploy:-',d-1);
  assert.deepEqual(z.keys(d+1),[]);
  z.take('fund:-',d);
  z.take('approve:0',d);z.take('reject:1',d);
  assert.ok(z.keys(d).includes('reject:2'));
  assert.deepEqual(z.keys(d+1),['claim_base:0','claim_base:2']);
  assert.deepEqual(z.keys(c),['claim_base:0','claim_base:2']);
  assert.deepEqual(z.keys(c+1),['close:-']);
  for(const [actions,amount] of [[[],'9000000'],[['claim_base:2'],'7000000'],
    [['claim_base:0'],'5000000'],[['claim_base:2','claim_base:0'],'3000000']]){
    const x=funded();
    x.take('reject:0'); x.take('approve:1');
    for(const key of actions)x.take(key,c);
    const s=x.take('close:-',c+1);
    assert.equal(s.amountStroops,amount);
    assert.equal(s.destination,policy.sponsor);assert.equal(s.actor,policy.reviewers[0]);
    assert.equal(x.state.tranche_expired,true);assert.equal(x.state.decision[0],'Expired');
    assert.equal(x.state.total_refunded,amount);assert.equal(x.state.closed,true);
  }
  const x=funded();
  for(const k of ['reject:0','reject:1','claim_base:0','claim_base:2','claim_tranche:2'])x.take(k);
  assert.equal(x.take('close:-',c+1).amountStroops,'1000000');
  assert.equal(x.state.tranche_expired,false);assert.equal(x.state.decision[0],'Rejected');
});
test('malformed state, unsupported prefixes, invented actors and stale stage terms cannot become actions',()=>{
  const x=funded(),s=x.state;
  const action=x.at().find(a=>a.method==='approve');
  for(const key of ['index','actionKey','role','stage','actor','feePayer','method','amountStroops','asset',
    'authorization','destination','destinationKind','condition','allowed','argumentList','extra']){
    const bad={...action,[key]:key==='index'?-0:'changed'};
    assert.throws(()=>transition(plan,s,x.count,bad,anchor),{code:'INELIGIBLE_ACTION'});
  }
  for (const state of [{...s,decision:'Pending'},{...s,decision:['Pending','Approved']},
    {...s,base_paid:1},{...s,approvals:4},{...s,approvals:1,rejections:1},
    {...s,total_refunded:'00'},{...s,approvals:-0},{...s,tranche_expired:true},
    {...s,tranche_paid:2},{...s,extra:true}])assert.throws(()=>choices(plan,state,2,anchor));
  assert.throws(()=>choices(plan,{...s,approvals:3,rejections:4,decision:['Approved']},5,anchor));
  assert.throws(()=>choices(plan,{...s,rejections:6,decision:['Rejected']},4,anchor));
  for(const ordinal of [-0,1,3,11,2.1])assert.throws(()=>choices(plan,s,ordinal,anchor));
  for(const ledger of [anchor-1,'1',1.2,0,4294967296,NaN])assert.throws(()=>choices(plan,s,2,ledger));
  assert.throws(()=>choices({...plan},s,2,anchor));
  assert.throws(()=>transition(plan,s,2,action,policy.decision_end+1));
});
test('test adapter consumes actual actors and event order with no pre-deployment principal',()=>{
  const args={policy,planningLedger:anchor,events:[
    {method:'fund',index:null,actor:policy.sponsor,ledger:anchor+1},
    {method:'reject',index:0,actor:policy.reviewers[0],ledger:anchor+2},
    {method:'approve',index:1,actor:policy.reviewers[1],ledger:anchor+3},
    {method:'claim_base',index:0,actor:policy.reviewers[0],ledger:anchor+4},
    {method:'close',index:null,actor:policy.reviewers[0],ledger:policy.claim_end+1}
  ]};
  const output=replay(args);
  assert.deepEqual(output.map(s=>s.remaining),['9000000','9000000','9000000','5000000','0']);
  assert.equal(output[4].decision,'Expired');assert.equal(output[4].total_refunded,'5000000');
  assert.throws(()=>replay({...args,events:[...args.events.slice(0,3),{...args.events[3],actor:policy.recipients[0]}]}));
  assert.throws(()=>replay({...args,events:[...args.events.slice(0,3),{...args.events[3],ledger:anchor+1}]}));
});
