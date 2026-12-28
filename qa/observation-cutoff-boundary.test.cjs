'use strict';
// Offline regression only. The receipt prefixes are the original retained
// public records; the boundary snapshots below are synthetic QA fixtures, not
// new observations or proofs of ledger inclusion. No wallet or transport.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {records}=require('../app/recipient-award-build.cjs');
const {inspectDraft}=require('../app/operator-model.cjs');
const {exportPracticeManifest}=require('../app/product-model.cjs');
const {fromManifest}=require('../app/organizer-policy-artifact.cjs');
const {format}=require('../app/product-evidence.cjs');
const {reviewProgress,verifyProgress,pretty}=require('../app/organizer-round-progress.cjs');
const {viewFromReport}=require('../app/operator-state-change.cjs');
const {buildReport,verifyReport,closedLedgerWindows}=require('../app/operator-state-reconciliation.cjs');
const {buildNotice,verifyNotice}=require('../app/recipient-award-notice.cjs');
const {round,receipts,policyDigest}=require('../evidence/sbr7q/index.json');
const [open]=records().map(x=>x.view.reconciliation),p=open.policy;
const H=x=>createHash('sha256').update(x).digest('hex');
const raws=receipts.map(r=>{
 const raw=fs.readFileSync(path.join(__dirname,'..','evidence','sbr7q',r.stage+'.json'),'utf8');
 assert.equal(H(raw),r.receiptSha256);return raw;
});
const fields={title:'Synthetic cutoff fixture (retrospective receipt test)',sponsor:p.sponsor,asset:p.asset,
 reviewer1:p.reviewers[0],reviewer2:p.reviewers[1],reviewer3:p.reviewers[2],
 cap:format(p.recipient_cap),now:'6439008',decision:String(p.decision_end),claim:String(p.claim_end),
 csv:['name,address,amount,lane',...p.recipients.map((g,i)=>['Row '+i,g,format(p.baseline[i]),i===1?'hold':'clear'].join(','))].join('\n')};
const manifestRaw=pretty(exportPracticeManifest({fields,policy:inspectDraft(fields).preview.policy}));
const artifactRaw=pretty(fromManifest(manifestRaw));
const inputs={manifestRaw,artifactRaw,claimModes:['reviewer-a-relay','reviewer-a-relay']};

function boundaryFixture(count,ledger){
 assert.ok([4,5,6].includes(count));
 const approved=count>=5,paid=count>=6?'8000000':'6000000',remaining=String(9000000n-BigInt(paid));
 // The header and time mark a controlled fixture, not an actual provider read.
 const view={...viewFromReport(open),ledger,hash:H('synthetic boundary test '+count+' '+ledger),
  closedAt:'2026-12-26T10:00:00.000Z',funded:true,closed:false,
  state:approved?'Approved':'Pending',paid,refunded:'0',remaining,
  nativeBalance:remaining,nativeSurplus:'0'};
 const s={...open.state,funded:true,closed:false,decision:[view.state],
  approvals:approved?3:1,rejections:0,base_paid:1,tranche_paid:count>=6?2:0,
  total_paid:paid,total_refunded:'0',tranche_expired:false};
 view.reconciliation=buildReport(view,p,s,open.precomputedRejectionBonusStroops);
 return {view,history:{round,reportRaw:pretty(view.reconciliation),rawReceipts:raws.slice(0,count)}};
}
function progress(count,ledger){
 const f=boundaryFixture(count,ledger),out=reviewProgress(inputs,f.history);
 assert.equal(out.plan.policyDigest,policyDigest);
 assert.equal(out.progress.observation.ledger,ledger);
 assert.equal(out.progress.maySign,false);assert.equal(out.progress.maySend,false);
 assert.equal(out.progress.currentEligibilityVerified,false);
 return {...f,...out};
}

function legacyProgress(result){
 const {progress:g,plan}=result,{progressSha256,...body}=g,n=g.receiptCount,s=plan.stages[n];
 const legacyNext={status:n===6?'CLAIM_WINDOW_IN_FILES':'CHECK_CURRENT_STATE',
  step:{ordinal:s.ordinal,stage:s.stage,method:s.method,role:s.role,index:s.index,
   feePayer:s.feePayer,destination:n===1?g.observation.round:s.destination,
   amountStroops:s.amountStroops,asset:s.asset,allowed:s.allowed,conditionalRefund:n===6,
   transferSource:n===1?s.actor:n===2||n===5||n===6?g.observation.round:null}};
 const legacy={...body,next:legacyNext};return pretty({...legacy,progressSha256:H(JSON.stringify(legacy))});
}
function legacyNotice(n,interpretation){
 const {noticeSha256,...body}=n;
 const legacy={...body,observed:{...body.observed,interpretation}};
 return {...legacy,noticeSha256:H(JSON.stringify(legacy))};
}

test('closed-ledger guidance is distinct from inclusive historical eligibility',()=>{
 assert.deepEqual(closedLedgerWindows(p.decision_end-1,p.decision_end,p.claim_end),
  {decisionEnded:false,claimEnded:false,decisionAtCutoff:false,claimAtCutoff:false});
 assert.deepEqual(closedLedgerWindows(p.decision_end,p.decision_end,p.claim_end),
  {decisionEnded:true,claimEnded:false,decisionAtCutoff:true,claimAtCutoff:false});
 assert.deepEqual(closedLedgerWindows(p.claim_end,p.decision_end,p.claim_end),
  {decisionEnded:true,claimEnded:true,decisionAtCutoff:false,claimAtCutoff:true});
 assert.deepEqual(closedLedgerWindows(p.claim_end+1,p.decision_end,p.claim_end),
  {decisionEnded:true,claimEnded:true,decisionAtCutoff:false,claimAtCutoff:false});
 const exact=boundaryFixture(5,p.claim_end).view;
 const after=boundaryFixture(5,p.claim_end+1).view;
 assert.equal(exact.reconciliation.rows[1].observedTrancheEligibleStroops,'2000000');
 assert.equal(after.reconciliation.rows[1].observedTrancheEligibleStroops,'0');
 assert.equal(exact.reconciliation.totals.paidStroops,after.reconciliation.totals.paidStroops);
 assert.equal(exact.reconciliation.totals.remainingCommittedStroops,after.reconciliation.totals.remainingCommittedStroops);
});

test('a new approval or held-claim step is no longer offered at the already closed inclusive cutoff',()=>{
 let x=progress(4,p.decision_end-1);assert.equal(x.progress.next.status,'CHECK_CURRENT_STATE');assert.equal(x.progress.next.step.method,'approve');
 x=progress(4,p.decision_end);assert.deepEqual(x.progress.next,{status:'WINDOW_ENDED_IN_FILES',step:null});
 assert.deepEqual(verifyProgress(legacyProgress(x),inputs,x.history).progress,x.progress);
 assert.deepEqual(progress(4,p.decision_end+1).progress.next,x.progress.next);
 x=progress(5,p.claim_end-1);assert.equal(x.progress.next.step.method,'claim_tranche');
 x=progress(5,p.claim_end);assert.deepEqual(x.progress.next,{status:'WINDOW_ENDED_IN_FILES',step:null});
 assert.deepEqual(verifyProgress(legacyProgress(x),inputs,x.history).progress,x.progress);
 assert.deepEqual(progress(5,p.claim_end+1).progress.next,x.progress.next);
});

test('unclaimed award at last closed claim ledger changes future close guidance, without new refund evidence',()=>{
 let x=progress(6,p.claim_end-1);assert.equal(x.progress.next.status,'CLAIM_WINDOW_IN_FILES');
 x=progress(6,p.claim_end);assert.equal(x.progress.next.status,'RECHECK_UNCLAIMED_BALANCE');
 assert.equal(x.progress.next.step.method,'close');assert.equal(x.progress.next.step.conditionalRefund,true);
 assert.equal(x.progress.observation.refundToSponsorStroops,'0');assert.equal(x.progress.observation.remainingStroops,'1000000');
 assert.deepEqual(verifyProgress(legacyProgress(x),inputs,x.history).progress,x.progress);
 assert.equal(progress(6,p.claim_end+1).progress.next.status,'RECHECK_UNCLAIMED_BALANCE');
});

test('recipient notices distinguish last closed review and claim ledgers without losing v1 historic verification',()=>{
 let {view}=boundaryFixture(4,p.decision_end-1);
 assert.match(buildNotice(view,1).observed.interpretation,/Await the recorded/);
 ({view}=boundaryFixture(4,p.decision_end));
 let n=buildNotice(view,1);assert.match(n.observed.interpretation,/last permitted review ledger has closed/);
 assert.equal(n.observed.eligibleStroops,'0');
 const oldReview=legacyNotice(n,'Await the recorded two-reviewer decision. No held amount was eligible yet.');
 assert.deepEqual(verifyNotice(oldReview,view),oldReview);
 ({view}=boundaryFixture(5,p.claim_end-1));
 assert.match(buildNotice(view,1).observed.interpretation,/At this observation, an amount was eligible/);
 ({view}=boundaryFixture(5,p.claim_end));
 n=buildNotice(view,1);assert.match(n.observed.interpretation,/last permitted claim ledger.*has closed; no new claim/);
 assert.equal(n.observed.eligibleStroops,'2000000');
 const oldClaim=legacyNotice(n,'At this observation, an amount was eligible. Check the current round before relying on it; a fee-paying caller and successful contract call are required.');
 assert.deepEqual(verifyNotice(oldClaim,view),oldClaim);
 assert.equal(verifyNotice(n,view).paymentAuthority,false);
 ({view}=boundaryFixture(5,p.claim_end+1));
 assert.equal(buildNotice(view,1).observed.eligibleStroops,'0');
 assert.match(buildNotice(view,1).observed.interpretation,/claim cutoff had passed/);
});

test('all original 3GRY state-only v1 report bytes and digests remain reproducible',()=>{
 const dir=path.join(__dirname,'..','evidence','3gry'),pins=require('../evidence/3gry/files.json');
 for(const file of ['after-funding.json','after-awards.json','after-close.json']){
  const raw=fs.readFileSync(path.join(dir,file));assert.equal(H(raw),pins[file]);
  const q=JSON.parse(raw),v=viewFromReport(q);
  assert.deepEqual(verifyReport(q,v),q);assert.equal(pretty(q),raw.toString('utf8'));
  assert.equal(q.paymentAuthority,false);
 }
});
