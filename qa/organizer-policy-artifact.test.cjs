'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),A=require('../app/organizer-policy-artifact.cjs'),V=require('../app/organizer-policy-view.cjs'),M=require('../app/product-model.cjs'),R=require('../app/public-native-round-readonly.cjs');
function fixture(path){const f=JSON.parse(fs.readFileSync(path));return R.project({round:f.round,batchRaw:JSON.stringify(f.batch),horizonRaw:JSON.stringify(f.horizon),checkpointRaw:JSON.stringify(f.checkpoint),clock:f.clock,includeReport:true});}
const approval=fixture('evidence/sbr7q/final-state-derived.json'),timeout=fixture('qa/timeout-operator-state-observed.json'),source='retained-provider-observation';
const units=n=>String(BigInt(n)*10000000n);
test('independent cap benchmark and accounting branches',()=>{const a=V.example();assert.equal(a.branches.pool,units(1100));assert.equal(a.branches.clearBeforeDecision,units(980));assert.deepEqual(a.branches.rows.map(r=>r.rejectionBonus),[20,60,40,0].map(units));assert.deepEqual(a.branches.rows.map(r=>r.rejection),[500,360,240,0].map(units));assert.equal(a.branches.rows[0].rejectionHeadroom,'0');for(const [branch,paid,refund] of [['approval',900,200],['rejection',860,240],['timeout',780,320]]){const aB=BigInt(a.branches.rows[0][branch])+BigInt(a.branches.rows[1][branch])+(branch==='approval'?BigInt(a.branches.rows[3][branch]):0n);assert.equal(String(aB),units(paid));assert.equal(String(BigInt(a.branches.pool)-aB),units(refund));}});
test('manifest conversion, artifact portable deterministic and draft-only',()=>{const manifest=M.exportPracticeManifest(M.buildDraft());const a=A.fromManifest(JSON.stringify(manifest));assert.equal(a.scope,A.SCOPE);assert.equal(a.origin,'practice-manifest');assert.deepEqual(A.parseArtifact(JSON.stringify(a,null,2)),a);assert.equal(A.fromManifest(JSON.stringify(manifest)).artifactSha256,a.artifactSha256);});
test('two actual archived observations independently match exact policy and accounting',()=>{for(const [view,expected] of [[approval,['8000000','1000000','0']],[timeout,['6000000','3000000','0']]]){const a=A.createArtifact(view.reconciliation.policy,'retrospective-example'),p=A.exportComparison(a,view,source);assert.equal(p.comparison.status,'POLICY_MATCH_FUNDED_OBSERVED');const t=p.comparison.observedState.totals;assert.deepEqual([t.paidStroops,t.sponsorRefundStroops,t.remainingCommittedStroops],expected);assert.deepEqual(A.verifyComparison(JSON.parse(JSON.stringify(p)),view,source),p);assert.equal(p.comparison.receiptProvenanceVerified,false);assert.equal(p.comparison.paymentAuthority,false);}});
test('policy equality does not accidentally join separate round; amount/cutoff mismatch localizes and accounting is withheld',()=>{const a=A.createArtifact(approval.reconciliation.policy,'retrospective-example');const p=A.compareArtifact(a,timeout,source);assert.equal(p.status,'POLICY_MISMATCH');assert.ok(p.policyDiffs.length>0);assert.equal(p.matchedAccounting,null);const changed=A.createArtifact({...a.policy,baseline:a.policy.baseline.map((v,i)=>i? v:String(BigInt(v)-1n)),claim_end:a.policy.claim_end+1},'practice-manifest');const c=A.compareArtifact(changed,approval,source);assert.equal(c.status,'POLICY_MISMATCH');assert.ok(c.policyDiffs.some(d=>d.field==='claim_end'));assert.ok(c.rows.some(r=>!r.match));});
test('portable packet is independently reproducible only with matching observation',()=>{const a=A.createArtifact(approval.reconciliation.policy,'retrospective-example'),p=A.exportComparison(a,approval,source);assert.throws(()=>A.verifyComparison(p,timeout,source));assert.throws(()=>A.verifyComparison(p,approval,'browser-local-saved-observation'));});

const {StrKey}=require('@stellar/stellar-sdk');
const {createHash}=require('node:crypto');
const publicId=i=>StrKey.encodeEd25519PublicKey(createHash('sha256').update('policy roster test '+i).digest());
function roster(n,held){
 const p=V.example().policy;
 return A.createArtifact({...p,recipients:Array.from({length:n},(_,i)=>publicId(i)),
  baseline:Array(n).fill('1'),recipient_cap:'2',dispute:held},'fictional-example');
}
test('address matching uses the validated policy, every roster size, exact slot and all conditional totals',()=>{
 for(let n=2;n<=16;n++){
  const a=roster(n,n===2?0:n-1),raw=JSON.stringify(a),p=a.policy;
  const lookup=address=>A.checkRole(raw,address);
  const check=(x,role,index)=>{
   assert.deepEqual([x.role,x.index,x.scope,x.artifactSha256],[role,index,'address-match-only',a.artifactSha256]);
   assert.ok(Object.isFrozen(x));
   for(const k of ['ownershipVerified','currentEligibilityVerified','receiptProvenanceVerified','paymentAuthority','mayAdvance','maySign','maySend'])assert.equal(x[k],false,k);
   if(role!=='recipient')assert.equal(x.award,null);
  };
  check(lookup(p.sponsor),'sponsor',null);
  p.reviewers.forEach((who,i)=>check(lookup(who),'reviewer',i));
  check(lookup(publicId(77)),'outsider',null);
  p.recipients.forEach((who,i)=>{
   const x=lookup(who);check(x,'recipient',i);
   assert.deepEqual(x.award,a.branches.rows[i]);
   const r=x.award;
   assert.ok(Object.isFrozen(r));
   assert.deepEqual([r.beforeDecision,r.approval,r.rejection,r.timeout],
    i===p.dispute?['0','1','0','0']:['1','1',i===0||n===2?'2':'1','1']);
  });
 }
});
test('cap, immutable order and exact integer units carry over when the same address changes role',()=>{
 const a=V.example(),p=a.policy,addr=p.recipients[0],x=A.checkRole(JSON.stringify(a),addr);
 assert.equal(x.award.rejection,units(500));
 assert.equal(x.award.rejectionBonus,units(20));
 const base=roster(2,0).policy;
 const changed=A.createArtifact({...base,sponsor:addr,baseline:['1','9007199254740993'],recipient_cap:'9007199254740994'},'practice-manifest');
 const y=A.checkRole(JSON.stringify(changed),addr);
 assert.equal(y.role,'sponsor');assert.equal(y.award,null);
 assert.notEqual(x.artifactSha256,y.artifactSha256);
 assert.equal(A.checkRole(JSON.stringify(changed),base.recipients[1]).award.rejection,'9007199254740994');
 const arbitrary=M.exportPracticeManifest(M.buildDraft()),b=A.fromManifest(JSON.stringify(arbitrary));
 assert.notEqual(b.policy.asset,A.NATIVE);
 assert.equal(A.checkRole(JSON.stringify(b),b.policy.recipients[0]).award.base,b.policy.baseline[0]);
});
test('a malformed G address is different from an outsider and an unvalidated policy cannot be looked up',()=>{
 const a=V.example(),raw=JSON.stringify(a),s=a.policy.sponsor;
 const corrupted=s.slice(0,-1)+(s.endsWith('A')?'B':'A');
 for(const invalid of [undefined,null,1,{},'',s.slice(1),s+' ',s+'\n',' '+s,s.toLowerCase(),s+s,corrupted,a.policy.asset]){
  assert.throws(()=>A.checkRole(raw,invalid),/valid 56-character public G address/);
 }
 const tampered=structuredClone(a);
 tampered.branches.rows[0].rejection='1';
 for(const bad of [JSON.stringify(tampered),JSON.stringify(a.policy),raw.replace(s,a.policy.reviewers[0]),
  raw.replace('{"schema":','{"schema":"extra","schema":'),raw.replace(a.artifactSha256,'0'.repeat(64))]){
  assert.throws(()=>A.checkRole(bad,s));
 }
});

// Compare a checked address with an independently selected historical record.
// Each call takes the original match fields, never a recalculated selection digest.
const {createSettlementHandoff}=require('../app/policy-settlement-handoff.cjs');
const Register=require('../app/operator-state-register.cjs');
const retained=Object.freeze({approved:approval,timeout});
const desk=createSettlementHandoff(retained);
const intent=v=>A.createArtifact(v.reconciliation.policy,'retrospective-example');
const position=(a,address)=>{
 const m=A.checkRole(JSON.stringify(a),address);
 return {role:m.role,index:m.index,artifactSha256:m.artifactSha256,address};
};
function handoff(a,view,key,selection){
 return {artifactRaw:JSON.stringify(a),packetRaw:JSON.stringify(A.exportComparison(a,view,
  key.startsWith('saved:')?'browser-local-saved-observation':source)),observationKey:key,selection};
}
test('a matching plan gives each address only its selected historical role',()=>{
 for(const [key,v] of Object.entries(retained)){
  const a=intent(v),p=a.policy,report=v.reconciliation;
  for(const address of [p.sponsor,...p.reviewers,...p.recipients]){
   const pick=position(a,address);
   const r=desk.review(handoff(a,v,key,pick));
   assert.deepEqual(r.selection,pick);
   assert.equal(r.observation.reportSha256,report.reportSha256);
   assert.equal(r.observation.ledger,v.ledger);
   assert.ok(Object.values(r.limits).every(x=>x===false));
   assert.ok(Object.isFrozen(r.settlement));
   const item=r.settlement;
   if(pick.role==='sponsor'){
    assert.equal(item.paidToRecipientsStroops,report.totals.paidStroops);
    assert.equal(item.returnedToSponsorStroops,report.totals.sponsorRefundStroops);
    assert.equal(item.remainingStroops,'0');
   }else if(pick.role==='reviewer'){
    assert.equal(item.vote,key==='approved'&&pick.index<2?'approved':'none-observed');
    assert.equal(item.decision,report.state.decision[0]);
    assert.equal(item.notice,undefined);
   }else{
    const row=report.rows[pick.index];
    assert.equal(item.beneficiary,address);
    assert.equal(item.notice.observed.paidStroops,row.paidStroops);
    assert.equal(item.notice.observed.refundAttributionStroops,row.sponsorRefundAttributionStroops);
    assert.deepEqual(item.notice.provenance.receiptLinks,[]);
    assert.equal(item.recordedNoticePath,'/award/'+v.round+'/'+v.ledger+'/'+(pick.index+1)+'/');
   }
  }
 }
});
test('the unclaimed row is attributed to the sponsor and cannot be relabelled as a payout',()=>{
 const a=intent(approval),s=position(a,a.policy.recipients[2]),q=handoff(a,approval,'approved',s);
 const r=desk.review(q).settlement.notice.observed;
 assert.equal(r.paidStroops,'0');
 assert.equal(r.refundAttributionStroops,'1000000');
 assert.equal(r.eligibleStroops,'0');
 const altered=JSON.parse(q.packetRaw);
 altered.comparison.matchedAccounting[2].paid='1000000';
 assert.throws(()=>desk.review({...q,packetRaw:JSON.stringify(altered)}));
 assert.throws(()=>desk.review({...q,selection:{...s,address:a.policy.reviewers[0]}}));
 assert.throws(()=>desk.review({...q,selection:{...s,index:0}}));
 assert.throws(()=>desk.review({...q,selection:{...s,paymentAuthority:true}}));
 assert.throws(()=>desk.review({...q,selection:position(a,publicId(98))}));
});
test('a prior role cannot follow an edited plan, another record or a reordered roster',()=>{
 const a=intent(approval),s=position(a,a.policy.recipients[0]);
 const b=A.createArtifact({...a.policy,recipients:[...a.policy.recipients].reverse(),
  baseline:[...a.policy.baseline].reverse()},'practice-manifest');
 assert.throws(()=>desk.review(handoff(b,approval,'approved',s)),/SELECTION_CHANGED/);
 const current=position(b,s.address);assert.equal(current.index,2);
 const gap=desk.review(handoff(b,approval,'approved',current));
 assert.equal(gap.status,'POLICY_MISMATCH');assert.equal(gap.settlement,null);
 const q=handoff(a,approval,'approved',s);
 assert.throws(()=>desk.review({...q,observationKey:'timeout'}));
 assert.throws(()=>desk.review({...q,packetRaw:handoff(b,approval,'approved',current).packetRaw}));
});
test('a saved round stays historical and requires the same currently selected local record',()=>{
 const open=fixture('qa/sbr7q-state-observed-derived.json');
 let data=null;
 const storage={getItem:k=>k===Register.KEY?data:null,setItem(k,v){assert.equal(k,Register.KEY);data=v;}};
 const history=createSettlementHandoff(retained,storage),a=intent(approval),key='saved:'+open.round;
 const who=position(a,a.policy.recipients[2]);
 Register.save(storage,open);
 const before=handoff(a,open,key,who);
 assert.equal(history.review(before).settlement.notice.observed.eligibleStroops,'1000000');
 Register.save(storage,approval);
 assert.throws(()=>history.review(before));
 const after=handoff(a,approval,key,who);
 const r=history.review(after);
 assert.equal(r.settlement.recordedNoticePath,null);
 assert.equal(r.settlement.notice.observed.paidStroops,'0');
 assert.equal(r.settlement.notice.observed.refundAttributionStroops,'1000000');
 data=null;
 assert.throws(()=>history.review(after),/SAVED_OBSERVATION_MISSING/);
 data='{';
 assert.throws(()=>history.review(after),/SAVED_OBSERVATION_INVALID/);
});

// A report and an intended policy have different roles. The comparison file
// must never supply a missing report or select a receipt by itself.
const {importedReport}=require('../app/policy-settlement-handoff.cjs');
const reportFile=(bytes,size=bytes.length)=>({size,arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
const selectedFromFile=(a,file,address)=>({
 artifactRaw:JSON.stringify(a),packetRaw:JSON.stringify(A.exportComparison(a,file.view,file.source)),
 observationKey:file.key,selection:position(a,address)
});
test('a report opened on another device stays file-supplied even for an exact recorded observation',async()=>{
 for(const original of [approval,timeout]){
  const raw=JSON.stringify(original.reconciliation,null,2).replace(/\n/g,'\r\n')+'\r\n';
  const file=await V.readReportFile(reportFile(Buffer.from(raw)));
  assert.equal(file.raw,raw);
  assert.equal(file.source,'user-supplied-state-report');
  assert.equal(file.recorded,false);
  assert.equal(file.key,'file:'+original.reconciliation.reportSha256);
  const d=createSettlementHandoff(retained,null,()=>raw),a=intent(original),p=a.policy;
  for(const user of [p.sponsor,...p.reviewers,...p.recipients]){
   const args=selectedFromFile(a,file,user),x=d.review(args);
   assert.equal(x.observation.source,file.source);
   assert.equal(x.observation.round,original.round);
   assert.equal(x.observation.ledger,original.ledger);
   assert.ok(Object.values(x.limits).every(v=>v===false));
   assert.equal(x.selection.address,user);
   assert.ok(Object.isFrozen(x.settlement));
   if(x.selection.role==='recipient'){
    assert.equal(x.settlement.recordedNoticePath,null);
    assert.deepEqual(x.settlement.notice.provenance.receiptLinks,[]);
    const r=original.reconciliation.rows[x.selection.index];
    assert.equal(x.settlement.notice.observed.paidStroops,r.paidStroops);
    assert.equal(x.settlement.notice.observed.refundAttributionStroops,r.sponsorRefundAttributionStroops);
   }
  }
 }
});
test('an independently selected report and its exact source are required on every read',()=>{
 const a=intent(approval),raw=JSON.stringify(approval.reconciliation),f=importedReport(raw);
 let current=raw;
 const local=createSettlementHandoff(retained,null,()=>current);
 const args=selectedFromFile(a,f,a.policy.recipients[2]);
 assert.equal(local.review(args).settlement.notice.observed.paidStroops,'0');
 assert.throws(()=>desk.review(args));
 assert.throws(()=>local.review({...args,observationKey:'approved'}));
 for(const source of ['browser-local-saved-observation','retained-provider-observation']){
  const packetRaw=JSON.stringify(A.exportComparison(a,f.view,source));
  assert.throws(()=>local.review({...args,packetRaw}));
 }
 for(const changed of [null,'',args.packetRaw,JSON.stringify(timeout.reconciliation)]){
  current=changed;
  assert.throws(()=>local.review(args));
 }
 const wrong=intent(timeout);
 current=raw;
 const mismatch=local.review(selectedFromFile(wrong,f,wrong.policy.sponsor));
 assert.equal(mismatch.status,'POLICY_MISMATCH');assert.equal(mismatch.settlement,null);
});
test('truncated, oversized and malformed files or ambiguous accounting never become observations',async()=>{
 const q=approval.reconciliation,raw=JSON.stringify(q),b=Buffer.from(raw);
 const invalid=[Buffer.from([0x80]),Buffer.from(raw.slice(0,-1)),Buffer.from('{"schema":"x",'+raw.slice(1)),
  Buffer.from(JSON.stringify({...q,maySend:true})),Buffer.from(JSON.stringify({...q,round:q.policy.asset})),
  Buffer.from(JSON.stringify({...q,rows:q.rows.slice(1)})),Buffer.from(JSON.stringify({...q,receiptLinks:[]})),
  Buffer.from(JSON.stringify({...q,totals:{...q.totals,paidStroops:'0'}})),Buffer.from(JSON.stringify(intent(approval)))];
 for(const x of invalid)await assert.rejects(V.readReportFile(reportFile(x)));
 await assert.rejects(V.readReportFile(reportFile(b,b.length+1)));
 for(const size of [0,-1,NaN,131073]){
  let read=false;
  await assert.rejects(V.readReportFile({size,arrayBuffer:async()=>{read=true}}));assert.equal(read,false);
 }
});
