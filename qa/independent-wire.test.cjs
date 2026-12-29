'use strict';

// Expired fictional Testnet-address fixtures only. The SDK verifies synthetic
// transaction bodies and source signatures. No wallet or provider is involved.
const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {xdr:X,scValToNative:to} = require('@stellar/stellar-sdk');
const {fixture,scenario} = require('./independent-receipts-fixture.cjs');
const {sessionAt,wireInput,observationInput} = require('./independent-observe-fixture.cjs');
const {choices} = require('../app/round-independent.cjs');
const {reviewPlan} = require('../app/organizer-round-intake.cjs');
const tx = require('../app/round-tx.cjs');
const observe = require('../app/round-observe.cjs');
const match = require('../app/round-match.cjs');
const F = Object.freeze, J = JSON.stringify, B = v => v.toXDR('base64');
const hash = raw => createHash('sha256').update(raw).digest('hex');
const branch = scenario();
const rejection = branch('YNN'), approval = branch('YNY');
const proof = f => sessionAt(f,f.rawReceipts.length).proof;
function at(f,i) {
  const s = sessionAt(f,i,proof(f).history[i]);
  return wireInput(s,f.rawReceipts[i]);
}
function simulation(x,change) {
  const msg = JSON.parse(x.simulationRaw);
  change(msg.result,msg.result.results[0]);
  return {...x,simulationRaw:J(msg)};
}
function retime(x,ledger) {
  const input = observationInput(x.session,ledger);
  return {...x,ledger,nowMs:input.nowMs,observation:observe.inspect(input)};
}
function matches(q,x) {
  return match.checkQuote(x.session,q,tx.isQuote,x.nowMs,x.observation);
}

test('one funding prefix supports both B outcomes and either decisive C ballot through the exact SDK wire', () => {
  const expected = {YY:[3,0,8],NN:[0,3,9],YNY:[5,2,9],YNN:[1,6,10],NYY:[6,1,9],NYN:[2,5,10]};
  for (const [votes,[yes,no,count]] of Object.entries(expected)) {
    const f = branch(votes), full = proof(f), p = f.plan.policy;
    a.deepEqual(f.rawReceipts.slice(0,2),rejection.rawReceipts.slice(0,2));
    a.equal(tx.deriveRound(f.plan,f.saltHex),f.round);
    a.deepEqual([full.state.approvals,full.state.rejections,full.count],[yes,no,count]);
    for (const [i,step] of full.history.entries()) {
      const s = sessionAt(f,i,step), input = wireInput(s,f.rawReceipts[i]);
      const raw = JSON.parse(f.rawReceipts[i]).result;
      const pre = tx.prepare(input), q = tx.assemble(input);
      a.equal(matches(q,input),q);
      a.equal(tx.checkSigned(q,raw.envelopeXdr),true);
      a.equal(q.txHash,raw.txHash);
      a.equal(q.actionKey,step.actionKey);
      a.equal(q.actionSha256,hash(J(step)));
      a.equal(q.ledgerHash,input.observation.hash);
      a.equal(q.historySha256,s.historySha256);
      a.equal(q.roundIdentitySha256,s.roundIdentitySha256);
      a.equal(q.feeStroops,'2000');
      a.equal(q.feePayer,q.actor);
      a.equal(q.asset,p.asset);
      a.equal(q.amountStroops,step.amountStroops);
      a.equal(q.destination,i === 1 ? f.round : step.destination);
      a.equal(pre.authMode,['deploy','fund','approve','reject'].includes(step.method)?'record':'enforce');
      const env = X.TransactionEnvelope.fromXDR(q.unsignedXdr,'base64').v1;
      const call = env.tx.operations[0].body.invokeHostFunctionOp;
      a.equal(env.signatures.length,0);
      a.equal(hash(env.tx.toXDR()),q.bodySha256);
      if (step.role === 'reviewer') {
        const index = step.index, decided = index === votes.length-1;
        a.equal(q.actor,p.reviewers[index]);
        a.equal(q.method,votes[index] === 'Y'?'approve':'reject');
        a.equal(q.expectedDecision,decided ? full.state.decision[0] : 'Pending');
        a.deepEqual([q.destination,q.transferSource,q.amountStroops],[null,null,'0']);
        a.deepEqual(call.hostFunction.invokeContract.args.map(v=>to(v)),[q.actor]);
        a.deepEqual([call.auth.length,call.auth[0].rootInvocation.subInvocations.length],[1,0]);
      } else if (step.method.startsWith('claim_')) {
        a.deepEqual([q.actor,q.destination,q.transferSource],[p.reviewers[0],p.recipients[q.index],f.round]);
        a.deepEqual(call.hostFunction.invokeContract.args.map(v=>to(v)),[q.index]);
        a.equal(call.auth.length,0);
      } else if (step.method === 'close') {
        a.deepEqual([q.actor,q.index,q.amountStroops,q.destination,q.transferSource],
          [p.reviewers[0],null,'0',null,null]);
        a.equal(env.tx.ext.sorobanData.resources.footprint.readWrite.length,1);
      }
    }
  }
});

test('late close derives each actual unclaimed amount, including a split with no C vote', () => {
  for (const [votes,options,residual] of [
    ['YN',{},'3000000'],['YN',{skipBase0:true},'7000000'],['YNN',{skipBonus0:true},'1000000'],
    ['NY',{skipBase2:true},'5000000'],['',{skipBase0:true,skipBase2:true},'9000000'],
    ['YNN',{alternate:true,skipBase2:true,skipBonus0:true},'3000000']
  ]) {
    const f = fixture(votes,options), i = f.rawReceipts.length-1;
    const input = at(f,i), q = tx.assemble(input);
    a.equal(matches(q,input),q);
    a.equal(q.txHash,JSON.parse(f.rawReceipts[i]).result.txHash);
    a.equal(q.amountStroops,residual);
    a.equal(q.amountStroops,input.observation.remainingStroops);
    a.equal(q.destination,f.plan.policy.sponsor);
    a.equal(q.actor,f.plan.policy.reviewers[0]);
    a.equal(q.transferSource,f.round);
  }
});

test('a different vote, another history with the same wire or a fresh selection invalidates the estimate', () => {
  const x = at(rejection,6), y = at(approval,6);
  const q = tx.assemble(x), other = tx.assemble(y);
  a.equal(x.session.historySha256,y.session.historySha256);
  a.notEqual(q.actionSha256,other.actionSha256);
  a.notEqual(q.txHash,other.txHash);
  a.throws(()=>matches(q,y),/QUOTE_SELECTION/);
  a.throws(()=>tx.assemble({...x,simulationRaw:y.simulationRaw}),/RETURN_VALUE/);
  const reordered = branch('YNN',{order:['A','B','base0','base2','C','bonus0','bonus2']});
  const z = at(reordered,6), reorderedQuote = tx.assemble(z);
  a.equal(q.txHash,reorderedQuote.txHash);
  a.notEqual(q.historySha256,reorderedQuote.historySha256);
  a.throws(()=>matches(q,z),/QUOTE_SELECTION/);
  a.throws(()=>tx.prepare({...x,observation:z.observation}),/OTHER_ROUND/);
  const next = F({...x.session});
  a.equal(tx.isQuote(q,next),false);
  a.throws(()=>matches(q,{...x,session:next}),/QUOTE_SELECTION/);
  const pending = F({selection:x.session.selection,historySha256:q.historySha256,
    actionSha256:q.actionSha256,roundIdentitySha256:q.roundIdentitySha256,txHash:q.txHash,sent:false});
  const held = F({...x.session,pending});
  a.equal(matches(q,{...x,session:held}),q);
  a.throws(()=>tx.prepare({...x,session:held}),/ORIGINAL_ONLY/);
  for (const edit of [{sent:true},{selection:F({...pending.selection})},{txHash:other.txHash},
    {actionSha256:other.actionSha256},{historySha256:z.session.historySha256}]) {
    a.throws(()=>matches(q,{...x,session:F({...held,pending:F({...pending,...edit})})}),/QUOTE_SELECTION/);
  }
});

test('reject missing or altered reviewed choices, foreign proofs, stale files and changed actor sequence', () => {
  const x = at(rejection,6), s = x.session;
  for (const edit of [{actor:s.plan.policy.reviewers[0]},{index:0},{feePayer:s.plan.policy.sponsor},
    {role:'sponsor'},{destination:s.round},{amountStroops:'1'},{method:'approve'},
    {allowed:{after:null,through:2201}},{argumentList:[]},{extra:true}]) {
    a.throws(()=>tx.prepare({...x,session:F({...s,selection:F({...s.selection,...edit})})}),/INELIGIBLE_ACTION/);
  }
  const old = sessionAt(rejection,4);
  const used = choices(old.plan,old.proof.state,4,1700).find(t=>t.actionKey==='claim_base:2');
  a.throws(()=>tx.prepare({...x,session:F({...s,selection:F({...used,ordinal:6})})}),/INELIGIBLE_ACTION/);
  for (const edit of [{selection:null},{proof:F({...s.proof})},{completed:5},{rawReceipts:F(s.rawReceipts.slice(1))},
    {rawReceipts:F(s.rawReceipts.map((r,i)=>i===0?r+' ':r))},{historySha256:old.historySha256},
    {roundIdentitySha256:'0'.repeat(64)},{round:s.plan.policy.asset}]) {
    a.throws(()=>tx.prepare({...x,session:F({...s,...edit})}));
  }
  for (const edit of [{session:null},{ordinal:5},{ordinal:'6'},{saltHex:'8'.repeat(64)},
    {observation:undefined},{observation:F({...x.observation})},{sequence:'99999'},{ledger:x.ledger+1},
    {nowMs:x.observation.closedAtMs+35001},{plan:F({...x.plan})}]) {
    a.throws(()=>tx.prepare({...x,...edit}));
  }
});

test('a valid fixed-order review cannot be substituted into an independent session', () => {
  const x = at(rejection,0), legacy = reviewPlan({...rejection.inputs,path:'reject-all'});
  a.equal(tx.deriveRound(legacy,x.saltHex),x.session.round);
  a.equal(legacy.policyDigest,x.plan.policyDigest);
  a.throws(()=>tx.prepare({...x,plan:legacy}),/REVIEW_REQUIRED/);
  a.throws(()=>tx.prepare({...x,session:undefined,plan:legacy}),/REVIEW_REQUIRED/);
  a.throws(()=>observe.keys({...observationInput(x.session),plan:legacy}),/OTHER_ROUND/);
});

test('strict cutoff, one-use approval windows and more than 36 ledgers and 180 seconds remain required', () => {
  for (const i of [0,1,2,3,4,6,7]) {
    const x = at(rejection,i);
    const stop = x.session.selection.allowed.through;
    // Constructor eligibility ends one ledger before voting. Its transaction
    // upper bound is exclusive, while review applies to the last eligible ledger.
    a.equal(tx.prepare(retime(x,stop-37)).maxLedger,stop+(i===0?1:0));
    a.throws(()=>tx.prepare(retime(x,stop-36)));
    a.throws(()=>tx.prepare(retime(x,stop+1)));
  }
  const close = at(rejection,9), end = close.plan.claimThrough;
  a.throws(()=>tx.prepare(retime(close,end)));
  a.equal(tx.prepare(retime(close,end+1)).method,'close');
  const x = at(rejection,6), q = tx.assemble(x);
  // A reviewed estimate can outlive its first snapshot. It still needs a
  // separately reconciled, fresh read before any wallet or dispatch gesture.
  a.equal(matches(q,{...x,nowMs:q.expiresAtMs-180001}),q);
  a.throws(()=>match.compare(x.session,x.observation,q.expiresAtMs-180001,observe.isObservation),/STALE_LEDGER/);
  a.throws(()=>matches(q,{...x,nowMs:q.expiresAtMs-180000}),/QUOTE_EXPIRED/);
  a.throws(()=>matches(q,retime(x,q.maxLedger-36)),/QUOTE_EXPIRED/);
  a.equal(matches(q,retime(x,q.maxLedger-37)),q);
});

test('amount, method, authorization tree, footprint, return type, fee and signature all bind to one call', () => {
  const x = at(rejection,6), q = tx.assemble(x), raw = JSON.parse(rejection.rawReceipts[6]).result;
  const pending = B(X.ScVal.scvVec([X.ScVal.scvSymbol('Pending')]));
  for (const bad of [pending,B(X.ScVal.scvU64(0n))]) {
    a.throws(()=>tx.assemble(simulation(x,(_,row)=>row.xdr=bad)),/RETURN_VALUE/);
  }
  const b = at(rejection,3);
  a.throws(()=>tx.assemble(simulation(b,(_,row)=>row.xdr=B(X.ScVal.scvVec([X.ScVal.scvSymbol('Rejected')])))),
    /RETURN_VALUE/);
  for (const auth of [[],JSON.parse(b.simulationRaw).result.results[0].auth]) {
    a.throws(()=>tx.assemble(simulation(x,(_,row)=>row.auth=auth)),/AUTHORIZATION/);
  }
  a.throws(()=>tx.assemble(simulation(x,r=>r.transactionData=JSON.parse(at(rejection,4).simulationRaw).result.transactionData)),
    /FOOTPRINT/);
  a.throws(()=>tx.assemble({...x,feeCapStroops:'1999'}),/FEE_CAP/);
  a.throws(()=>tx.assemble({...x,feeCapStroops:'1000001'}),/CREATION_REVIEW/);
  a.throws(()=>tx.assemble(simulation(x,r=>r.latestLedger++)),/SIMULATION/);
  const changed = X.TransactionEnvelope.fromXDR(raw.envelopeXdr,'base64');
  changed.v1.signatures = X.TransactionEnvelope.fromXDR(JSON.parse(rejection.rawReceipts[3]).result.envelopeXdr,'base64').v1.signatures;
  a.throws(()=>tx.checkSigned(q,B(changed)),/SIGNATURE/);
  a.throws(()=>tx.checkSigned(q,JSON.parse(approval.rawReceipts[6]).result.envelopeXdr),/SIGNED_BODY/);
  a.throws(()=>tx.checkSigned(F({...q}),raw.envelopeXdr),/ORIGINAL_QUOTE/);
});
