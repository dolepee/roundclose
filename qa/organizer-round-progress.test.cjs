'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {records}=require('../app/recipient-award-build.cjs');
const {inspectDraft}=require('../app/operator-model.cjs');
const {exportPracticeManifest}=require('../app/product-model.cjs');
const {fromManifest}=require('../app/organizer-policy-artifact.cjs');
const {format}=require('../app/product-evidence.cjs');
const {reviewProgress,verifyProgress,pretty}=require('../app/organizer-round-progress.cjs');
const {fromSelection}=require('../app/organizer-round-files.cjs');
const {round,receipts,policyDigest}=require('../evidence/sbr7q/index.json');
const [open,closed,other]=records().map(x=>x.view.reconciliation);
const hash=text=>createHash('sha256').update(text).digest('hex');
const raws=receipts.map(r=>{
 const raw=fs.readFileSync(path.join(__dirname,'..','evidence','sbr7q',r.stage+'.json'),'utf8');
 a.equal(hash(raw),r.receiptSha256);return raw;
});
// Re-enter the published terms solely to test offline reproduction against
// the original receipts. This is not evidence of advance plan approval.
const p=open.policy;
const fields={title:'Retrospective receipt test',sponsor:p.sponsor,asset:p.asset,
 reviewer1:p.reviewers[0],reviewer2:p.reviewers[1],reviewer3:p.reviewers[2],
 cap:format(p.recipient_cap),now:'6439008',decision:String(p.decision_end),claim:String(p.claim_end),
 csv:['name,address,amount,lane',...p.recipients.map((g,i)=>['Row '+i,g,format(p.baseline[i]),i===1?'hold':'clear'].join(','))].join('\n')};
const manifestRaw=pretty(exportPracticeManifest({fields,policy:inspectDraft(fields).preview.policy}));
const artifactRaw=pretty(fromManifest(manifestRaw));
const claimModes=['reviewer-a-relay','reviewer-a-relay'];
const inputs={manifestRaw,artifactRaw,claimModes};
const evidence=(count=7)=>({round,reportRaw:pretty(count===7?closed:open),rawReceipts:raws.slice(0,count)});
function inert(p){
 for(const k of ['mayAdvance','maySign','maySend','mayPrepare','mayQuote','maySimulate','mayDeploy','mayFund',
  'ledgerEntryInclusionProven','receiptProvenanceVerified','currentEligibilityVerified','currentAuthority',
  'ownershipVerified','paymentAuthority','transportEnabled','ACTUAL_ENABLED','retryAllowed','replacementAllowed'])a.equal(p[k],false,k);
 a.ok(Object.isFrozen(p));a.doesNotMatch(pretty(p),/envelopeXdr|resultMetaXdr|signatureHint|walletSession/);
}
test('a plan alone never inherits history even if all terms match a recorded approval',()=>{
 const x=reviewProgress(inputs);
 a.equal(x.plan.policyDigest,policyDigest);
 a.equal(x.progress.receiptCount,0);a.equal(x.progress.round,null);a.equal(x.progress.observation,null);
 a.equal(x.progress.next.step.method,'deploy');a.equal(x.progress.next.step.feePayer,p.sponsor);
 a.equal(x.progress.reportedFeesStroops,null);inert(x.progress);
});
test('six original receipts plus the earlier report describe only a conditional close',()=>{
 const {progress:g}=reviewProgress(inputs,evidence(6));
 a.equal(g.next.status,'CLAIM_WINDOW_IN_FILES');a.equal(g.next.step.method,'close');
 a.equal(g.next.step.feePayer,p.reviewers[0]);a.equal(g.next.step.destination,p.sponsor);
 a.equal(g.next.step.transferSource,round);a.equal(g.next.step.conditionalRefund,true);
 a.equal(g.observation.refundToSponsorStroops,'0');a.equal(g.observation.remainingStroops,'1000000');
 a.equal(g.observation.recipients[2].refundAttributionStroops,'0');
 a.equal(g.receiptStages[5].source,p.reviewers[0]);a.equal(g.receiptStages[5].destination,p.recipients[1]);
 a.deepEqual(g.receiptStages.slice(3,5).map(x=>[x.amountStroops,x.index,x.source]),[['0',0,p.reviewers[0]],['0',1,p.reviewers[1]]]);inert(g);
});
test('only a matching seventh original and separate later state complete the historical trace',()=>{
 const {progress:g}=reviewProgress(inputs,evidence());
 a.equal(g.next.status,'CLOSED_IN_FILES');a.equal(g.next.step,null);
 a.equal(g.receiptCount,7);a.equal(g.reportedFeesStroops,'656879');
 a.equal(g.observation.stateReportSha256,closed.reportSha256);
 a.equal(g.observation.paidStroops,'8000000');a.equal(g.observation.refundToSponsorStroops,'1000000');
 a.equal(g.observation.remainingStroops,'0');a.equal(g.observation.recipients[2].paidStroops,'0');
 a.equal(g.observation.recipients[2].refundAttributionStroops,'1000000');
 a.deepEqual(g.receiptStages.map(x=>x.txHash),receipts.map(x=>x.hash));inert(g);
 const raw=pretty(g);a.deepEqual(verifyProgress(raw,inputs,evidence()).progress,g);
 a.throws(()=>verifyProgress(raw,{...inputs,artifactRaw:artifactRaw+'\n'},evidence()));
 a.throws(()=>verifyProgress(raw,inputs,evidence(6)));
 a.throws(()=>verifyProgress(pretty({...g,maySign:true}),inputs,evidence()));
 a.throws(()=>verifyProgress('{"extra":1,'+raw.slice(1),inputs,evidence()));
});
test('a wrong contract, missing original, changed payer, bad order or conflicting state stops review',()=>{
 const x=evidence();
 for(const change of [{reportRaw:pretty(open)},{reportRaw:pretty(other)},{round:other.round},{reportRaw:pretty({...closed,ledger:1})},
  {rawReceipts:raws.slice(0,-1)},{rawReceipts:[raws[0],...raws.slice(2)]},{rawReceipts:[]},{rawReceipts:[...raws].reverse()},
  {rawReceipts:[...raws.slice(0,6),raws[5]]},{approval:true},{reportRaw:''}]){
  a.throws(()=>reviewProgress(inputs,{...x,...change}));
 }
 a.throws(()=>reviewProgress({...inputs,claimModes:['reviewer-a-relay','recipient']},x));
 const edited=JSON.parse(raws[5]);edited.result.txHash=receipts[4].hash;
 a.throws(()=>reviewProgress(inputs,{...x,rawReceipts:raws.map((r,i)=>i===5?pretty(edited):r)}));
});
const file=raw=>new Blob([raw],{type:'application/json'});
const receiptSet={schema:'roundclose/recorded-receipt-files/v1',network:'Stellar Testnet',round,rawReceipts:raws};
const selection={manifestRaw:null,manifestFile:file(manifestRaw),policyFile:file(artifactRaw),claimModes,
 history:{round,report:file(pretty(closed)),receipts:[file(pretty(receiptSet))]}};
test('one receipt set is equivalent to seven original files, with no raw signed data exported',async()=>{
 const x=await fromSelection(selection);
 const y=await fromSelection({...selection,history:{...selection.history,receipts:raws.map(file)}});
 a.equal(x.policySource,'selected');a.deepEqual(x,y);inert(x.progress);
 a.equal(x.manifestRaw,manifestRaw);a.equal(x.artifactRaw,artifactRaw);
 a.doesNotMatch(pretty(x),/envelopeXdr|resultMetaXdr|signatureHint|rawReceipts/);
 const z=await fromSelection({...selection,policyFile:null,history:null});
 a.equal(z.policySource,'derived');a.equal(z.progress.receiptCount,0);a.equal(z.plan.reviewSha256,x.plan.reviewSha256);
});
test('the file interface rejects malformed inputs, duplicate fields and hidden extras',async()=>{
 const hist=selection.history;
 for(const raw of [pretty({...receiptSet,sign:true}),pretty({...receiptSet,round:other.round}),
  pretty({...receiptSet,network:'Other'}),pretty({...receiptSet,rawReceipts:[...raws,raws[6]]}),
  '{"round":"'+round+'",'+pretty(receiptSet).slice(1),'{}','',pretty({schema:'roundclose/recorded-receipt-files/v1'})]){
  await a.rejects(()=>fromSelection({...selection,history:{...hist,receipts:[file(raw)]}}));
 }
 await a.rejects(()=>fromSelection({...selection,manifestRaw}));
 await a.rejects(()=>fromSelection({...selection,manifestFile:new Blob([Uint8Array.of(254)])}));
 await a.rejects(()=>fromSelection({...selection,policyFile:file('x'.repeat(32769))}));
 await a.rejects(()=>fromSelection({...selection,history:{...hist,report:null}}));
 await a.rejects(()=>fromSelection({...selection,history:{...hist,report:{size:1,arrayBuffer:()=>new ArrayBuffer(2)}}}));
});


// Verify the portable statement against the pre-existing, independent
// historical round. An entered draft alone cannot produce a transaction.
const {readStatement}=require('../app/organizer-round-statement.cjs');
test('a new plan has no statement, signing ability or history',()=>{
 const v=readStatement(inputs);inert(v.progress);a.equal(v.statement,null);
 a.throws(()=>readStatement(inputs,{...evidence(),rawReceipts:[]}));
});
test('a statement reproduces a matched history, keeps the claimant distinct from the payer and excludes names and signatures',async()=>{
 const x=readStatement(inputs,evidence()),y=await fromSelection(selection),s=x.statement;
 a.equal(s,y.statement);inert(y.progress);
 a.ok(s.includes(round)&&s.includes(y.progress.progressSha256)&&s.includes(closed.reportSha256));
 a.equal((s.match(/class="hash"/g)||[]).length,7);
 a.equal((s.match(/voted to approve. No transfer./g)||[]).length,2);
 a.ok(s.includes('0.1 test XLM back to Sponsor')&&s.includes('0.2 test XLM from the pool to Recipient 2'));
 a.doesNotMatch(s,/Retrospective receipt test|Row [012]|envelopeXdr|resultMetaXdr|privateKey|signatureHint|<form|<iframe|src="https?|javascript:/i);
 a.ok(x.progress.receiptStages.every(r=>s.includes(r.txHash)&&s.includes(r.closedAtUtc)));
 a.ok(!s.includes('3GRY'));
});
test('the same intrinsically dated statement refuses a later mismatched state and never assumes a close',()=>{
 const part=evidence(6),s=readStatement(inputs,part).statement;
 a.ok(s.includes('No closing receipt is included.')&&!s.includes('id="step-7"'));
 a.equal((s.match(/class="hash"/g)||[]).length,6);
 a.throws(()=>readStatement(inputs,{...part,reportRaw:pretty(closed)}));
 a.throws(()=>readStatement(inputs,{...part,round:other.round}));
 a.throws(()=>readStatement(inputs,{...part,rawReceipts:[...part.rawReceipts].reverse()}));
});
test('the statement needs no external scripts or styles and authorizes only the packaged constant bytes',()=>{
 const {statement:s}=readStatement(inputs,evidence());
 for(const item of ['style','script']){
  const parts=s.split('<'+item+'>');a.equal(parts.length,2);
  const text=parts[1].split('</'+item+'>')[0];
  a.ok(s.includes(item+"-src 'sha256-"+createHash('sha256').update(text).digest('base64')+"'"));
 }
 for(const name of ['default-src','base-uri','connect-src','object-src','form-action'])a.ok(s.includes(name+" 'none'"));
});
