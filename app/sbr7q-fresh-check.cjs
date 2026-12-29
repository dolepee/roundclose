'use strict';
// Exact read-only, no retries, dynamic URLs, signatures, or transaction submission.
const {buildPacket}=require('./sbr7q-packet.cjs'),reader=require('./public-native-round-readonly.cjs'),crypto=require('node:crypto'),{isDeepStrictEqual}=require('node:util'),{verifyReport}=require('./operator-state-reconciliation.cjs');
const H=s=>crypto.createHash('sha256').update(s).digest('hex');
async function horizon(row){const url='https://horizon-testnet.stellar.org/transactions/'+row.hash;const response=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});if(!response.ok||response.url!==url||!response.body)throw Error('HTTP');const chunks=[],r=response.body.getReader();let bytes=0;try{for(;;){const d=await r.read();if(d.done)break;bytes+=d.value.byteLength;if(bytes>160000)throw Error('BODY_LIMIT');chunks.push(Buffer.from(d.value));}}finally{await r.cancel().catch(()=>{});r.releaseLock();}return reader.strictJson(Buffer.concat(chunks).toString('utf8'),160000);}
function compareReceipt(r,v){if(!v||typeof v.envelope_xdr!=='string'||!v.envelope_xdr||typeof v.result_xdr!=='string'||!v.result_xdr)throw Error('HORIZON_XDR_UNAVAILABLE');return v?.hash===r.hash&&v.successful===true&&v.ledger===r.ledger&&v.source_account===r.actor&&v.operation_count===1&&H(v.envelope_xdr)===r.envelopeXdrTextSha256&&H(v.result_xdr)===r.resultXdrTextSha256&&String(v.fee_charged)===r.feeStroops&&typeof v.created_at==='string'&&Date.parse(v.created_at)===Date.parse(r.createdAt);}
function compareState(p,v){
 // A state-only read is separate from receipt provenance. Require the complete
 // original immutable policy and final per-recipient accounting, not just the
 // same aggregate totals. The historical packet itself remains byte-identical.
 try{
  const s=p.recordedResult;
  if(!(v?.round===p.round&&v.network==='Stellar Testnet'&&v.closed===true&&v.funded===true&&v.state===s.decision&&v.paid===s.paid&&v.refunded===s.refunded&&v.remaining===s.remaining&&v.committedPool===s.funded&&v.ledger>=s.ledger&&v.receiptProvenanceVerified===false&&v.maySign===false&&v.maySend===false&&v.mayAdvance===false))return false;
  // At the very same recorded ledger the observed native balance must also agree.
  // Uncommitted surplus or an absent balance entry can differ only at a later observation.
  if(v.ledger===s.ledger&&(v.hash!==s.headerHash||v.nativeBalance!==s.nativeBalance))return false;
  const q=verifyReport(v.reconciliation,v),r=p.rows,k=p.policy;
  const expectedPolicy={asset:k.asset,sponsor:k.sponsor,recipients:r.map(x=>x.recipient),reviewers:k.reviewers,baseline:r.map(x=>x.entitledStroops),recipient_cap:k.recipientCapStroops,dispute:k.disputeIndex,decision_end:k.decisionEnd,claim_end:k.claimEnd};
  const bits=(rows,predicate)=>rows.reduce((mask,x,i)=>predicate(x)?mask|(1<<i):mask,0);
  const approvals=bits(k.reviewers,reviewer=>p.receipts.some(x=>['reviewer-a','reviewer-b'].includes(x.stage)&&x.actor===reviewer));
  const expectedState={funded:true,closed:true,decision:[s.decision],approvals,rejections:0,base_paid:bits(r,x=>x.lane==='clear'&&x.payout!==null),tranche_paid:bits(r,x=>x.lane==='held'&&x.payout!==null),total_paid:s.paid,total_refunded:s.refunded,tranche_expired:false};
  if(!isDeepStrictEqual(q.policy,expectedPolicy)||!isDeepStrictEqual(q.state,expectedState)||q.rows.length!==r.length||q.totals.observedEligibleStroops!=='0')return false;
  // Later uncommitted native surplus can differ: it is reported separately,
  // never treated as a new entitlement, payment, or refund.
  return r.every((x,i)=>{const y=q.rows[i];return y.index===x.index&&y.recipient===x.recipient&&y.lane===x.lane&&
   y.plannedBaselineStroops===x.entitledStroops&&y.committedEntitlementStroops===x.entitledStroops&&
   y.paidStroops===x.paidStroops&&y.sponsorRefundAttributionStroops===x.unclaimedReturnedToSponsorStroops&&
   y.remainingCommittedStroops===x.remainingStroops&&y.observedBaseEligibleStroops==='0'&&y.observedTrancheEligibleStroops==='0';});
 }catch{return false;}
}
async function check({readReceipt=horizon,readState=reader.open}={}){const {packet,packetSha256}=buildPacket();const rows=await Promise.all(packet.receipts.map(async r=>{try{return {hash:r.hash,ledger:r.ledger,status:compareReceipt(r,await readReceipt(r))?'MATCH':'MISMATCH'};}catch{return {hash:r.hash,ledger:r.ledger,status:'UNAVAILABLE'};}}));let state;try{const v=await readState(packet.round),match=compareState(packet,v);state={status:match?'MATCH':'MISMATCH',recordedPolicyAndRecipientAccountingMatched:match,ledger:v?.ledger??null,headerHash:v?.hash??null,nativeBalance:v?.nativeBalance??null,nativeSurplus:v?.nativeSurplus??null};}catch{state={status:'UNAVAILABLE'};}const statuses=[...rows.map(r=>r.status),state.status];return {status:statuses.includes('MISMATCH')?'MISMATCH':statuses.includes('UNAVAILABLE')?'UNAVAILABLE':'MATCH',scope:'Exact historical packet re-derived offline; Horizon JSON fields and exact envelope/result XDR text digests compared; Fresh Gateway state internally reconciled; complete original policy, closed-state paid bits and recipient accounting compared to the independently replayed recorded packet, with Horizon header cross-check. No ledger-entry inclusion proof, no claim of fresh transaction metadata or event re-verification, no writes.',packetSha256,receipts:rows,state};}
if(require.main===module)check().then(v=>{console.log(JSON.stringify(v,null,2));if(v.status!=='MATCH')process.exitCode=71;},()=>{console.error('Recorded packet failed verification');process.exitCode=71;});
module.exports={check,compareReceipt,compareState};
