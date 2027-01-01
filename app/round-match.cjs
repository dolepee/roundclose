'use strict';
// Keep the supplied receipt sequence and the independently fetched balance
// separate until their contract writes agree. Neither source is a login.
const {TESTED_WASM}=require('./organizer-testnet-identity.cjs');
const {isReviewedPlan}=require('./organizer-round-intake.cjs');
const independent=require('./independent-wire.cjs');
const {isObservation:issuedObservation}=require('./round-observe.cjs');
const {fixedWritesFor}=require('./organizer-round-receipts.cjs');
const {canEnd,currentStep,recordedSteps,shortened}=require('./round-deadline.cjs');
const F=Object.freeze;
const must=(x,c)=>{if(!x)throw Error(c)};
const rejection=p=>p.schema==='roundclose/organizer-round-intake/v2';
const sameSelection=(s,o)=>o.round===s.round&&o.completed===s.completed&&
 o.policyDigest===s.plan.policyDigest&&o.reviewSha256===s.plan.reviewSha256&&
 o.network===s.plan.networkPassphrase&&o.wasmHash===TESTED_WASM&&
 o.asset===s.plan.policy.asset&&o.protocolVersion===30&&
 (!independent.isIndependent(s.plan)||(issuedObservation(o)&&
   o.historySha256===s.historySha256&&o.roundIdentitySha256===s.roundIdentitySha256));

// The receipt verifier has already checked the raw prefix. Bind its result to
// the plan and the separately observed instance, including a zero-payment close.
function matchWrites({plan,round,proof},o,stages,writes=proof,deadline=false){
 must(writes.instanceHash===o.instanceHash&&writes.balanceModifiedLedger===o.balanceModifiedLedger,
  'RECEIPT_WRITES');
 for(let i=0;i<proof.count;i++){
  const r=proof.stages[i],s=stages[i];
  must(r&&s&&Object.is(r.ordinal,i)&&r.stage===s.stage&&r.method===s.method&&
   Object.is(r.index,s.index)&&r.source===s.actor&&r.destination===(i===1?round:s.destination)&&
   r.amountStroops===s.amountStroops&&Number.isSafeInteger(r.ledger)&&r.ledger>=plan.planningLedger&&
   (s.allowed.after===null||r.ledger>s.allowed.after)&&
   (s.allowed.through===null||r.ledger<=s.allowed.through),'RECEIPT_TERMS');
  if(deadline||independent.isIndependent(plan)){
   const actor=o.accounts.find(a=>a.id===s.actor);
   const sequence=deadline?writes.sequences[s.actor]:r.sequence;
   must(actor&&actor.modifiedLedger>=r.ledger&&BigInt(actor.sequence)>=BigInt(sequence),'SEQUENCE_CHANGED');
   if(s.destination)must(o.accounts.find(a=>a.id===s.destination)?.modifiedLedger>=r.ledger,'DESTINATION_WRITE');
  }
 }
}
function compare(session,o,nowMs,isObservation){
 const {plan:p,round,completed:n,proof}=session;
 const replay=independent.isIndependent(p)?independent.prefix(session):null;
 must(isObservation(o)&&Object.isFrozen(o)&&sameSelection(session,o)&&
  (!rejection(p)||isReviewedPlan(p)),'OTHER_ROUND');
 must(Number.isSafeInteger(nowMs)&&Number.isSafeInteger(o.checkedAtMs)&&o.checkedAtMs<=nowMs&&
  nowMs-o.closedAtMs>=-2000&&nowMs-o.closedAtMs<=35000&&nowMs-o.checkedAtMs<=35000&&
  o.checkpointLedger===o.ledger,'STALE_LEDGER');
 if(n===0){
  must(!proof&&o.state===null&&o.instanceHash===null&&o.nativeBalanceStroops===null&&
   o.instanceModifiedLedger===null&&o.balanceModifiedLedger===null,'COLLISION');
 }else{
  must(proof?.count===n&&proof.stages.length===n&&proof.round===round&&proof.policyDigest===p.policyDigest&&
   proof.reviewSha256===p.reviewSha256&&o.state&&o.instanceHash,'RECEIPTS');
  const stages=replay?replay.history:recordedSteps(p,proof.stages);
  const fixed=!replay&&fixedWritesFor(proof);
  const deadline=!replay&&(shortened(p,proof.stages)||canEnd(p,n)&&o.ledger>p.claimThrough);
  if(deadline)must(fixed&&issuedObservation(o),'RECEIPT_WRITES');
  if(fixed){
   matchWrites(session,o,stages,fixed,deadline);
   must(JSON.stringify(fixed.state)===JSON.stringify(o.state)&&fixed.remainingStroops===o.remainingStroops,
    'INSTANCE_WRITE');
  }else if(rejection(p)||replay)matchWrites(session,o,stages);
  if(replay)must(JSON.stringify(o.state)===JSON.stringify(replay.state)&&
   proof.remainingStroops===o.remainingStroops,'INSTANCE_WRITE');
  const last=proof.stages[n-1],at=Date.parse(last.closedAtUtc);
  must(last.ledger===o.instanceModifiedLedger&&
   (last.ledger===o.ledger?at===o.closedAtMs:(last.ledger<o.ledger&&at<o.closedAtMs)),'INSTANCE_WRITE');
  must(o.requiredUntil===p.requiredLiveUntil&&o.codeUntil>=p.requiredLiveUntil&&
   o.instanceUntil>=p.requiredLiveUntil&&o.storageCoverageAtCapture===true,'LIFETIMES');
  if(n===1)must(o.remainingStroops==='0'&&o.nativeBalanceStroops===null&&o.balanceModifiedLedger===null,'UNFUNDED');
  else{
   // The most recent amount-bearing call can precede votes or a zero close.
   const i=stages.slice(0,n).findLastIndex(t=>t.amountStroops!=='0');
   must(i>=1&&proof.stages[i].ledger===o.balanceModifiedLedger&&o.nativeBalanceStroops===o.remainingStroops&&
    BigInt(p.poolStroops)===BigInt(o.state.total_paid)+BigInt(o.state.total_refunded)+BigInt(o.remainingStroops),'BALANCE_WRITE');
  }
 }
 return o;
}
function available(s,o,feeStroops='0'){
 const v3=independent.isIndependent(s.plan);
 const stage=v3?independent.selected(s,o.ledger).step:currentStep(s);
 must(stage,'CLOSED');
 const deadline=!v3&&!!(s.deadlineClose||s.pending?.deadlineClose);
 if(v3||rejection(s.plan)||deadline)must((v3||isReviewedPlan(s.plan))&&sameSelection(s,o),'OTHER_ROUND');
 const {through,after}=stage.allowed;
 must(o.ledger>=s.plan.planningLedger,'PLAN_AHEAD');
 must(after===null||o.ledger>after,'WAIT_FOR_CLAIM_END');
 must(through===null||through-o.ledger>36,'REVIEW_ENDED');
 const a=o.accounts.find(row=>row.id===stage.actor);
 must(a&&a.masterMeetsThreshold===true,'SIGNING_THRESHOLD');
 // Reserve the full principal while reviewing creation as well as funding.
 // The actual debit at creation is only its network fee.
 const principal=s.completed<2?BigInt(s.plan.poolStroops):0n;
 must(typeof feeStroops==='string'&&/^(0|[1-9][0-9]{0,9})$/.test(feeStroops)&&
  BigInt(a.spendableStroops)>=principal+BigInt(feeStroops),'LOW_BALANCE');
 if(v3||deadline){
  // The first read may precede the user's choice. Check the selected account
  // and the receiving account again even for that unselected observation.
  if(stage.destination){
   const d=o.accounts.find(row=>row.id===stage.destination);
   must(d&&BigInt(d.creditRoom)>=BigInt(stage.amountStroops),'DESTINATION_CAPACITY');
  }
  if(stage.method==='close'){
   if(deadline)compare(s,o,o.checkedAtMs,issuedObservation);
   must(o.state.funded&&!o.state.closed&&o.remainingStroops===stage.amountStroops&&
    stage.destination===(o.remainingStroops==='0'?null:s.plan.policy.sponsor)&&
    BigInt(o.state.total_paid)+BigInt(o.state.total_refunded)+BigInt(o.remainingStroops)===
      BigInt(s.plan.poolStroops),'REFUND_CHANGED');
  }
 }else if(stage.method==='close'){
  const reject=rejection(s.plan),full=s.plan.path==='reject-all';
  must(o.state.funded&&o.state.closed===false&&o.state.base_paid===(reject?5:1)&&
   o.state.tranche_paid===(reject?(full?5:4):2)&&o.remainingStroops===s.plan.conditionalRefundStroops&&
   stage.amountStroops===o.remainingStroops&&stage.destination===(full?null:s.plan.policy.sponsor)&&
   (!reject||(o.state.decision[0]==='Rejected'&&o.state.approvals===0&&o.state.rejections===3&&
    o.state.total_refunded==='0'&&o.state.tranche_expired===false&&
    BigInt(o.state.total_paid)+BigInt(o.remainingStroops)===BigInt(s.plan.poolStroops))),'REFUND_CHANGED');
 }
 return a;
}
function checkQuote(session,quote,isQuote,nowMs,head){
 const {plan:p,completed:n,round}=session,q=quote;
 const choice=independent.isIndependent(p)?independent.selected(session,head.ledger):null;
 const s=choice?choice.step:currentStep(session);
 const deadline=!choice&&!!(session.deadlineClose||session.pending?.deadlineClose);
 must(s&&(choice||deadline?isQuote(q,session):isQuote(q))&&Object.isFrozen(q)&&q.round===round&&q.saltHex===session.saltHex&&
  q.ordinal===n&&q.stage===s.stage&&q.actor===s.actor&&q.feePayer===s.actor&&q.method===s.method&&
  q.role===s.role&&q.networkPassphrase===p.networkPassphrase&&q.wasmHash===TESTED_WASM&&
  q.transferSource===(n===1?s.actor:s.destination?round:null)&&
  q.amountStroops===s.amountStroops&&q.destination===(n===1?round:s.destination)&&
  q.asset===p.policy.asset&&Object.is(q.index,s.index)&&q.reviewSha256===p.reviewSha256&&
  q.policyDigest===p.policyDigest&&(!session.pending||session.pending.txHash===q.txHash),'QUOTE_SELECTION');
 must(nowMs>=q.createdAtMs&&q.expiresAtMs-nowMs>180000&&
  q.maxLedger-head.ledger>36&&head.ledger>=q.ledger,'QUOTE_EXPIRED');
 if(choice){
  must(sameSelection(session,head)&&Object.entries(choice.binding).every(([k,v])=>Object.is(q[k],v))&&
   (head.ledger!==q.ledger||(q.ledgerHash===head.hash&&q.entrySetSha256===head.entrySetSha256))&&
   (!session.pending||(session.pending.actionSha256===q.actionSha256&&
    session.pending.historySha256===q.historySha256&&session.pending.roundIdentitySha256===q.roundIdentitySha256)),
   'QUOTE_SELECTION');
 }
 if(deadline)must(q.deadlineClose===true&&q.instanceHash===head.instanceHash&&
   (q.ledger!==head.ledger||q.ledgerHash===head.hash&&q.entrySetSha256===head.entrySetSha256)&&
   (!session.pending||session.pending.deadlineClose===true&&session.pending.sequence===q.sequence&&
    session.pending.feeStroops===q.feeStroops),'QUOTE_SELECTION');
 else must(q.deadlineClose===undefined,'QUOTE_SELECTION');
 if(rejection(p)||choice||deadline){
  must(q.ledger>=p.planningLedger&&(s.allowed.after===null||q.ledger>s.allowed.after)&&
   (s.allowed.through===null||q.maxLedger<=s.allowed.through+1)&&q.maxLedger<=q.ledger+120,
   'QUOTE_EXPIRED');
  must(typeof q.feeStroops==='string'&&/^[1-9][0-9]{0,9}$/.test(q.feeStroops)&&
   typeof q.feeCapStroops==='string'&&/^[1-9][0-9]{0,9}$/.test(q.feeCapStroops)&&
   BigInt(q.feeStroops)<=BigInt(q.feeCapStroops),'FEE_LIMIT');
 }
 must(available(session,head,q.feeStroops).sequence===q.sequence,'SEQUENCE_CHANGED');
 return q;
}
function recheck(before,after,actor){
 const old=before.accounts.find(a=>a.id===actor),current=after.accounts.find(a=>a.id===actor);
 must(after.round===before.round&&after.completed===before.completed&&
  after.reviewSha256===before.reviewSha256&&after.policyDigest===before.policyDigest&&
  after.historySha256===before.historySha256&&after.roundIdentitySha256===before.roundIdentitySha256&&
  after.network===before.network&&after.asset===before.asset&&after.wasmHash===before.wasmHash&&
  after.ledger>=before.ledger&&(after.ledger===before.ledger?
  after.hash===before.hash&&after.entrySetSha256===before.entrySetSha256:after.closedAtMs>before.closedAtMs)&&
  after.instanceHash===before.instanceHash&&after.instanceModifiedLedger===before.instanceModifiedLedger&&
  after.balanceModifiedLedger===before.balanceModifiedLedger&&after.remainingStroops===before.remainingStroops&&
  old&&current&&old.sequence===current.sequence&&old.spendableStroops===current.spendableStroops&&
  JSON.stringify(old.thresholds)===JSON.stringify(current.thresholds),'STATE_CHANGED');
}
module.exports=F({compare,available,checkQuote,recheck});
