'use strict';
// The state report is a projection of the four contract entries in the same
// observed batch. It does not claim a second request or receipt provenance.
const {project,keys}=require('./public-native-round-readonly.cjs');
const {readStatement}=require('./organizer-round-statement.cjs');
const {pretty}=require('./organizer-round-progress.cjs');
const {isIndependent}=require('./independent-wire.cjs');
const {compare}=require('./round-match.cjs');
const {isObservation,matchesEntries}=require('./round-observe.cjs');
const {buildReport}=require('./operator-state-reconciliation.cjs');
const F=Object.freeze;
function createStatements(){
 const saved=new WeakMap();
 function remember(s,o,batch,point){
  if(!s.completed)return;
  const k=keys(s.round),pass=new Set([k.asset,k.code,k.round,k.balance]);
  const batchRaw=JSON.stringify({result:{latestLedger:batch.latestLedger,entries:batch.entries.filter(r=>pass.has(r.key))}});
  const v=project({round:s.round,batchRaw,...point,clock:o.checkedAtMs,includeReport:true,reportReader:'stellar-testnet-rpc'});
  if(v.hash!==o.hash||v.ledger!==o.ledger||Date.parse(v.closedAt)!==o.closedAtMs||
   v.paid!==o.state.total_paid||v.refunded!==o.state.total_refunded||v.remaining!==o.remainingStroops||
   v.nativeBalance!==o.nativeBalanceStroops||v.closed!==o.state.closed||v.funded!==o.state.funded)
   throw Error('PROJECTION_MISMATCH');
  if(isIndependent(s.plan)){
   compare(s,o,o.checkedAtMs,isObservation);
   const expected=buildReport(v,s.plan.policy,o.state,s.plan.bonusStroops);
   if(!matchesEntries(o,batch)||expected.reportSha256!==v.reconciliation.reportSha256)
    throw Error('PROJECTION_MISMATCH');
  }
  saved.set(o,{s,reportRaw:pretty(v.reconciliation)});
 }
 function exportData(s,o){
  const ref=saved.get(o);
  if(isIndependent(s.plan)){
   // Reconciliation can reissue a session for the same immutable history.
   // Export the standard state-only report. Receipts belong in the checked
   // v3 handoff, never in the older fixed-order progress or receipt formats.
   if(!ref||!s.completed||s.pending||!isIndependent(ref.s.plan))throw Error('STATE_REQUIRED');
   compare(s,o,o.checkedAtMs,isObservation);
   return F({report:ref.reportRaw});
  }
  if(!ref||!s.completed||s.pending)throw Error('STATE_REQUIRED');
  if(s!==ref.s){
   if(!s.deadlineClose||s.plan!==ref.s.plan||s.proof!==ref.s.proof||s.rawReceipts!==ref.s.rawReceipts)
    throw Error('STATE_REQUIRED');
   compare(s,o,o.checkedAtMs,isObservation);
  }
  const history={round:s.round,rawReceipts:s.rawReceipts,reportRaw:ref.reportRaw};
  const {statement,progress}=readStatement(s.inputs,history);
  return F({report:ref.reportRaw,progress:pretty(progress),statement});
 }
 function receipts(s){
  if(isIndependent(s.plan))throw Error('USE_V3_HANDOFF');
  if(!s.completed||s.proof?.count!==s.completed)throw Error('RECEIPTS');
  if(s.plan.path)return JSON.stringify({schema:'roundclose/recorded-receipt-files/v2',network:'Stellar Testnet',
   round:s.round,path:s.plan.path,claimModes:s.plan.claimModes,rawReceipts:s.rawReceipts});
  return JSON.stringify({schema:'roundclose/recorded-receipt-files/v1',network:'Stellar Testnet',
   round:s.round,rawReceipts:s.rawReceipts});
 }
 return F({remember,exportData,receipts});
}
module.exports=F({createStatements});
