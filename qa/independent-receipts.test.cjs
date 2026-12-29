'use strict';

// All success and refusal cases in this file use ephemeral, expired SDK
// fixtures. There is no real transaction, account, ledger read or wallet.
const test = require('node:test');
const a = require('node:assert/strict');
const {Address,hash,scValToNative:to,xdr:X} = require('@stellar/stellar-sdk');
const {fixture,scenario} = require('./independent-receipts-fixture.cjs');
const {inputsFor} = require('./independent-adapter.cjs');
const {reviewIndependent,roundIdentitySha256,historySha256,initialState,choices,transition} =
  require('../app/round-independent.cjs');
const {verifyReceiptPrefix,isIndependentProof} = require('../app/organizer-round-receipts.cjs');
const {reviewPlan} = require('../app/organizer-round-intake.cjs');
const S=X.ScVal, B=v=>v.toXDR('base64'), decode=(T,s)=>T.fromXDR(s,'base64');
const branch=scenario(), rejected=branch('YNN'), approved=branch('YNY');
const partial=branch('YNN',{skipBonus0:true}), timeout=branch('YN');
const signerOf=(x,i)=>decode(X.TransactionEnvelope,JSON.parse(x.rawReceipts[i]).result.envelopeXdr).v1.tx;
const replay=({plan,round,rawReceipts},n=rawReceipts.length)=>
  verifyReceiptPrefix({plan,round,rawReceipts:rawReceipts.slice(0,n)});
const fail=(x,reason)=>a.throws(()=>replay(x),reason?new RegExp('\\('+reason+'\\)'):/Receipt review stopped/);
function edited(x,i,fn) {
  const rawReceipts=x.rawReceipts.slice(0,i+1);
  const msg=JSON.parse(rawReceipts[i]);
  fn(msg.result,msg);
  rawReceipts[i]=JSON.stringify(msg);
  return {...x,rawReceipts};
}
function metadata(x,i,change,commit=false) {
  return edited(x,i,q=>{
    const decoded=decode(X.TransactionMeta,q.resultMetaXdr),meta=decoded.v4;
    const op=meta.operations[0];
    change(op,meta);
    if(commit) {
      const result=decode(X.TransactionResult,q.resultXdr);
      const preimage=new X.InvokeHostFunctionSuccessPreImage({events:op.events,returnValue:meta.sorobanMeta.returnValue});
      result.result.results[0].tr.invokeHostFunctionResult=X.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXDR()));
      q.resultXdr=B(result);
    }
    q.resultMetaXdr=B(decoded);
  });
}
function stateOf(op,key,prior=false) {
  const instance=prior?op.changes[0].state:op.changes[1].updated;
  return instance.data.contractData.val.instance.storage[3].val.map.find(row=>to(row.key)===key);
}

test('v3 SDK replays all six outcomes from byte-identical funding, including both possible C decisions',()=>{
  const hashes=new Set();
  for(const [votes,yes,no,count] of [['YY',3,0,8],['NN',0,3,9],['YNY',5,2,9],['YNN',1,6,10],['NYY',6,1,9],['NYN',2,5,10]]){
    const x=branch(votes),p=replay(x);
    a.deepEqual(x.rawReceipts.slice(0,2),rejected.rawReceipts.slice(0,2));
    a.equal(p.count,count);
    a.equal(p.state.approvals,yes);a.equal(p.state.rejections,no);
    a.equal(p.state.base_paid,5);
    a.equal(p.state.tranche_paid,votes.endsWith('Y')?2:5);
    a.deepEqual(p.state.decision,[votes.endsWith('Y')?'Approved':'Rejected']);
    a.equal(p.state.closed,true);a.equal(p.state.tranche_expired,false);
    a.equal(p.state.total_paid,'9000000');a.equal(p.state.total_refunded,'0');
    a.equal(p.remainingStroops,'0');a.equal(p.totalFeeStroops,String(count*1000));
    a.equal(p.stages.at(-1).amountStroops,'0');a.equal(p.stages.at(-1).destination,null);
    a.equal(p.stages.at(-1).source,x.plan.policy.reviewers[0]);
    a.deepEqual(p.stages.filter(s=>s.method==='approve'||s.method==='reject').map(s=>
      [s.source,s.amountStroops,s.destination]),x.plan.policy.reviewers.slice(0,votes.length).map(addr=>[addr,'0',null]));
    p.stages.filter(s=>s.method.startsWith('claim_')).forEach(s=>{
      a.equal(s.destination,x.plan.policy.recipients[s.index]);
      a.equal(s.source,x.plan.policy.reviewers[0]);
    });
    hashes.add(p.historySha256);
  }
  a.equal(hashes.size,6);
  a.deepEqual(approved.rawReceipts.slice(0,6),rejected.rawReceipts.slice(0,6));
  a.equal(replay(approved,6).historySha256,replay(rejected,6).historySha256);
  a.notEqual(replay(approved,7).historySha256,replay(rejected,7).historySha256);
});
test('each confirmed prefix reproduces the post-state, independent write ledgers and exact original action',()=>{
  for(const x of [approved,rejected,partial,timeout]){
    const {plan,round,saltHex}=x;
    let state=initialState(),balanceModifiedLedger=null;
    let last=historySha256(plan,round);
    for(let i=0;i<x.rawReceipts.length;i++){
      const p=replay(x,i+1),s=p.history[i],r=p.stages[i],tx=signerOf(x,i);
      a.equal(isIndependentProof(p),true);
      a.equal(isIndependentProof(Object.freeze({...p})),false);
      a.equal(p.schema,'roundclose/organizer-receipt-prefix/v3');
      a.equal(p.roundIdentitySha256,roundIdentitySha256(plan,saltHex,round));
      a.notEqual(p.historySha256,last);
      a.equal(p.historySha256,historySha256(plan,round,p));
      last=p.historySha256;
      a.ok(Object.isFrozen(p)&&Object.isFrozen(p.stages)&&Object.isFrozen(s)&&Object.isFrozen(p.state));
      a.equal(s.actionKey,r.actionKey);
      a.deepEqual(s,choices(plan,state,i,r.ledger).find(c=>c.actionKey===s.actionKey));
      state=transition(plan,state,i,s,r.ledger);
      a.deepEqual(p.state,state);
      const remaining=state.funded?9000000n-BigInt(state.total_paid)-BigInt(state.total_refunded):0n;
      a.equal(p.remainingStroops,String(remaining));
      if(r.amountStroops!=='0')balanceModifiedLedger=r.ledger;
      a.equal(p.balanceModifiedLedger,balanceModifiedLedger);
      a.equal(r.balanceModifiedLedger,balanceModifiedLedger);
      a.equal(r.instanceHash,p.instanceHash);
      a.match(r.receiptSha256,/^[0-9a-f]{64}$/);
      a.equal(r.sequence,String(tx.seqNum));a.equal(r.feeBidStroops,String(tx.fee));
      a.equal(r.maxLedger,tx.cond.v2.ledgerBounds.maxLedger);
      a.equal(r.minLedger,tx.cond.v2.ledgerBounds.minLedger);
      a.equal(r.expiresAtMs,Number(tx.cond.v2.timeBounds.maxTime)*1000);
      a.doesNotMatch(JSON.stringify(p),/envelopeXdr|resultMetaXdr|rawReceipts|signatureHint/);
      for(const key of ['receiptProvenanceVerified','ledgerEntryInclusionProven','ownershipVerified','liveStateVerified',
        'currentEligibilityVerified','currentAuthority','ACTUAL_ENABLED','transportEnabled','mayPrepare','mayQuote',
        'paymentAuthority','mayAdvance','maySign','maySend','mayFund','mayDeploy','maySimulate'])a.equal(p[key],false);
    }
  }
});
test('different valid roster, an early clear, delayed clear, bonus before base and held before clears all replay',()=>{
  const alternate=fixture('YNN',{alternate:true,order:['base2','A','B','C','bonus0','base0','bonus2']});
  const alt=replay(alternate);
  a.notEqual(alt.round,replay(rejected).round);
  a.deepEqual(alt.stages.filter(s=>s.method.startsWith('claim_')).map(s=>s.amountStroops),
    ['2000000','1000000','2000000','1000000']);
  a.equal(alt.state.total_paid,'6000000');
  for(const [votes,order] of [
    ['YNN',['A','base0','B','base2','C','bonus2','bonus0']],
    ['YNY',['A','B','C','held','base0','base2']],
    ['NYN',['A','B','base0','base2','C','bonus2','bonus0']],
    ['NYN',['A','B','C','bonus2','bonus0','base0','base2']]]){
    const p=replay(branch(votes,{order}));
    a.equal(p.state.total_paid,'9000000');
    a.equal(p.state.total_refunded,'0');
  }
});
test('late close reconciles a tie, no votes, each residual and a missing bonus to the fixed sponsor only',()=>{
  for(const [x,refund,expired] of [[timeout,'3000000',true],[branch('YN',{skipBase0:true}),'7000000',true],
    [branch('NY',{skipBase2:true}),'5000000',true],[branch('',{order:[]}),'9000000',true],
    [branch('YNY',{order:['A','B','C','base0','base2']}),'3000000',false],
    [partial,'1000000',false],[branch('YNN',{order:['A','B','C','bonus0','base0','base2']}),'2000000',false]]){
    const p=replay(x),last=p.stages.at(-1),prior=replay(x,p.count-1);
    a.equal(last.amountStroops,refund);a.equal(last.destination,x.plan.policy.sponsor);
    a.equal(last.source,x.plan.policy.reviewers[0]);a.equal(p.balanceModifiedLedger,last.ledger);
    a.equal(p.state.total_refunded,refund);a.equal(prior.remainingStroops,refund);
    a.equal(p.state.tranche_expired,expired);a.equal(p.state.decision[0]==='Expired',expired);
    a.equal(p.state.total_paid,prior.state.total_paid);a.equal(p.remainingStroops,'0');
    a.equal(BigInt(p.state.total_paid)+BigInt(p.state.total_refunded),9000000n);
  }
});
test('identity and ordered history survive label or RPC bookkeeping changes without reusing another plan',()=>{
  const x=rejected;
  const original=replay(x),p=x.plan;
  const plan=reviewIndependent(inputsFor(p.policy,p.planningLedger,'Redacted'));
  const rawReceipts=x.rawReceipts.map(raw=>{
    const msg=JSON.parse(raw);msg.id+=100;msg.result.latestLedger+=1;
    return JSON.stringify(msg,null,2);
  });
  const y=replay({...x,plan,rawReceipts});
  a.equal(original.roundIdentitySha256,y.roundIdentitySha256);
  a.equal(original.historySha256,y.historySha256);
  a.notEqual(original.stages[0].rawSha256,y.stages[0].rawSha256);
  fail({...x,plan:{...x.plan}},'PLAN_BINDING');
  fail({...x,round:fixture('YY').round});
  fail({...x,plan:reviewPlan({...x.inputs,path:'reject-all'})},'PREFIX_LENGTH');
  fail({...x,plan:reviewIndependent(inputsFor({...p.policy,recipient_cap:'5000001'},p.planningLedger))},'IMMUTABLE_POLICY');
  a.throws(()=>historySha256(p,fixture().round,original));
  // Replayed unsigned metadata cannot grant a command, even if its JSON is copied.
  a.equal(isIndependentProof(JSON.parse(JSON.stringify(original))),false);
});
test('receipt selector rejects unknown calls, a hidden vote, repeated actions and a missing intermediate receipt',()=>{
  const x=rejected;
  for(const rawReceipts of [[],[...x.rawReceipts,x.rawReceipts[9]],x.rawReceipts.filter((_,i)=>i!==4),
    [x.rawReceipts[0],x.rawReceipts[2]],
    [...x.rawReceipts.slice(0,4),x.rawReceipts[2]],
    [...x.rawReceipts.slice(0,5),x.rawReceipts[4]],
    [...x.rawReceipts.slice(0,7),approved.rawReceipts[7]],
    [...partial.rawReceipts,x.rawReceipts.at(-1)]])fail({...x,rawReceipts});
  for(const order of [['B','A','C'],['A','A'],['A','base0','base0'],['A','B','held'],['A','B','bonus0']]){
    fail(branch('YNN',{order}));
  }
});
test('SDK decoder refuses changed network, payer, policy, code, salt, authorization, fee, vote and destination',()=>{
  const faults={salt:'ROUND_ID',wasm:'DEPLOYMENT',policy:'IMMUTABLE_POLICY','fund-auth':'FUND_TRANSFER',
    'vote-method':'VOTE_OUTCOME','vote-arg':'VOTE_ARGUMENT','vote-auth':'SOURCE_AUTH','claim-auth':'PERMISSIONLESS_CALL',
    'claim-index':'INELIGIBLE_ACTION','zero-footprint':'FOOTPRINT',network:'TESTNET_SIGNATURE',signer:'TESTNET_SIGNATURE',
    sequence:'DUPLICATE_OR_SEQUENCE',fee:'REVIEW_FEE','vote-transfer':'RETURN_AND_EVENTS',source:'SOURCE_OPERATION',
    destination:'FOOTPRINT',return:'VOTE_OUTCOME'};
  for(const [fault,code] of Object.entries(faults))fail(branch('YNN',{fault}),code);
  fail(edited(rejected,6,q=>q.txHash='00'.repeat(32)),'TESTNET_SIGNATURE');
  fail(edited(rejected,6,q=>q.envelopeXdr+='\n'),'NONCANONICAL_XDR');
  fail(edited(rejected,8,q=>q.status='FAILED'),'SUCCESS_BOUNDS');
  fail(edited(rejected,9,q=>q.feeBump=true),'SUCCESS_BOUNDS');
  fail(edited(rejected,6,q=>q.returnValue=B(S.scvU64(2n))),'RETURN_PROJECTION');
});
test('same-ledger application order is strict and each receipt binds ledger, close time and signed bounds',()=>{
  const x=branch('YNN',{ledgers:[1300,1400,1500,1500,1700,1800,1900,2000,2100,3220]});
  a.equal(replay(x).state.closed,true);
  fail(edited(x,3,q=>q.applicationOrder=3),'CHRONOLOGY');
  fail(edited(x,3,q=>q.createdAt=q.latestLedgerCloseTime=String(Number(q.createdAt)+1)),'CHRONOLOGY');
  fail(edited(x,5,q=>q.oldestLedger=q.ledger=q.latestLedger=1600),'CHRONOLOGY');
  fail(edited(x,6,q=>q.oldestLedger=q.ledger=q.latestLedger=2201),'INELIGIBLE_ACTION');
  fail(edited(x,8,q=>q.oldestLedger=q.ledger=q.latestLedger=3201),'INELIGIBLE_ACTION');
  fail(edited(x,9,q=>q.oldestLedger=q.ledger=q.latestLedger=3200),'INELIGIBLE_ACTION');
  fail(edited(x,6,q=>q.oldestLedger=q.ledger=q.latestLedger=2010),'SIGNED_WINDOW');
  fail(edited(x,8,q=>q.oldestLedger=q.ledger=q.latestLedger=2101),'SOURCE_ENTRY');
});
test('local quote clock may lead the ledger within the freshness bound, never beyond it',()=>{
  const p=replay(branch('YNN',{fault:'clock-ahead'}));
  a.equal(p.stages[6].expiresAtMs-Date.parse(p.stages[6].closedAtUtc),635000);
  fail(branch('YNN',{fault:'excess-time'}),'REVIEW_WINDOW');
  fail(branch('YNN',{fault:'oversize-bounds'}),'REVIEW_WINDOW');
  fail(edited(rejected,6,q=>q.createdAt=q.latestLedgerCloseTime=String(Number(q.createdAt)+550)),'SIGNED_WINDOW');
});
test('recomputed result commitments cannot hide a vote payment, altered outcome, transfer or zero-close amount',()=>{
  const transfer=decode(X.TransactionMeta,JSON.parse(rejected.rawReceipts[4]).result.resultMetaXdr).v4.operations[0].events[0];
  for (const i of [2,3,6,9])fail(metadata(rejected,i,op=>op.events.push(transfer),true),'RETURN_AND_EVENTS');
  for(const x of [approved,rejected]){
    fail(metadata(x,6,(_,meta)=>meta.sorobanMeta.returnValue=S.scvVec([S.scvSymbol('Pending')]),true),'VOTE_OUTCOME');
    fail(metadata(x,6,(_,meta)=>meta.sorobanMeta.returnValue=S.scvU64(0n),true),'VOTE_OUTCOME');
  }
  fail(metadata(rejected,9,(_,meta)=>meta.sorobanMeta.returnValue=S.scvU64(1n),true),'ZERO_CLOSE_RETURN');
  for(const [x,i] of [[approved,7],[rejected,7],[rejected,8],[partial,8],[timeout,6]]) {
    fail(metadata(x,i,op=>op.events[0].body.v0.topics[2]=new Address(x.plan.policy.reviewers[2]).toScVal(),true),
      'NATIVE_TRANSFER');
    fail(metadata(x,i,op=>op.events[0].body.v0.data.i128.lo++,true),'NATIVE_TRANSFER');
  }
});
test('each split mask, decision, expiry, fee, source sequence, state write and last money write must agree',()=>{
  for(const [x,i,key,value] of [
    [rejected,2,'approvals',S.scvU32(2)],[rejected,3,'rejections',S.scvU32(3)],
    [rejected,4,'base_paid',S.scvU32(1)],[approved,6,'approvals',S.scvU32(3)],
    [approved,6,'decision',S.scvVec([S.scvSymbol('Pending')])],[rejected,6,'rejections',S.scvU32(3)],
    [approved,7,'tranche_paid',S.scvU32(4)],[rejected,8,'total_paid',S.scvU64(8000000n)],
    [partial,8,'total_refunded',S.scvU64(0n)],[timeout,6,'tranche_expired',S.scvBool(false)],
    [rejected,9,'closed',S.scvBool(false)]])fail(metadata(x,i,op=>stateOf(op,key).val=value),'STAGE_STATE');
  fail(metadata(rejected,6,op=>stateOf(op,'total_paid',true).val=S.scvU64(0n)),'INSTANCE_CHAIN');
  fail(metadata(rejected,6,(_,meta)=>meta.txChangesBefore[1].updated.data.account.seqNum++),'SOURCE_SEQUENCE');
  fail(metadata(rejected,6,(_,meta)=>meta.events[0].event.body.v0.data.i128.lo++),'FEE_CHARGED');
  fail(metadata(rejected,7,op=>op.changes[2].state.lastModifiedLedgerSeq--),'BALANCE_CHAIN');
  fail(metadata(rejected,7,op=>op.changes[3].updated.data.contractData.val.map[0].val.i128.lo++),'TRANSFER_BALANCES');
  fail(metadata(rejected,8,op=>op.changes[5].updated.data.account.balance++),'TRANSFER_BALANCES');
});
