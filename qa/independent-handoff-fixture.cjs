'use strict';

// In-memory profile and exact expired SDK fixtures only. No wallet or
// transport is constructed. A simulated dispatch is a test counter.
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {createIndependentRecovery, SCHEMA, COMMITTEE} = require('../app/round-independent-files.cjs');
const {verifyReceiptPrefix} = require('../app/organizer-round-receipts.cjs');
const {roundIdentitySha256,choices,initialState} = require('../app/round-independent.cjs');
const tx = require('../app/round-tx.cjs');
const inspect = require('../app/round-observe.cjs');
const {observationInput,wireInput} = require('./independent-observe-fixture.cjs');
const J = JSON.stringify, digest = v => createHash('sha256').update(J(v)).digest('hex');
const refuses = (fn,code) => a.throws(fn,{code:'RECOVERY_'+code});
function memory() {
  const map = new Map();
  return {map,reads:0,writes:0,
    getItem(k) {this.reads++;return map.get(k) ?? null;},
    setItem(k,v) {this.writes++;map.set(k,v);}};
}
function book(storage = memory()) {
  return createIndependentRecovery({storage,deriveRound:tx.deriveRound,isQuote:tx.isQuote,
    isObservation:inspect.isObservation});
}
function seal(body) { return J({...body,packageSha256:digest(body)}); }
function alter(raw,fields) {
  const {packageSha256,...doc} = JSON.parse(raw);
  return seal({...doc,...fields});
}
// Build a public file independently, without a journal or local state marker.
// This is a supplied history, deliberately not a current observation.
function supplied(f,n = f.rawReceipts.length) {
  const {plan,round,saltHex} = f, rawReceipts = f.rawReceipts.slice(0,n);
  const proof = verifyReceiptPrefix({plan,round,rawReceipts});
  return seal({schema:plan.schema==='roundclose/organizer-round-intake/v4'?COMMITTEE:SCHEMA,network:plan.network,path:plan.path,policy:plan.policy,
    policyDigest:plan.policyDigest,planningLedger:plan.planningLedger,claimModes:plan.claimModes,
    saltHex,round,roundIdentitySha256:roundIdentitySha256(plan,saltHex,round),
    historySha256:proof.historySha256,rawReceipts});
}
function observe(s,ledger) {return inspect.inspect(observationInput(s,ledger));}
function reconcile(r,s,ledger) {
  const o = observe(s,ledger);
  return r.reconcile(s,o,o.checkedAtMs);
}
function ready(r,f,n) {
  const s = n ? r.reopen(supplied(f,n)) : r.start(f.inputs,f.saltHex);
  return reconcile(r,r.save(s));
}
function next(r,s,f) {
  const raw = f.rawReceipts[s.completed], step = JSON.parse(raw).result;
  const verified = verifyReceiptPrefix({plan:s.plan,round:s.round,rawReceipts:[...s.rawReceipts,raw]});
  const stage = verified.history.at(-1);
  const choicesAtStep = choices(s.plan,s.proof?.state ?? initialState(),s.completed,step.ledger);
  const choice = choicesAtStep.find(t=>t.actionKey === stage.actionKey);
  a.deepEqual(choice,stage);
  const selected = r.select(s,choice,step.ledger), w = wireInput(selected,raw);
  const q = tx.assemble(w);
  a.equal(q.txHash,step.txHash);
  a.equal(tx.checkSigned(q,step.envelopeXdr),true);
  return {selected,q,w,raw,original:()=>r.original(selected,q,w.observation,w.nowMs)};
}
module.exports = {J,digest,refuses,memory,book,alter,supplied,observe,reconcile,ready,next};
