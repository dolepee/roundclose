'use strict';
// File-only organizer handoff. A new plan has no history. Every resume is
// re-derived from the original files and an explicitly chosen contract.
const {createHash}=require('node:crypto');
const Policy=require('./organizer-policy-artifact.cjs');
const {reviewPlan}=require('./organizer-round-intake.cjs');
const {verifyReceiptPrefix}=require('./organizer-round-receipts.cjs');
const {importedReport}=require('./policy-settlement-handoff.cjs');
const {closedLedgerWindows}=require('./operator-state-reconciliation.cjs');
const H=raw=>createHash('sha256').update(raw).digest('hex');
const J=JSON.stringify;
const pretty=v=>J(v,null,2)+'\n';
const CHECKSUM=/^[0-9a-f]{64}$/;
const stop=(code,message)=>{throw Object.assign(new Error(message),{code})};
function need(ok,code,message){if(!ok)stop(code,message)}
function fields(x,names){
 return x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&
   Reflect.ownKeys(x).length===names.length&&names.every(k=>{
    const d=Object.getOwnPropertyDescriptor(x,k);
    return d?.enumerable&&Object.hasOwn(d,'value');
   });
}
function freeze(x){
 if(x&&typeof x==='object'&&!Object.isFrozen(x)){
  for(const v of Object.values(x))freeze(v);
  Object.freeze(x);
 }
 return x;
}
const flags=Object.freeze({offlineOnly:true,ACTUAL_ENABLED:false,transportEnabled:false,
  ledgerEntryInclusionProven:false,receiptProvenanceVerified:false,liveStateVerified:false,
  currentEligibilityVerified:false,ownershipVerified:false,currentAuthority:false,paymentAuthority:false,
  mayPrepare:false,mayQuote:false,maySimulate:false,maySign:false,maySend:false,mayDeploy:false,
  mayFund:false,mayAdvance:false,replacementAllowed:false,retryAllowed:false});
function observe(plan,artifactRaw,history){
 need(fields(history,['round','rawReceipts','reportRaw']),'HISTORY_INPUTS',
  'Supply a contract, every original receipt in order and a separate state report.');
 const {round,rawReceipts,reportRaw}=history;
 need(typeof round==='string'&&/^C[A-Z2-7]{55}$/.test(round),'ROUND',
  'Enter the complete 56-character contract address from your own records.');
 let observation,packet;
 try{
  observation=importedReport(reportRaw);
  packet=Policy.exportComparison(Policy.parseArtifact(artifactRaw),observation.view,observation.source);
  Policy.verifyComparison(packet,observation.view,observation.source);
 }catch{stop('BAD_REPORT','Open the state report JSON exported by Inspect. A comparison or a payment notice cannot replace it.')}
 const q=observation.view.reconciliation,c=packet.comparison;
 need(q.round===round&&c.round===round,'ROUND_MISMATCH','The state report belongs to another contract. Check the complete contract address.');
 need(q.network===plan.network&&c.observationSource==='user-supplied-state-report'&&
      c.status===(q.state.funded?'POLICY_MATCH_FUNDED_OBSERVED':'POLICY_MATCH_UNFUNDED')&&
      !c.policyDiffs.length&&J(Policy.canonicalPolicy(q.policy))===J(plan.policy)&&
      c.receiptProvenanceVerified===false&&c.paymentAuthority===false,'POLICY_MISMATCH',
      'The plan and the saved contract terms differ. Check the roster, order, amounts and deadlines.');
 let proof;
 try{proof=verifyReceiptPrefix({plan,round,rawReceipts})}catch(e){
  const match=/^Receipt review stopped at step ([1-9]) \([A-Z0-9_]+\)\.$/.exec(e.message);
  stop('RECEIPT_MISMATCH',match?'Receipt '+match[1]+' does not match this sequence. Check the contract, order, fee payers and original records.':
    'Choose 1 to '+plan.stages.length+' original successful Testnet transaction records starting with creation. Check the contract address.');
 }
 const k=proof.count,last=proof.stages.at(-1),closed=last.method==='close',funded=k>1;
 const at=Date.parse(last.closedAtUtc),when=Date.parse(q.closedAt);
 need(CHECKSUM.test(q.headerHash)&&q.ledger>=last.ledger&&Number.isSafeInteger(when)&&
      (q.ledger===last.ledger?when===at:when>at),'OLDER_REPORT',
      'The state report must describe the same ledger and time as the final receipt, or a later ledger and time.');
 // Base claims and rejection bonuses are distinct payments, even when their
 // amount and fixed destination are identical. Every value comes from replay.
 const paid=[0n,0n,0n];
 let baseMask=0,trancheMask=0,approvals=0,rejections=0;
 for(const r of proof.stages){
  if(r.method==='approve')approvals|=1<<r.index;
  if(r.method==='reject')rejections|=1<<r.index;
  if(r.method==='claim_base'||r.method==='claim_tranche'){
   paid[r.index]+=BigInt(r.amountStroops);
   if(r.method==='claim_base')baseMask|=1<<r.index;
   else trancheMask|=1<<r.index;
  }
 }
 const decision=rejections===3?'Rejected':approvals===3?'Approved':closed?'Expired':'Pending';
 const paidTotal=String(paid.reduce((a,b)=>a+b,0n));
 const refund=closed?last.amountStroops:'0';
 const owed=decision==='Rejected'?Policy.branches(plan.policy).rows.map(row=>row.rejection):plan.policy.baseline;
 const attributed=paid.map((v,i)=>closed?String(BigInt(owed[i])-v):'0');
 const committed=funded?plan.poolStroops:'0';
 const remaining=String(BigInt(committed)-BigInt(paidTotal)-BigInt(refund));
 const s=q.state,t=q.totals;
 need(s.funded===funded&&s.closed===closed&&s.approvals===approvals&&s.rejections===rejections&&
  J(s.decision)===J([decision])&&s.tranche_expired===(decision==='Expired')&&
  s.base_paid===baseMask&&s.tranche_paid===trancheMask&&s.total_paid===paidTotal&&s.total_refunded===refund&&
  t.committedPoolStroops===committed&&t.paidStroops===paidTotal&&t.sponsorRefundStroops===refund&&
  t.remainingCommittedStroops===remaining&&
  q.rows.length===3&&q.rows.every((r,i)=>r.index===i&&r.recipient===plan.policy.recipients[i]&&
   r.paidStroops===String(paid[i])&&r.sponsorRefundAttributionStroops===attributed[i]),'STATE_MISMATCH',
  'The report and receipts disagree about funding, votes, awards or refunds. Check for missing or later activity.');
 return {proof,summary:{source:'user-supplied-state-report',round,ledger:q.ledger,headerHash:q.headerHash,
   closedAt:q.closedAt,stateReportSha256:q.reportSha256,stateFileSha256:H(reportRaw),comparisonPacketSha256:packet.packetSha256,
   funded,closed,approvals:s.approvals,...(plan.path?{rejections:s.rejections}:{}),
   decision:s.decision[0],committedStroops:committed,paidStroops:paidTotal,
   refundToSponsorStroops:refund,remainingStroops:remaining,
   uncommittedSurplusStroops:t.uncommittedNativeSurplusStroops,
   recipients:q.rows.map(r=>({index:r.index,address:r.recipient,paidStroops:r.paidStroops,
     remainingStroops:r.remainingCommittedStroops,refundAttributionStroops:r.sponsorRefundAttributionStroops}))}};
}
function next(plan,proof,summary,legacyBoundary=false){
 const n=proof?.count??0;
 if(summary?.closed)return {status:'CLOSED_IN_FILES',step:null};
 const s=plan.stages[n];
 let status=n===0?'PLAN_ONLY':'CHECK_CURRENT_STATE';
 // A later state can still agree with the receipts after a deadline.
 // A path that has not yet recorded both votes needs decision time as well.
 if(summary){
  const windows=closedLedgerWindows(summary.ledger,plan.decisionThrough,plan.claimThrough);
  // Legacy wording is used only to verify an exact older export, never to
  // generate or return a fresh action recommendation.
  const decisionEnded=legacyBoundary?summary.ledger>plan.decisionThrough:windows.decisionEnded;
  const claimEnded=legacyBoundary?summary.ledger>plan.claimThrough:windows.claimEnded;
  const needsVote=plan.stages.slice(n).some(t=>t.method==='approve'||t.method==='reject');
  if((needsVote&&decisionEnded)||(s.method!=='close'&&claimEnded))
   return {status:'WINDOW_ENDED_IN_FILES',step:null};
  if(s.method==='close')status=claimEnded?'RECHECK_UNCLAIMED_BALANCE':'CLAIM_WINDOW_IN_FILES';
 }
 return {status,step:{ordinal:s.ordinal,stage:s.stage,method:s.method,role:s.role,index:s.index,
  feePayer:s.feePayer,destination:n===1?summary.round:s.destination,
  amountStroops:s.amountStroops,asset:s.asset,allowed:s.allowed,conditionalRefund:s.method==='close'&&s.amountStroops!=='0',
  transferSource:n===1?s.actor:s.destination?summary.round:null}};
}
function reviewProgress(inputs,history=null){
 const plan=reviewPlan(inputs);
 const {proof,summary}=history===null?{proof:null,summary:null}:observe(plan,inputs.artifactRaw,history);
 const count=proof?.count??0;
 const body={schema:plan.path?'roundclose/organizer-round-progress/v2':'roundclose/organizer-round-progress/v1',
  ...(plan.path?{path:plan.path}:{}),
  scope:'Reproduction from selected files only. Source signatures cover transaction bodies. Supplied ledger results and observations do not verify inclusion, current eligibility or account access.',
  network:plan.network,reviewSha256:plan.reviewSha256,policyDigest:plan.policyDigest,
  manifestRawSha256:plan.manifestRawSha256,artifactRawSha256:plan.artifactRawSha256,claimModes:plan.claimModes,
  round:summary?.round??null,receiptCount:count,receiptStages:proof?.stages??[],
  reportedFeesStroops:proof?.totalFeeStroops??null,observation:summary,
  next:next(plan,proof,summary),...flags};
 const progress=freeze({...body,progressSha256:H(J(body))});
 return Object.freeze({plan,progress});
}
function verifyProgress(raw,inputs,history=null){
 need(typeof raw==='string'&&Buffer.byteLength(raw,'utf8')<=65536,'EXPORT_SIZE','Choose the complete progress file.');
 const v=reviewProgress(inputs,history);
 if(raw!==pretty(v.progress)){
  need(!v.plan.path,'EXPORT_MISMATCH','This export cannot be reproduced from the selected inputs.');
  // Accept only the exact canonical legacy v1 export rederived from these
  // same independently selected inputs. Always return corrected guidance.
  const {progressSha256,...body}=v.progress;
  const legacyBody={...body,next:next(v.plan,{count:body.receiptCount},body.observation,true)};
  const legacy={...legacyBody,progressSha256:H(J(legacyBody))};
  need(raw===pretty(legacy),'EXPORT_MISMATCH','This export cannot be reproduced from the selected inputs.');
 }
 return v;
}
module.exports=Object.freeze({reviewProgress,verifyProgress,pretty});
