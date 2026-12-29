'use strict';
// The state report is a projection of the four contract entries in the same
// observed batch. It does not claim a second request or receipt provenance.
const {project,keys}=require('./public-native-round-readonly.cjs');
const {readStatement}=require('./organizer-round-statement.cjs');
const {pretty}=require('./organizer-round-progress.cjs');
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
  saved.set(o,{s,reportRaw:pretty(v.reconciliation)});
 }
 function exportData(s,o){
  const ref=saved.get(o);
  if(!ref||s!==ref.s||!s.completed)throw Error('STATE_REQUIRED');
  const history={round:s.round,rawReceipts:s.rawReceipts,reportRaw:ref.reportRaw};
  const {statement,progress}=readStatement(s.inputs,history);
  return F({report:ref.reportRaw,progress:pretty(progress),statement});
 }
 function receipts(s){
  if(!s.completed||s.proof?.count!==s.completed)throw Error('RECEIPTS');
  if(s.plan.path)return JSON.stringify({schema:'roundclose/recorded-receipt-files/v2',network:'Stellar Testnet',
   round:s.round,path:s.plan.path,claimModes:s.plan.claimModes,rawReceipts:s.rawReceipts});
  return JSON.stringify({schema:'roundclose/recorded-receipt-files/v1',network:'Stellar Testnet',
   round:s.round,rawReceipts:s.rawReceipts});
 }
 return F({remember,exportData,receipts});
}
module.exports=F({createStatements});
