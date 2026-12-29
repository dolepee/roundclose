'use strict';

// Synthetic receipt and account data, synthetic headers and time. Only the
// code bytes and native asset metadata come from the retained public archive.
const test = require('node:test');
const a = require('node:assert/strict');
const {xdr:X,Address,Networks,scValToNative:to} = require('@stellar/stellar-sdk');
const {fixture,scenario} = require('./independent-receipts-fixture.cjs');
const {sessionAt,observationInput,wireInput} = require('./independent-observe-fixture.cjs');
const {choices} = require('../app/round-independent.cjs');
const observe = require('../app/round-observe.cjs');
const match = require('../app/round-match.cjs');
const tx = require('../app/round-tx.cjs');
const {createStatements} = require('../app/round-statement.cjs');
const {keys} = require('../app/public-native-round-readonly.cjs');
const {verifyReport} = require('../app/operator-state-reconciliation.cjs');
const {viewFromReport} = require('../app/operator-state-change.cjs');
const F = Object.freeze, J = JSON.stringify, B = x=>x.toXDR('base64');
const MAX = (1n<<63n)-1n, branch = scenario(), f = branch('YNN'), k = keys(f.round);
const p = f.plan.policy, [A,Bv,C] = p.reviewers;
const field = (v,name) => v.map.find(e=>to(e.key)===name);
function batch(input,change) {
  const doc = JSON.parse(input.batchRaw);
  change(doc.result.entries);
  return {...input,batchRaw:J(doc)};
}
function edit(input,key,mutate) {
  return batch(input,entries=>{
    const row = entries.find(x=>x.key===key);
    const d = X.LedgerEntryData.fromXDR(row.xdr,'base64');
    mutate(d,row);
    row.xdr = B(d);
  });
}
function account(input,id,fields) {
  const key = B(X.LedgerKey.account(new X.LedgerKeyAccount({accountId:new Address(id).toScAddress().accountId})));
  return edit(input,key,v=>Object.assign(v.account,fields));
}
function state(input,change) {
  return edit(input,k.round,d=>change(d.contractData.val.instance.storage[3].val));
}
function join(input) {
  const o = observe.inspect(input);
  return match.compare(input.session,o,input.nowMs,observe.isObservation);
}
function remember(desk,s,o,input) {
  const {checkpointRaw,horizonRaw} = input;
  desk.remember(s,o,JSON.parse(input.batchRaw).result,{checkpointRaw,horizonRaw});
}

test('every unselected state through split approval, split rejection, timeout and partial close reconciles', () => {
  for (const [votes,options,result,refund] of [
    ['YNN',{},'Rejected','0'],['YNY',{},'Approved','0'],['YN',{},'Expired','3000000'],
    ['NY',{skipBase0:true},'Expired','7000000'],['YNN',{skipBonus0:true},'Rejected','1000000'],
    ['NYY',{order:['base0','A','B','C','held','base2']},'Approved','0'],
    ['NYN',{order:['A','B','base0','C','bonus2','base2','bonus0']},'Rejected','0']
  ]) {
    const data = branch(votes,options), total = data.rawReceipts.length;
    for (let n=0;n<=total;n++) {
      const s = sessionAt(data,n), input = observationInput(s), o = join(input);
      a.equal(s.selection,null);
      a.equal(observe.keys(input).length,12);
      a.equal(JSON.parse(input.batchRaw).result.entries.length,Math.min(10+n,12));
      a.equal(o.historySha256,s.historySha256);
      a.equal(o.roundIdentitySha256,s.roundIdentitySha256);
      a.equal(o.completed,n);
      for (const key of ['receiptProvenanceVerified','ledgerEntryInclusionProven','ownershipVerified',
        'independentOperatorsVerified','currentAuthority','paymentAuthority','maySign','maySend']) a.equal(o[key],false);
      const desk = createStatements();
      remember(desk,s,o,input);
      if (!n) {
        a.equal(o.state,null);
        a.throws(()=>desk.exportData(s,o),/STATE_REQUIRED/);
        continue;
      }
      a.deepEqual(o.state,s.proof.state);
      a.equal(o.instanceHash,s.proof.instanceHash);
      a.equal(o.instanceModifiedLedger,s.proof.stages.at(-1).ledger);
      a.equal(o.balanceModifiedLedger,s.proof.balanceModifiedLedger);
      a.equal(o.remainingStroops,s.proof.remainingStroops);
      a.equal(o.nativeBalanceStroops,n===1?null:o.remainingStroops);
      const exported = desk.exportData(F({...s}),o);
      a.deepEqual(Object.keys(exported),['report']);
      a.throws(()=>desk.receipts(s),/USE_V3_HANDOFF/);
      const q = JSON.parse(exported.report);
      verifyReport(q,viewFromReport(q));
      a.deepEqual(q.state,o.state);
      a.equal(q.receiptProvenanceVerified,false);
      a.equal(q.totals.remainingCommittedStroops,o.remainingStroops);
      if (n===total) {
        a.deepEqual([o.state.decision[0],o.state.closed,o.state.tranche_expired,o.remainingStroops,
          o.state.total_refunded],[result,true,result==='Expired','0',refund]);
        a.deepEqual(choices(s.plan,o.state,n,o.ledger),[]);
        a.equal(o.balanceModifiedLedger===o.instanceModifiedLedger,refund!=='0');
      } else a.throws(()=>match.available(s,o),/ACTION_REQUIRED/);
    }
  }
});

test('an opposing vote and both clear transfers leave C available with both ballots before cutoff', () => {
  const s = sessionAt(f,6), input = observationInput(s), o = join(input);
  a.deepEqual([o.state.approvals,o.state.rejections,o.state.decision,o.state.base_paid,o.state.tranche_paid,
    o.state.total_paid,o.state.total_refunded,o.remainingStroops],[1,2,['Pending'],5,0,'6000000','0','3000000']);
  const options = choices(s.plan,o.state,6,o.ledger);
  a.deepEqual(options.map(t=>t.actionKey),['approve:2','reject:2']);
  for (const selection of options) a.equal(match.available(F({...s,selection}),o).id,C);
  const expiredChoice = F({...s,selection:options[0]});
  const late = join(observationInput(expiredChoice,p.decision_end+1));
  a.deepEqual(late.state.decision,['Pending']);
  a.throws(()=>match.available(expiredChoice,late),/INELIGIBLE_ACTION/);
  a.deepEqual(choices(s.plan,late.state,6,p.claim_end),[]);
  a.equal(choices(s.plan,late.state,6,p.claim_end+1)[0].actionKey,'close:-');
});

test('observations require matching verified prefix, actual instance and preceding balance writes', () => {
  const split = sessionAt(f,6), input = observationInput(split), current = join(input);
  const old = sessionAt(f,5), other = sessionAt(branch('NYY'),6);
  for (const s of [old,other]) {
    a.throws(()=>match.compare(s,current,input.nowMs,observe.isObservation),/OTHER_ROUND/);
    a.throws(()=>observe.inspect({...input,session:s,completed:s.completed}),/INSTANCE_POLICY_OR_STATE/);
  }
  a.throws(()=>observe.keys({...input,session:undefined}));
  a.throws(()=>observe.inspect({...input,completed:7}));
  a.throws(()=>match.compare(split,F({...current}),input.nowMs,()=>true),/OTHER_ROUND/);
  const final = sessionAt(f,10), closed = observationInput(final);
  for (const key of [k.round,k.balance]) {
    a.throws(()=>join(edit(closed,key,(_,row)=>row.lastModifiedLedgerSeq--)),/RECEIPT_WRITES/);
  }
  const afterC = observationInput(sessionAt(f,7));
  a.throws(()=>join(edit(afterC,k.balance,(_,row)=>row.lastModifiedLedgerSeq++)),/RECEIPT_WRITES/);
  a.throws(()=>join(account(afterC,C,{seqNum:100n})),/SEQUENCE_CHANGED/);
  a.throws(()=>join(edit(afterC,k.balance,d=>field(d.contractData.val,'amount').val=
    X.ScVal.scvI128(new X.Int128Parts({hi:0n,lo:3000001n})))),/NATIVE_BALANCE/);
});

test('same money with different votes, roster, bonus, expiry or zero-close state cannot generate a report', () => {
  const s = sessionAt(f,6), input = observationInput(s), o = join(input);
  const wrong = state(input,v=>{
    field(v,'approvals').val=X.ScVal.scvU32(2);
    field(v,'rejections').val=X.ScVal.scvU32(1);
  });
  a.throws(()=>join(wrong),/INSTANCE_POLICY_OR_STATE/);
  a.throws(()=>remember(createStatements(),s,o,wrong),/PROJECTION_MISMATCH/);
  const staleWrite = edit(input,k.balance,(_,row)=>row.lastModifiedLedgerSeq--);
  a.throws(()=>remember(createStatements(),s,o,staleWrite),/PROJECTION_MISMATCH/);
  a.throws(()=>createStatements().receipts({...s,plan:F({...s.plan})}),/REVIEW_REQUIRED/);
  for (const change of [
    storage=>storage[0].val.vec.reverse(),
    storage=>field(storage[1].val,'recipients').val.vec.reverse(),
    storage=>storage[2].val=X.ScVal.scvU64(9000001n),
    storage=>field(storage[3].val,'tranche_paid').val=X.ScVal.scvU32(1)
  ]) a.throws(()=>join(edit(input,k.round,d=>change(d.contractData.val.instance.storage))),/INSTANCE_POLICY_OR_STATE/);
  const expired = branch('YN');
  const close = observationInput(sessionAt(expired,expired.rawReceipts.length));
  a.throws(()=>join(state(close,v=>field(v,'tranche_expired').val=X.ScVal.scvBool(false))),/INSTANCE_POLICY_OR_STATE/);
  const zero = observationInput(sessionAt(f,10));
  a.throws(()=>join(state(zero,v=>field(v,'closed').val=X.ScVal.scvBool(false))),/INSTANCE_POLICY_OR_STATE/);
});

test('all prospective fee payers including C and all recipient capacities are checked before funding', () => {
  const disabled = {thresholds:new X.Thresholds(Buffer.from([0,0,0,0]))};
  for (const n of [0,1]) {
    const input = observationInput(sessionAt(f,n));
    for (const id of [p.sponsor,A,Bv,C]) a.throws(()=>join(account(input,id,disabled)),/ACTOR_THRESHOLD/);
    a.throws(()=>join(account(input,C,{balance:10000000n})),/LOW_BALANCE/);
    a.throws(()=>join(account(input,p.sponsor,{balance:18999999n})),/SPONSOR_PRINCIPAL/);
    for (const [i,id] of p.recipients.entries()) {
      const capacity = [5000000n,3000000n,4000000n][i];
      a.throws(()=>join(account(input,id,{balance:MAX-capacity+1n})),/RECIPIENT_CAPACITY/);
      a.equal(join(account(input,id,{...disabled,balance:MAX-capacity})).accounts[i+1].masterMeetsThreshold,false);
    }
  }
  const deploy = sessionAt(f,0,sessionAt(f,1).proof.history[0]), wire = wireInput(deploy,f.rawReceipts[0]);
  const short = account(observationInput(deploy,wire.ledger),p.sponsor,{balance:19001999n});
  a.throws(()=>tx.assemble({...wire,observation:join(short),nowMs:short.nowMs}),/LOW_BALANCE/);
});

test('after funding, selected fee payer, fixed recipient and actual refund destination must be ready', () => {
  const history = sessionAt(f,10).proof.history;
  const disabled = {thresholds:new X.Thresholds(Buffer.from([1,1,2,2]))};
  const c = sessionAt(f,6,history[6]), choice = observationInput(c);
  a.throws(()=>join(account(choice,C,disabled)),/ACTOR_THRESHOLD/);
  a.equal(join(account(choice,A,disabled)).state.decision[0],'Pending');
  const s = sessionAt(f,4), award = F({...s,selection:history[4]});
  const data = account(observationInput(s),p.recipients[2],{balance:MAX-1999999n});
  a.throws(()=>join({...data,session:award}),/DESTINATION_CAPACITY/);
  a.throws(()=>match.available(award,join(data)),/DESTINATION_CAPACITY/);
  const partial = branch('YNN',{skipBonus0:true}), n = partial.rawReceipts.length-1;
  const close = sessionAt(partial,n,sessionAt(partial,n+1).proof.history[n]);
  const late = observationInput(close,p.claim_end+1);
  a.throws(()=>join(account(late,p.sponsor,{balance:MAX-999999n})),/DESTINATION_CAPACITY/);
  a.equal(match.available(close,join(account(late,p.sponsor,{balance:MAX-1000000n}))).id,A);
});

test('exact header, network, independent lifetimes and freshness limits still protect every action', () => {
  const s = sessionAt(f,4), input = observationInput(s);
  const network = JSON.parse(input.networkRaw);
  network.result.passphrase = Networks.PUBLIC;
  a.throws(()=>join({...input,networkRaw:J(network)}),/TESTNET_PROTOCOL/);
  const other = observationInput(s,1700);
  a.throws(()=>join({...input,horizonRaw:other.horizonRaw}));
  a.throws(()=>join({...input,checkpointRaw:other.checkpointRaw,horizonRaw:other.horizonRaw,nowMs:other.nowMs}),
    /DIFFERENT_LEDGERS/);
  const head = join(input);
  for (const delta of [-2000,35000]) a.equal(join({...input,nowMs:head.closedAtMs+delta}).hash,head.hash);
  for (const delta of [-2001,35001]) a.throws(()=>join({...input,nowMs:head.closedAtMs+delta}),/STALE_OBSERVATION/);
  a.throws(()=>match.compare(s,head,head.closedAtMs+35001,observe.isObservation),/STALE_LEDGER/);
  for (const key of [k.code,k.round]) {
    a.throws(()=>join(edit(input,key,(_,row)=>row.liveUntilLedgerSeq=f.plan.requiredLiveUntil-1)),
      /CODE_AND_INSTANCE_LIFETIME/);
  }
  a.throws(()=>join(batch(input,rows=>rows.pop())),/EXPECTED_ENTRY_COUNT/);
  a.throws(()=>join(edit(input,k.code,v=>v.contractCode.code[0]^=1)),/WASM/);
});

test('same-ledger contradictions and later fee-payer changes invalidate rechecks', () => {
  const s = sessionAt(f,6,sessionAt(f,7).proof.history[6]);
  const x = wireInput(s,f.rawReceipts[6]), q = tx.assemble(x);
  const current = observationInput(s,x.ledger);
  const changed = join(account(current,p.sponsor,{balance:120000000n}));
  a.throws(()=>match.recheck(x.observation,changed,C),/STATE_CHANGED/);
  a.throws(()=>match.checkQuote(s,q,tx.isQuote,changed.checkedAtMs,changed),/QUOTE_SELECTION/);
  const later = observationInput(s,x.ledger+1);
  match.recheck(x.observation,join(later),C);
  const increment = join(account(later,C,{seqNum:105n}));
  a.throws(()=>match.recheck(x.observation,increment,C),/STATE_CHANGED/);
  a.throws(()=>match.checkQuote(s,q,tx.isQuote,increment.checkedAtMs,increment),/SEQUENCE_CHANGED/);
});
