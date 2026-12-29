'use strict';

// Expired fictional SDK envelopes, raw results and independently generated
// fictional state. Nothing in this test was submitted or observed on chain.
const test=require('node:test'),a=require('node:assert/strict');
const {fixture}=require('./rejection-receipts-fixture.cjs');
const {observationInput}=require('./rejection-state-fixture.cjs');
const {verifyReceiptPrefix}=require('../app/organizer-round-receipts.cjs');
const {verifyProgress}=require('../app/organizer-round-progress.cjs');
const {createStatements}=require('../app/round-statement.cjs');
const {keys}=require('../app/public-native-round-readonly.cjs');
const observe=require('../app/round-observe.cjs');
const {compare,available}=require('../app/round-match.cjs');

function sessionAt(f,completed){
  const {plan,round}=f,rawReceipts=f.rawReceipts.slice(0,completed);
  const proof=completed?verifyReceiptPrefix({plan,round,rawReceipts}):null;
  return {...f,completed,rawReceipts,proof};
}
function join(s,input){
  const o=observe.inspect(input);
  a.ok(observe.isObservation(o));
  return compare(s,o,input.nowMs,observe.isObservation);
}
function exportAt(s,input,o){
  const desk=createStatements();
  const {horizonRaw,checkpointRaw}=input;
  desk.remember(s,o,JSON.parse(input.batchRaw).result,{horizonRaw,checkpointRaw});
  if(!s.completed){
    a.throws(()=>desk.exportData(s,o),/STATE_REQUIRED/);
    return null;
  }
  const data=desk.exportData(s,o),files=JSON.parse(desk.receipts(s));
  a.equal(files.schema,'roundclose/recorded-receipt-files/v2');
  a.equal(files.path,s.plan.path);
  a.deepEqual(files.claimModes,s.plan.claimModes);
  a.deepEqual(files.rawReceipts,s.rawReceipts);
  const history={round:files.round,rawReceipts:files.rawReceipts,reportRaw:data.report};
  const {progress}=verifyProgress(data.progress,s.inputs,history);
  return {data,progress,history,report:JSON.parse(data.report)};
}
function noAuthority(x){
  for(const flag of ['receiptProvenanceVerified','ledgerEntryInclusionProven','paymentAuthority','maySign','maySend'])
    a.equal(x[flag],false,flag);
}

for(const path of ['reject-all','reject-residual']){
  test(path+' joins every expired SDK prefix to a separate observation, report, progress and statement',()=>{
    const full=path==='reject-all',count=full?9:8;
    const f=fixture(path,full?['reviewer-a-relay','recipient']:['recipient','reviewer-a-relay']);
    const p=f.plan.policy,[a0,,a2]=p.recipients,relay=p.reviewers[0];
    a.equal(f.rawReceipts.length,count);
    for(let n=0;n<=count;n++){
      const s=sessionAt(f,n),input=observationInput(f,n),o=join(s,input);
      const exported=exportAt(s,input,o);
      noAuthority(o);
      a.equal(o.currentAuthority,false);
      a.equal(o.ownershipVerified,false);
      if(!n){
        a.equal(exported,null);
        a.equal(o.state,null);
        continue;
      }
      const {proof}=s,{data,progress,report}=exported;
      for(const x of [proof,report,progress])noAuthority(x);
      a.equal(progress.offlineOnly,true);
      for(const flag of ['currentAuthority','liveStateVerified','mayAdvance','retryAllowed','replacementAllowed'])
        a.equal(progress[flag],false);
      a.equal(progress.path,path);
      a.equal(progress.receiptCount,n);
      a.deepEqual(progress.receiptStages,proof.stages);
      a.equal(progress.reportedFeesStroops,String(n*1000));
      a.equal(proof.instanceHash,o.instanceHash);
      a.equal(proof.balanceModifiedLedger,o.balanceModifiedLedger);
      a.equal(o.instanceModifiedLedger,proof.stages.at(-1).ledger);
      a.equal(o.closedAtMs,Date.parse(proof.stages.at(-1).closedAtUtc));
      a.equal(report.headerHash,o.hash);
      a.deepEqual(report.state,o.state);
      a.equal(report.totals.remainingCommittedStroops,o.remainingStroops);
      a.equal(progress.observation.source,'user-supplied-state-report');
      a.equal(progress.observation.stateReportSha256,report.reportSha256);
      a.equal(progress.observation.rejections,n<5?0:n===5?1:3);
      a.equal(progress.observation.decision,n<6?'Pending':'Rejected');
      a.equal(progress.observation.closed,n===count);
      for(const r of proof.stages){
        a.ok(data.statement.includes(r.txHash));
        if(r.method==='reject')a.deepEqual([r.destination,r.amountStroops],[null,'0']);
        if(r.method==='claim_base'||r.method==='claim_tranche'){
          const first=r.index===0;
          a.equal(r.destination,first?a0:a2);
          a.equal(r.source,first===full?relay:r.destination);
        }
      }
      if(n===count-1){
        a.equal(o.ledger,3200);
        a.equal(progress.next.step.method,'close');
        a.equal(progress.next.step.conditionalRefund,!full);
        a.equal(progress.next.step.destination,full?null:p.sponsor);
        a.equal(progress.next.step.transferSource,full?null:s.round);
        a.throws(()=>available(s,o),/WAIT_FOR_CLAIM_END/);
        // A later view still has precisely the same predecessor writes.
        const later=join(s,observationInput(f,n,3201));
        a.equal(available(s,later).id,relay);
        a.equal(later.remainingStroops,full?'0':'1000000');
      }
      if(n===count){
        a.deepEqual(progress.next,{status:'CLOSED_IN_FILES',step:null});
        a.equal(o.ledger,3201);
        a.equal(o.balanceModifiedLedger,full?3200:3201);
        a.equal(o.nativeBalanceStroops,'0');
        a.deepEqual([o.state.total_paid,o.state.total_refunded,o.remainingStroops],
          full?['9000000','0','0']:['8000000','1000000','0']);
        a.deepEqual(report.rows.map(r=>r.paidStroops),[full?'5000000':'4000000','0','4000000']);
        a.deepEqual(report.rows.map(r=>r.sponsorRefundAttributionStroops),[full?'0':'1000000','0','0']);
        a.equal(proof.stages.at(-1).destination,full?null:p.sponsor);
        a.match(data.statement,full?/Closed with no transfer/:/Unclaimed bonus returned/);
      }
    }
  });
}

test('a valid-looking but differently timed SAC write cannot join a verified zero close',()=>{
  const f=fixture('reject-all'),s=sessionAt(f,9),input=observationInput(f,9);
  const batch=JSON.parse(input.batchRaw),balance=keys(f.round).balance;
  batch.result.entries.find(x=>x.key===balance).lastModifiedLedgerSeq=3199;
  const altered=observe.inspect({...input,batchRaw:JSON.stringify(batch)});
  a.equal(altered.nativeBalanceStroops,'0');
  a.equal(s.proof.balanceModifiedLedger,3200);
  a.throws(()=>compare(s,altered,input.nowMs,observe.isObservation),/RECEIPT_WRITES/);
});

test('an unclosed predecessor at the same ledger cannot replace the actual close report',()=>{
  const f=fixture('reject-residual'),open=sessionAt(f,7),closed=sessionAt(f,8);
  const prior=observationInput(f,7,3201),final=observationInput(f,8,3201);
  const before=join(open,prior),after=join(closed,final);
  a.equal(before.hash,after.hash);
  a.throws(()=>compare(closed,before,prior.nowMs,observe.isObservation),/OTHER_ROUND/);
  const stale=exportAt(open,prior,before),actual=exportAt(closed,final,after);
  a.throws(()=>verifyProgress(actual.data.progress,f.inputs,{...actual.history,reportRaw:stale.data.report}),
    e=>e.code==='STATE_MISMATCH');
});
