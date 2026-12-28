'use strict';
// Reproject the published historical observations under the two reader labels.
// No requests, new observations or wallet claims.
const test=require('node:test'),a=require('node:assert/strict'),{createHash}=require('node:crypto');
const {project}=require('../app/public-native-round-readonly.cjs');
const {verifyReport,csv}=require('../app/operator-state-reconciliation.cjs');
const {compareReports,viewFromReport}=require('../app/operator-state-change.cjs');
const {buildNotice,verifyAgainstReport}=require('../app/recipient-award-notice.cjs');
const {importedReport}=require('../app/policy-settlement-handoff.cjs');
const {createArtifact,exportComparison,verifyComparison}=require('../app/organizer-policy-artifact.cjs');
const f=require('../evidence/sbr7q/final-state-derived.json');
const old=require('../evidence/3gry/after-close.json');
const early=require('../evidence/3gry/after-awards.json');
const J=JSON.stringify,sha=x=>createHash('sha256').update(J(x)).digest('hex');
const capture={round:f.round,batchRaw:J(f.batch),horizonRaw:J(f.horizon),checkpointRaw:J(f.checkpoint),clock:f.clock,includeReport:true};
const use=(...args)=>project({...capture,...(args.length?{reportReader:args[0]}:{})});
const stamp=q=>{const {reportSha256,...b}=q;return {...b,reportSha256:sha(b)}};
const format=(view,previous)=>{
 const q=view.reconciliation;
 a.equal(q.schema,'roundclose/operator-state-report/v2');
 a.equal(q.source,'Stellar Testnet RPC state reconciled with the same ledger header from Horizon');
 for(const flag of ['paymentAuthority','receiptProvenanceVerified','ledgerEntryInclusionProven','maySign','maySend','mayAdvance'])a.equal(q[flag],false);
 a.deepEqual(stamp({...q,schema:previous.schema,source:previous.source}),previous);
 a.deepEqual(verifyReport(q,view),q);
};
test('old exports stay exact and direct Testnet statements rederive every amount under a distinct reader label',()=>{
 const legacy=use(),v=use('stellar-testnet-rpc');
 a.equal(legacy.reconciliation.schema,'roundclose/operator-state-report/v1');
 a.match(legacy.reconciliation.source,/^Gateway/);a.notEqual(v.reconciliation.reportSha256,legacy.reconciliation.reportSha256);
 format(v,legacy.reconciliation);
 a.equal(verifyReport(old,viewFromReport(old)).reportSha256,old.reportSha256);
 a.equal(compareReports(early,old).later.ledger,6490884);
 a.ok(csv(v.reconciliation,v).includes(v.reconciliation.reportSha256));
 a.throws(()=>verifyReport(v.reconciliation,legacy));a.throws(()=>verifyReport(legacy.reconciliation,v));
 a.throws(()=>use('other-reader'));a.throws(()=>use(false));
});
test('a file keeps its source declaration but gives no live authority when compared or used for an award notice',()=>{
 const q=use('stellar-testnet-rpc').reconciliation;
 const file=importedReport(J(q));a.equal(file.recorded,false);a.equal(file.source,'user-supplied-state-report');
 a.equal(file.view.reportReader,'stellar-testnet-rpc');
 const target=createArtifact(q.policy,'retrospective-example');
 const comparison=exportComparison(target,file.view,file.source);
 verifyComparison(comparison,file.view,file.source);
 const notice=buildNotice(file.view,2);
 a.equal(notice.observed.paidStroops,'0');
 a.deepEqual(verifyAgainstReport(notice,q),notice);
 a.throws(()=>verifyAgainstReport(notice,use().reconciliation));
});
test('changing a report label, version or amount alone fails even if the digest is recomputed',()=>{
 const q=use('stellar-testnet-rpc').reconciliation;
 for(const change of [{schema:'roundclose/operator-state-report/v1'},{schema:'roundclose/operator-state-report/v3'},
  {source:old.source},{source:'Independent payment proof'},{maySign:true},{paymentAuthority:true},{liveStateVerified:true},
  {totals:{...q.totals,paidStroops:'0'}}]){
  const file=stamp({...q,...change});
  a.throws(()=>importedReport(J(file)));
  a.throws(()=>verifyReport(file,use('stellar-testnet-rpc')));
 }
});
