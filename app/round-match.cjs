'use strict';
// Keep the supplied receipt sequence and the independently fetched balance
// separate until their contract writes agree. Neither source is a login.
const {TESTED_WASM}=require('./organizer-testnet-identity.cjs');
const F=Object.freeze;
const must=(x,c)=>{if(!x)throw Error(c)};
const lastPayment=[null,null,1,2,2,2,5,6];
function compare(session,o,nowMs,isObservation){
 const {plan:p,round,completed:n,proof}=session;
 must(isObservation(o)&&Object.isFrozen(o)&&o.round===round&&o.policyDigest===p.policyDigest&&
  o.reviewSha256===p.reviewSha256&&o.completed===n&&o.network===p.networkPassphrase&&
  o.wasmHash===TESTED_WASM&&o.asset===p.policy.asset&&o.protocolVersion===30,'OTHER_ROUND');
 must(Number.isSafeInteger(nowMs)&&Number.isSafeInteger(o.checkedAtMs)&&o.checkedAtMs<=nowMs&&
  nowMs-o.closedAtMs>=-2000&&nowMs-o.closedAtMs<=35000&&nowMs-o.checkedAtMs<=35000&&
  o.checkpointLedger===o.ledger,'STALE_LEDGER');
 if(n===0){
  must(!proof&&o.state===null&&o.instanceHash===null&&o.nativeBalanceStroops===null&&
   o.instanceModifiedLedger===null&&o.balanceModifiedLedger===null,'COLLISION');
 }else{
  must(proof?.count===n&&proof.stages.length===n&&proof.round===round&&proof.policyDigest===p.policyDigest&&
   proof.reviewSha256===p.reviewSha256&&o.state&&o.instanceHash,'RECEIPTS');
  const last=proof.stages[n-1],at=Date.parse(last.closedAtUtc);
  must(last.ledger===o.instanceModifiedLedger&&
   (last.ledger===o.ledger?at===o.closedAtMs:(last.ledger<o.ledger&&at<o.closedAtMs)),'INSTANCE_WRITE');
  must(o.requiredUntil===p.requiredLiveUntil&&o.codeUntil>=p.requiredLiveUntil&&
   o.instanceUntil>=p.requiredLiveUntil&&o.storageCoverageAtCapture===true,'LIFETIMES');
  if(n===1)must(o.remainingStroops==='0'&&o.nativeBalanceStroops===null&&o.balanceModifiedLedger===null,'UNFUNDED');
  else{
   const payment=proof.stages[lastPayment[n]];
   must(payment.ledger===o.balanceModifiedLedger&&o.nativeBalanceStroops===o.remainingStroops&&
    BigInt(p.poolStroops)===BigInt(o.state.total_paid)+BigInt(o.state.total_refunded)+BigInt(o.remainingStroops),'BALANCE_WRITE');
  }
 }
 return o;
}
function available(s,o,feeStroops='0'){
 const stage=s.plan.stages[s.completed];
 must(stage,'CLOSED');
 const {through,after}=stage.allowed;
 must(o.ledger>=s.plan.planningLedger,'PLAN_AHEAD');
 must(after===null||o.ledger>after,'WAIT_FOR_CLAIM_END');
 must(through===null||through-o.ledger>36,'REVIEW_ENDED');
 const a=o.accounts.find(row=>row.id===stage.actor);
 must(a&&a.masterMeetsThreshold===true,'SIGNING_THRESHOLD');
 // Reserve the full principal while reviewing creation as well as funding.
 // The actual debit at creation is only its network fee.
 const principal=s.completed<2?BigInt(s.plan.poolStroops):0n;
 must(BigInt(a.spendableStroops)>=principal+BigInt(feeStroops),'LOW_BALANCE');
 if(s.completed===6)must(o.state.funded&&o.state.closed===false&&o.state.base_paid===1&&
  o.state.tranche_paid===2&&o.remainingStroops===s.plan.conditionalRefundStroops&&
  stage.destination===s.plan.policy.sponsor,'REFUND_CHANGED');
 return a;
}
function checkQuote(session,quote,isQuote,nowMs,head){
 const {plan:p,completed:n,round}=session,s=p.stages[n],q=quote;
 must(s&&isQuote(q)&&Object.isFrozen(q)&&q.round===round&&q.saltHex===session.saltHex&&
  q.ordinal===n&&q.stage===s.stage&&q.actor===s.actor&&q.feePayer===s.actor&&q.method===s.method&&
  q.role===s.role&&q.networkPassphrase===p.networkPassphrase&&q.wasmHash===TESTED_WASM&&
  q.transferSource===(n===1?s.actor:s.destination?round:null)&&
  q.amountStroops===s.amountStroops&&q.destination===(n===1?round:s.destination)&&
  q.asset===p.policy.asset&&Object.is(q.index,s.index)&&q.reviewSha256===p.reviewSha256&&
  q.policyDigest===p.policyDigest&&(!session.pending||session.pending.txHash===q.txHash),'QUOTE_SELECTION');
 must(nowMs>=q.createdAtMs&&q.expiresAtMs-nowMs>180000&&
  q.maxLedger-head.ledger>36&&head.ledger>=q.ledger,'QUOTE_EXPIRED');
 must(available(session,head,q.feeStroops).sequence===q.sequence,'SEQUENCE_CHANGED');
 return q;
}
function recheck(before,after,actor){
 const old=before.accounts.find(a=>a.id===actor),current=after.accounts.find(a=>a.id===actor);
 must(after.ledger>=before.ledger&&(after.ledger===before.ledger?
  after.hash===before.hash&&after.entrySetSha256===before.entrySetSha256:after.closedAtMs>before.closedAtMs)&&
  after.instanceHash===before.instanceHash&&after.instanceModifiedLedger===before.instanceModifiedLedger&&
  after.balanceModifiedLedger===before.balanceModifiedLedger&&after.remainingStroops===before.remainingStroops&&
  old&&current&&old.sequence===current.sequence&&old.spendableStroops===current.spendableStroops&&
  JSON.stringify(old.thresholds)===JSON.stringify(current.thresholds),'STATE_CHANGED');
}
module.exports=F({compare,available,checkQuote,recheck});
