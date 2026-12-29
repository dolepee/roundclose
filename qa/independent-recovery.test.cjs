'use strict';

// Only expired synthetic data. The one dispatch counter increments after a
// durable marker, with no network call, wallet, retry or real account.
const test = require('node:test');
const a = require('node:assert/strict');
const {Address,xdr:X} = require('@stellar/stellar-sdk');
const {scenario} = require('./independent-receipts-fixture.cjs');
const {observationInput} = require('./independent-observe-fixture.cjs');
const {J,digest,refuses,memory,book,alter,supplied,observe,reconcile,ready,next} =
  require('./independent-handoff-fixture.cjs');
const {LOCAL} = require('../app/round-independent-files.cjs');
const {choices} = require('../app/round-independent.cjs');
const {inspect} = require('../app/round-observe.cjs');
const {checkQuote} = require('../app/round-match.cjs');
const {isQuote} = require('../app/round-tx.cjs');

const branch = scenario(), reject = branch('YNN'), approve = branch('YNY'), key = LOCAL+'/'+reject.round;
function planned(i = 6,f = reject) {
  const store = memory(), r = book(store), s = ready(r,f,i);
  return {store,r,s,...next(r,s,f)};
}
function changedSequence(s,at,actor) {
  const input = observationInput(s,at), batch = JSON.parse(input.batchRaw);
  let changed = false;
  for (const row of batch.result.entries) {
    const data = X.LedgerEntryData.fromXDR(row.xdr,'base64');
    if (data.type !== 'account' ||
      Address.fromScAddress(X.ScAddress.scAddressTypeAccount(data.account.accountId)).toString() !== actor) continue;
    data.account.seqNum++;
    row.xdr = data.toXDR('base64');changed = true;
  }
  a.equal(changed,true);
  return inspect({...input,batchRaw:J(batch)});
}

test('superseding an unsent ballot invalidates its previous review, including an identical reselection or leave',()=>{
  const {store,r,s,selected,q,w,original} = planned();
  const all = choices(s.plan,s.proof.state,s.completed,w.ledger);
  a.equal(all.length,2);a.equal(selected.selection.method,'reject');
  const yes = r.select(selected,all[0],w.ledger);
  refuses(original,'STALE');
  refuses(()=>r.original(yes,q,w.observation,w.nowMs),'QUOTE');
  const again = r.select(yes,all[1],w.ledger);
  refuses(()=>r.original(again,q,w.observation,w.nowMs),'QUOTE');
  const clear = r.select(again,null);
  a.equal(clear.selection,null);
  refuses(()=>r.original(clear,q,w.observation,w.nowMs),'UNRESOLVED');
  refuses(()=>r.original(again,q,w.observation,w.nowMs),'STALE');
  for (const change of [{actor:s.plan.policy.sponsor},{amountStroops:'1'},{index:'2'},
    {destination:s.plan.policy.sponsor},{method:'approve'},{extra:undefined},{[Symbol('extra')]:true}])
    refuses(()=>r.select(clear,{...all[1],...change},w.ledger),'SELECTION');
  const saved = r.load(s.round);
  a.equal(saved.pending,null);a.equal(saved.selection,null);
  a.doesNotMatch(store.map.get(key),/unsignedXdr|signedXdr|Fictional independent|Synthetic |simulationRaw/);
});
test('same ordinal and actor do not admit a different vote, one original is stored before dispatch, lost response stays locked',()=>{
  const {r,store,s,q,w,raw,selected,original} = planned();
  const held = original();
  a.equal(held.pending.actor,s.plan.policy.reviewers[2]);
  a.equal(held.pending.selection,selected.selection);
  a.equal(held.pending.sent,false);a.equal(held.locallyReserved,true);
  a.equal(held.pending.roundIdentitySha256,s.roundIdentitySha256);
  a.equal(held.pending.historySha256,s.historySha256);
  a.equal(r.load(s.round).pending.txHash,q.txHash);
  a.equal(checkQuote(held,q,isQuote,w.nowMs,w.observation),q);
  a.equal(isQuote(q,r.load(s.round)),false);
  const sent = r.markSent(held);
  let attempts = 0;
  function lostResponse() {
    const persisted = book(store).load(s.round);
    a.equal(persisted.pending.sent,true);a.equal(persisted.pending.txHash,q.txHash);
    attempts++;
    throw Error('Synthetic response interrupted');
  }
  a.throws(lostResponse,/interrupted/);
  refuses(()=>r.markSent(held),'STALE');refuses(()=>r.markSent(sent),'UNRESOLVED');
  const again = book(store), loaded = again.load(s.round);
  a.equal(loaded.selection.method,'reject');a.equal(loaded.selection.actor,s.plan.policy.reviewers[2]);
  refuses(()=>again.markSent(loaded),'UNRESOLVED');
  refuses(()=>again.select(loaded,null),'UNRESOLVED');
  refuses(()=>again.expireNeverSent(loaded,null,null),'UNRESOLVED');
  refuses(()=>again.serialize(loaded),'UNRESOLVED');
  refuses(()=>again.reconcile(loaded,w.observation,w.nowMs),'UNRESOLVED');
  refuses(()=>again.save(again.reopen(supplied(approve,7))),'UNRESOLVED');
  refuses(()=>again.save(again.reopen(supplied(reject,7))),'UNRESOLVED');
  refuses(()=>again.append(loaded,approve.rawReceipts[6]),'ORIGINAL');
  for (const status of ['NOT_FOUND','FAILED','UNKNOWN','PENDING']) {
    refuses(()=>again.append(loaded,J({jsonrpc:'2.0',id:1,result:{status}})),'RECEIPT');
    a.equal(again.load(s.round).pending.txHash,q.txHash);
  }
  const done = again.append(loaded,raw);
  a.equal(done.pending,null);a.equal(done.completed,7);
  a.equal(done.proof.stages.at(-1).txHash,q.txHash);
  refuses(()=>again.append(loaded,raw),'STALE');a.equal(attempts,1);
});
test('a saved successful receipt survives a failed state read and reload without opening export or the next signature',()=>{
  for (const i of [0,2,4,6,8,9]) {
    const {store,r,s,raw,w,original} = planned(i);
    const done = r.append(r.markSent(original()),raw);
    a.equal(done.reconciled,false);
    a.throws(()=>r.reconcile(done,w.observation,w.nowMs));
    const again = book(store), loaded = again.load(s.round);
    a.equal(loaded.rawReceipts[i],raw);a.equal(loaded.reconciled,false);
    refuses(()=>again.serialize(loaded),'OBSERVATION');
    refuses(()=>again.serialize(again.save(again.reopen(supplied(reject,i+1)))),'OBSERVATION');
    const matching = observe(loaded);
    a.throws(()=>again.reconcile(loaded,{...matching},matching.checkedAtMs));
    a.throws(()=>again.reconcile(loaded,matching,matching.closedAtMs+35001));
    if (i<9) {
      const attempted = next(again,loaded,reject);
      refuses(attempted.original,'OBSERVATION');
    }
    const recovered = again.reconcile(loaded,matching,matching.checkedAtMs);
    a.equal(recovered.reconciled,true);a.equal(recovered.completed,i+1);
    a.equal(again.serialize(recovered),supplied(reject,i+1));
    a.equal(again.load(s.round).reconciled,true);
    refuses(()=>again.append(recovered,raw),'UNRESOLVED');
  }
});
test('only an unsent local reservation can retire, strictly beyond both bounds with unchanged sequence and round',()=>{
  const {r,store,s,q,original} = planned();
  const held = original();
  const journal = store.map.get(key);
  const foreign = book();
  refuses(()=>foreign.reopen(journal),'SCHEMA');
  refuses(()=>foreign.reopen(alter(supplied(reject,6),{pending:held.pending})),'PACKET');
  const again = book(store), pending = again.load(s.round);
  refuses(()=>again.markSent(pending),'UNRESOLVED');
  a.equal(pending.pending.txHash,q.txHash);
  const boundary = observe(pending,q.maxLedger);
  a.equal(boundary.closedAtMs,q.expiresAtMs);
  refuses(()=>again.expireNeverSent(pending,boundary,boundary.checkedAtMs),'EXPIRY');
  const changed = changedSequence(pending,q.maxLedger+1,q.actor);
  refuses(()=>again.expireNeverSent(pending,changed,changed.checkedAtMs),'OBSERVATION');
  const later = observe(pending,q.maxLedger+1);
  a.throws(()=>again.expireNeverSent(pending,later,later.closedAtMs+35001));
  // The workflow performs the explicit NOT_FOUND lookup before calling this
  // pure storage operation. No response status is inferred by the journal.
  const released = again.expireNeverSent(pending,later,later.checkedAtMs);
  a.equal(released.pending,null);a.equal(released.selection,null);
  a.equal(released.retired[0].original.txHash,q.txHash);
  a.equal(again.load(s.round).retired[0].original.bindingSha256,held.pending.bindingSha256);
  refuses(()=>r.markSent(held),'STALE');
  refuses(()=>again.save(again.reopen(supplied(reject,7))),'CONFLICT');
  // A *different*, fully reviewed vote may be made after the failed
  // reservation is retired. It cannot revive or move the original.
  const late = branch('YNY',{ledgers:{6:2050,7:2150}});
  const yes = next(again,released,late);
  a.notEqual(yes.q.txHash,q.txHash);a.equal(yes.q.method,'approve');
  const final = again.append(again.markSent(yes.original()),yes.raw);
  a.equal(final.proof.state.decision[0],'Approved');
  a.equal(again.load(s.round).retired[0].original.txHash,q.txHash);
  a.equal(again.serialize(reconcile(again,final)),supplied(late,7));
});
test('a stale estimate needs a matching fresh head and cannot use stale identity, sequence, clock or marginal expiry',()=>{
  const {r,q,w,selected,s,store} = planned();
  const reserve = (head,now = head.checkedAtMs) => r.original(selected,q,w.observation,now,head);
  a.throws(()=>reserve(w.observation,w.nowMs+35001),/STALE_LEDGER/);
  a.throws(()=>reserve(changedSequence(selected,q.ledger+12,q.actor)),/STATE_CHANGED/);
  a.throws(()=>reserve(observe(selected,q.maxLedger-36)),/QUOTE_EXPIRED/);
  a.throws(()=>reserve(observe(selected,q.maxLedger-37),q.expiresAtMs-180000),/QUOTE_EXPIRED/);
  a.throws(()=>reserve(observe(selected,q.ledger-1)));
  const fresh = observe(selected,q.ledger+12);
  refuses(()=>r.original(selected,Object.freeze({...q}),w.observation,fresh.checkedAtMs,fresh),'QUOTE');
  a.throws(()=>r.original(selected,q,Object.freeze({...w.observation}),fresh.checkedAtMs,fresh));
  a.equal(store.writes,2);
  const original = reserve(fresh);
  a.equal(original.pending.ledger,q.ledger);
  a.equal(original.pending.txHash,q.txHash);
  a.equal(original.historySha256,s.historySha256);
  // This fixture's receipt predates our checked unchanged head. An identical
  // hash alone cannot legitimize that contradictory account of history.
  refuses(()=>r.append(original,reject.rawReceipts[6]),'CONFLICT');
});
test('a second tab, unreadable storage, quota and a lost marker confirmation cannot produce another dispatch',()=>{
  for (const mode of ['denied','full','dropped','readback']) {
    const {r,s,store,original} = planned();
    const before = store.map.get(key), get = store.getItem, set = store.setItem;
    if (mode === 'denied') store.getItem = () => {throw Error('disabled');};
    if (mode === 'full') store.setItem = () => {throw Error('quota');};
    if (mode === 'dropped') store.setItem = () => {};
    if (mode === 'readback') store.setItem = function(k,v) {
      set.call(this,k,v);this.getItem = () => {throw Error('lost verification');};
    };
    refuses(original,'STORAGE');
    store.getItem = get;store.setItem = set;
    const loaded = r.load(s.round);
    if (mode === 'readback') {
      a.ok(loaded.pending);refuses(()=>r.markSent(loaded),'UNRESOLVED');
    } else {a.equal(store.map.get(key),before);a.equal(loaded.pending,null);}
  }
  const {r,s,store,original} = planned();
  const other = book(store), competing = next(other,other.load(s.round),approve);
  const held = original();
  refuses(competing.original,'STALE');
  const get = store.getItem, set = store.setItem;
  store.setItem = function(k,v) {
    set.call(this,k,v);this.getItem = () => {throw Error('lost readback');};
  };
  refuses(()=>r.markSent(held),'STORAGE');
  store.getItem = get;store.setItem = set;
  const uncertain = r.load(s.round);
  a.equal(uncertain.pending.sent,true);
  refuses(()=>r.markSent(held),'STALE');refuses(()=>r.markSent(uncertain),'UNRESOLVED');
});
test('journal detects changed pending action, stale prefixes, money, bounds and injected rights even with a new outer checksum',()=>{
  const {s,store,original} = planned();
  original();
  const raw = store.map.get(key), {journalSha256,...body} = JSON.parse(raw);
  const pending = body.pending;
  for (const change of [{feeStroops:'0'},{feeCapStroops:'1000001'},{maxLedger:pending.ledger+36},
    {historySha256:digest('other')},{roundIdentitySha256:digest('other')},{txHash:digest('other')},
    {sequence:'00'},{expiresAtMs:pending.expiresAtMs+1000},{actor:s.plan.policy.reviewers[0]},
    {actionSha256:digest('other')},{selection:{...pending.selection,method:'approve'}},{maySend:true}]) {
    const edited = {...body,pending:{...pending,...change}};
    store.map.set(key,J({...edited,journalSha256:digest(edited)}));
    a.throws(()=>book(store).load(s.round));
  }
  const changed = {...body,anchor:{...body.anchor,historySha256:digest('other')}};
  store.map.set(key,J({...changed,journalSha256:digest(changed)}));
  a.throws(()=>book(store).load(s.round));
  store.map.set(key,raw);
  a.equal(book(store).load(s.round).pending.bindingSha256,pending.bindingSha256);
});
test('quota during receipt or state persistence never truncates the original history or unlocks export',()=>{
  const {r,s,store,original,raw,q} = planned(9);
  const sent = r.markSent(original());
  const write = store.setItem, before = store.map.get(key);
  store.setItem = () => {throw Error('quota');};
  refuses(()=>r.append(sent,raw),'STORAGE');
  a.equal(store.map.get(key),before);
  const interrupted = r.load(s.round);
  a.equal(interrupted.pending.txHash,q.txHash);a.equal(interrupted.pending.sent,true);
  a.deepEqual(interrupted.rawReceipts,reject.rawReceipts.slice(0,9));
  refuses(()=>r.markSent(interrupted),'UNRESOLVED');
  store.setItem = write;
  const done = r.append(interrupted,raw);
  store.setItem = () => {throw Error('quota');};
  refuses(()=>reconcile(r,done),'STORAGE');
  const saved = r.load(s.round);
  a.deepEqual(saved.rawReceipts,reject.rawReceipts);a.equal(saved.pending,null);
  refuses(()=>r.serialize(saved),'OBSERVATION');
  store.setItem = write;
  a.equal(r.serialize(reconcile(r,saved)),supplied(reject));
});
