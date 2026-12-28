'use strict';
// Recipient-specific projection of a previously validated operator state.
// No transport, signer, wallet, auto-refresh, or claim preparation.
const crypto=require('node:crypto');
const {verifyReport,closedLedgerWindows,reportContext}=require('./operator-state-reconciliation.cjs');
const H=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const need=(v,reason)=>{if(!v)throw Error(reason)};
const fmt=x=>{const n=BigInt(x),f=String(n%10000000n).padStart(7,'0').replace(/0+$/,'');return String(n/10000000n)+(f?'.'+f:'')+' test XLM'};
const sum=(a,b)=>String(BigInt(a)+BigInt(b));
const evidenceMode='Provider observation at a specified ledger; not a current claim or payment authority';
function actionFor(q,r,available,legacyBoundary=false){
 if(!q.state.funded)return 'Not funded. Do not treat this plan as a committed award.';
 if(q.state.closed)return BigInt(r.paidStroops)>0n?(BigInt(r.sponsorRefundAttributionStroops)>0n?'Round closed. A payment was observed; the unpaid balance is attributed to the sponsor refund.':'Round closed. No further amount is eligible under this recorded state.'):'Round closed. No award payment is shown for this recipient.';
 const timing=closedLedgerWindows(q.ledger,q.policy.decision_end,q.policy.claim_end);
 if(!legacyBoundary&&timing.claimAtCutoff)return BigInt(available)>0n?
  'An amount was eligible during the last permitted claim ledger. That ledger has closed; no new claim fits this window. Check later expiry or close evidence.':
  'The last permitted claim ledger has closed. No new claim fits this window. Check later settlement evidence.';
 if(BigInt(available)>0n)return 'At this observation, an amount was eligible. Check the current round before relying on it; a fee-paying caller and successful contract call are required.';
 if(!legacyBoundary&&timing.decisionAtCutoff&&r.lane==='held'&&q.state.decision[0]==='Pending')
  return 'The last permitted review ledger has closed. No new vote fits this window. Check later expiry or close evidence.';
 if(q.ledger>q.policy.claim_end)return 'The claim cutoff had passed. No new claim was eligible at this observation.';
 if(r.lane==='held'&&q.state.decision[0]==='Pending')return q.ledger>q.policy.decision_end?'Decision cutoff passed; expiry or close had not yet been observed.':'Await the recorded two-reviewer decision. No held amount was eligible yet.';
 if(q.state.decision[0]==='Rejected'&&r.lane==='held')return 'The held award was rejected; its allocation follows the committed redistribution rule.';
 if(q.state.decision[0]==='Expired'&&r.lane==='held')return 'The held award expired; its attribution is to the fixed sponsor, not a recipient payment.';
 return 'No additional amount was eligible at this observation.';
}
// Receipts are intentionally supplied only by the pinned offline evidence builder.
// A plain state projection never inherits receipt authority from a state digest.
function body(view,index,{receiptLinks=[],sourceObservationSha256=null,recordedReceiptPacketSha256=null}={},legacyBoundary=false){
 const q=verifyReport(view.reconciliation,view);
 need(Number.isInteger(index)&&index>=0&&index<q.rows.length,'NOTICE_INDEX');
 const r=q.rows[index],held=r.lane==='held',b=r.plannedBaselineStroops,x=r.potentialRejectionBonusStroops,available=sum(r.observedBaseEligibleStroops,r.observedTrancheEligibleStroops);
 const outcome={approvedAwardStroops:b,rejectedAwardStroops:held?'0':sum(b,x),timeoutAwardStroops:held?'0':b,uncontestedBaselineStroops:held?'0':b,conditionalHeldAwardStroops:held?b:'0',conditionalRejectionBonusStroops:x};
 const now={funded:q.state.funded,decision:q.state.decision[0],closed:q.state.closed,entitledStroops:r.committedEntitlementStroops,paidStroops:r.paidStroops,eligibleStroops:available,remainingStroops:r.remainingCommittedStroops,refundAttributionStroops:r.sponsorRefundAttributionStroops,status:r.status,interpretation:actionFor(q,r,available,legacyBoundary)};
 need(Array.isArray(receiptLinks)&&receiptLinks.every(e=>e&&['funding','recipient-payout','sponsor-refund'].includes(e.kind)&&/^[a-f0-9]{64}$/.test(e.hash)&&Number.isInteger(e.ledger)&&e.ledger<=q.ledger&&typeof e.amountStroops==='string'&&/^(?:0|[1-9][0-9]*)$/.test(e.amountStroops)),'NOTICE_RECEIPTS');
 need(new Set(receiptLinks.map(e=>e.kind)).size===receiptLinks.length,'NOTICE_RECEIPTS');
 need((sourceObservationSha256===null||/^[a-f0-9]{64}$/.test(sourceObservationSha256))&&(recordedReceiptPacketSha256===null?receiptLinks.length===0:/^[a-f0-9]{64}$/.test(recordedReceiptPacketSha256)&&receiptLinks.length>0),'NOTICE_SOURCE_DIGEST');
 for(const e of receiptLinks){
  if(e.kind==='funding')need(e.destination===q.round&&e.amountStroops===q.totals.committedPoolStroops&&q.state.funded,'NOTICE_RECEIPT_MISMATCH');
  if(e.kind==='recipient-payout')need(e.destination===r.recipient&&e.amountStroops===r.paidStroops&&BigInt(r.paidStroops)>0n,'NOTICE_RECEIPT_MISMATCH');
  if(e.kind==='sponsor-refund')need(e.destination===q.policy.sponsor&&e.amountStroops===q.totals.sponsorRefundStroops&&BigInt(r.sponsorRefundAttributionStroops)>0n,'NOTICE_RECEIPT_MISMATCH');
 }
 return {schema:'roundclose/recipient-award-notice/v1',scope:evidenceMode,network:q.network,asset:{symbol:'XLM',contract:q.policy.asset,precision:7,testOnly:true},round:q.round,recipientIndex:index,recipient:r.recipient,lane:r.lane,fixedSponsor:q.policy.sponsor,policy:{baselineStroops:b,recipientCapStroops:q.policy.recipient_cap,decisionCutoffLedger:q.policy.decision_end,claimCutoffLedger:q.policy.claim_end,reviewerThreshold:2,reviewersCount:3,conditions:outcome},observed:now,provenance:{ledger:q.ledger,closedAt:q.closedAt,headerHash:q.headerHash,wasmHash:q.wasmHash,stateReportSha256:q.reportSha256,sourceObservationSha256,recordedReceiptPacketSha256,stateOnly:true,currentStateVerified:false,ledgerEntryInclusionProven:false,receiptLinks,receiptScope:receiptLinks.length?'Only the individually linked recorded transactions are referenced; replay against the pinned source to check them. Inferred attribution is not a separate transfer.':'No recipient-specific transaction evidence attached; state-derived only.'},limits:['Branch amounts are committed policy scenarios only if the round was funded; not promises of future eligibility or payment.','Clear baseline is independent of the reviewer decision only within the committed claim window and subject to successful execution.','The recorded ledger is an observation, not the current ledger.','Refund attribution denotes funds returned to the fixed sponsor, not money received by this recipient.','The digest detects changes relative to independently regenerated evidence; it is not a signature, identity proof or payment authority.'],paymentAuthority:false};
}
function finish(n){return {...n,noticeSha256:H(n)}}
function buildNotice(view,index,options){return finish(body(view,index,options))}
function verifyNotice(notice,view,options){
 const expected=buildNotice(view,notice?.recipientIndex,options);
 if(JSON.stringify(notice)===JSON.stringify(expected))return expected;
 // Preserve exact previously exported v1 notices, including their original
 // historical wording. Recompute the entire legacy body; a changed amount or
 // arbitrary replacement interpretation is not accepted.
 const legacy=finish(body(view,notice?.recipientIndex,options,true));
 need(JSON.stringify(notice)===JSON.stringify(legacy),'NOTICE_MISMATCH');
 return legacy;
}
// Matching a separately supplied operator report establishes document consistency,
// not a new provider observation or external proof of its contents.
function verifyAgainstReport(notice,report){
 const q=report,t=q?.totals,s=q?.state;need(t&&s,'NOTICE_REPORT_SCHEMA');
 const view={...reportContext(q),schema:'roundclose/read-only-state/v1',network:q.network,round:q.round,wasmHash:q.wasmHash,ledger:q.ledger,hash:q.headerHash,closedAt:q.closedAt,receiptProvenanceVerified:false,maySign:false,maySend:false,mayAdvance:false,funded:s.funded,closed:s.closed,state:s.decision[0],committedPool:t.plannedPoolStroops,paid:t.paidStroops,refunded:t.sponsorRefundStroops,remaining:t.remainingCommittedStroops,nativeBalance:t.nativeBalanceStroops,nativeSurplus:t.uncommittedNativeSurplusStroops,reconciliation:q};
 return verifyNotice(notice,view);
}
module.exports={buildNotice,verifyNotice,verifyAgainstReport,fmt};
