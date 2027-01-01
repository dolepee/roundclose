'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {assets,verify} = require('../app/round-o3e3-build.cjs');
const {o3e3Pairs} = require('../app/operator-state-change-build.cjs');
const Change = require('../app/operator-state-change.cjs');
const Policy = require('../app/organizer-policy-artifact.cjs');
const {createSettlementHandoff} = require('../app/policy-settlement-handoff.cjs');
const {verifyAgainstReport} = require('../app/recipient-award-notice.cjs');
const record = assets(), {doc,view,files} = record;
const intent = Policy.parseArtifact(files.get('intended-policy.json'));
const reports = [...files].filter(([name])=>name.startsWith('after-')).map(([,raw])=>Change.parseReport(raw));
const site = key=>fs.readFileSync(path.join(__dirname,'../cloudflare-dist',key),'utf8');

test('O3E3 ties before both clear transfers and only changes eligibility at C’s rejection',()=>{
  const tx=doc.receipts;
  a.deepEqual(tx.slice(2,7).map(x=>x.method),['approve','reject','claim_base','claim_base','reject']);
  a.deepEqual(tx.slice(2,7).map(x=>x.amountStroops),['0','0','4000000','2000000','0']);
  a.deepEqual(tx.slice(2,7).map(x=>x.feePayer.slice(-4)),['X3YH','5MLN','X3YH','X3YH','66OM']);
  a.deepEqual(tx.slice(4,9).map(x=>x.destination?.slice(-4)??null),['DJBF','RTIM',null,'DJBF','RTIM']);
  a.equal(tx[6].ledger,6513025);
  a.deepEqual(reports.slice(3,7).map(x=>[x.state.approvals,x.state.rejections,x.state.decision[0]]),
    [[1,2,'Pending'],[1,2,'Pending'],[1,2,'Pending'],[1,6,'Rejected']]);
  const pairs=o3e3Pairs(record);
  a.deepEqual(Object.keys(pairs),['o3e3-split','o3e3-vote','o3e3-bonuses']);
  for(const [stage,expected] of [['split',['6000000','-6000000','-6000000']],['vote',['0','0','3000000']],
      ['bonuses',['3000000','-3000000','-3000000']]]){
    const {earlier,later}=pairs['o3e3-'+stage];
    const c=Change.compareReports(earlier,later);
    const delta=c.totals.delta;
    a.deepEqual([delta.paidStroops,delta.remainingCommittedStroops,delta.observedEligibleStroops],expected);
    a.equal(delta.sponsorRefundStroops,'0');
    a.deepEqual(Change.verifyExport(Change.serialize(c),Change.serialize(earlier),Change.serialize(later)),c);
    a.throws(()=>Change.verifyExport(Change.serialize(c),Change.serialize(later),Change.serialize(earlier)));
  }
});

test('O3E3 distinguishes full payment from a separate close and accounts for fees outside principal',()=>{
  a.equal(doc.receipts.length,doc.closed?10:9);
  a.equal(doc.receipts.slice(0,9).reduce((n,x)=>n+BigInt(x.feeChargedStroops),0n),2892486n);
  a.equal(BigInt(doc.feeTotalStroops),2892486n+BigInt(doc.receipts[9]?.feeChargedStroops??'0'));
  for(const q of reports.slice(8)){
    a.deepEqual(q.rows.map(r=>r.paidStroops),['5000000','0','4000000']);
    a.equal(q.totals.paidStroops,'9000000');
    a.equal(q.totals.sponsorRefundStroops,'0');
    a.equal(q.totals.nativeBalanceStroops,'0');
    a.equal(q.totals.remainingCommittedStroops,'0');
  }
  a.equal(reports[8].state.closed,false);
  a.equal(files.has('after-close.json'),doc.closed);
  a.equal(record.html.includes('id="action-10"'),doc.closed);
  if(doc.closed){
    const last=doc.receipts[9];
    a.ok(last.ledger>6516348);
    a.deepEqual([last.method,last.destination,last.amountStroops,last.feePayer.slice(-4)],['close',null,'0','X3YH']);
    a.match(record.html,/closing call moved no funds/);
    a.doesNotMatch(record.html,/round is still open/);
  }else{
    a.match(record.html,/round is still open/);
    a.doesNotMatch(record.html,/A closed the round|after-close\.json/);
  }
});

test('O3E3 refuses changed payer, vote, recipient, timing, report, cap, fee or close',()=>{
  const refuse = change=>{
    const r=structuredClone({doc,intent,reports});
    change(r);
    a.throws(()=>verify(r.doc,r.intent,r.reports));
  };
  refuse(r=>r.doc.receipts[6].method='approve');
  refuse(r=>r.doc.receipts[6].index=1);
  refuse(r=>r.doc.receipts[6].feePayer=r.intent.policy.reviewers[0]);
  refuse(r=>r.doc.receipts[4].destination=r.intent.policy.reviewers[0]);
  refuse(r=>r.doc.receipts[7].amountStroops='2000000');
  refuse(r=>r.doc.receipts[8].txHash=r.doc.receipts[7].txHash);
  refuse(r=>r.doc.receipts[6].ledger=r.reports[5].ledger);
  refuse(r=>r.doc.receipts[4].applicationOrder=0);
  refuse(r=>r.doc.feeTotalStroops='0');
  refuse(r=>r.doc.policyDigest='0'.repeat(64));
  refuse(r=>r.doc.receiptProvenanceVerified=true);
  refuse(r=>r.intent.policy.recipient_cap='6000000');
  refuse(r=>r.reports[4]=r.reports[3]);
  refuse(r=>r.reports[5].state.rejections=6);
  refuse(r=>r.reports[6].rows[2].paidStroops='4000000');
  refuse(r=>r.reports.pop());
  refuse(r=>r.doc.closed=!r.doc.closed);
  if(doc.closed) {
    refuse(r=>r.doc.receipts[9].ledger=6516348);
    refuse(r=>r.doc.receipts[9].destination=r.intent.policy.sponsor);
  }
});

test('O3E3 matches all seven roles and keeps state-only notices separate from transaction evidence',()=>{
  const p=intent.policy,artifact=Policy.createArtifact(p,'retrospective-example');
  const packet=Policy.exportComparison(artifact,view,'retained-provider-observation');
  const desk=createSettlementHandoff({o3e3:view});
  const other=createSettlementHandoff({o3e3:require('../app/round-jdbs-build.cjs').assets().view});
  for(const [role,index,address] of [['sponsor',null,p.sponsor],...p.reviewers.map((x,i)=>['reviewer',i,x]),
      ...p.recipients.map((x,i)=>['recipient',i,x])]){
    const args={artifactRaw:Change.serialize(artifact),packetRaw:Change.serialize(packet),observationKey:'o3e3',
      selection:{role,index,address,artifactSha256:artifact.artifactSha256}};
    const r=desk.review(args);
    a.equal(r.status,'POLICY_MATCH_FUNDED_OBSERVED');
    a.equal(r.observation.round,doc.round);
    a.equal(r.observation.ledger,reports.at(-1).ledger);
    a.ok(Object.values(r.limits).every(v=>v===false));
    if(role==='reviewer')a.equal(r.settlement.vote,index===0?'approved':'rejected');
    if(role==='sponsor')a.equal(r.settlement.returnedToSponsorStroops,'0');
    if(role==='recipient'){
      const notice=JSON.parse(files.get('notice-'+(index+1)+'.json'));
      a.deepEqual(r.settlement.notice,notice);
      verifyAgainstReport(notice,reports.at(-1));
      a.deepEqual(notice.provenance.receiptLinks,[]);
      a.equal(notice.observed.paidStroops,['5000000','0','4000000'][index]);
    }
    a.throws(()=>other.review(args),/RECORDED_INPUT_CHANGED/);
  }
});

test('O3E3 is accessible from the main product and links all exact public records without an active wallet',()=>{
  const html=site('evidence/o3e3/index.html');
  const finalClaim=doc.receipts.findLast(t=>t.method==='claim_tranche');
  const cutoff=reports.at(-1).policy.claim_end,close=doc.receipts.at(-1);
  a.ok(finalClaim.ledger<cutoff&&cutoff<close.ledger);
  a.ok(html.includes('final claim was at ledger '+finalClaim.ledger.toLocaleString('en-US')));
  a.ok(html.includes('claim cutoff at ledger '+cutoff.toLocaleString('en-US')));
  a.ok(html.includes('closed the round at ledger '+close.ledger.toLocaleString('en-US')));
  a.doesNotMatch(html,/last claim ledger/i);
  a.doesNotMatch(html,/<script\b|<form\b|<iframe\b|<input\b|external reviewer|independent people/i);
  a.match(html,/One operator/);
  for(const route of ['','evidence/','round/','guide/'])a.ok(site(route+'index.html').includes('href="/evidence/o3e3/"'));
  for(const route of ['inspect','award'])a.ok(site(route+'/index.html').includes('href="/evidence/o3e3/#awards"'));
  for(const tx of doc.receipts){
    const base='https://horizon-testnet.stellar.org/transactions/'+tx.txHash;
    a.ok(html.includes('href="'+base+'"'));
    a.ok(html.includes('href="'+base+(tx.amountStroops==='0'?'/operations':'/effects')+'"'));
  }
  for(const k of Object.keys(o3e3Pairs(record))){
    a.ok(html.includes('/compare/#change-preset-'+k+'"'));
    a.ok(site('compare/index.html').includes('id="change-preset-'+k+'"'));
  }
  a.ok(site('policy/index.html').includes('id="policy-demo-o3e3"'));
  for(const [name,bytes] of files){
    a.ok(html.includes('href="/reports/o3e3/'+name+'" download'),name);
    a.equal(site('reports/o3e3/'+name),bytes);
    a.doesNotMatch(bytes,/"[^"]*(?:signature|envelopeXdr|resultMetaXdr|rawReceipts|authorizationHeaders)[^"]*"\s*:/i);
    a.doesNotMatch(bytes,/\bS[A-Z2-7]{55}\b|[A-Za-z0-9+/]{150,}|\/Users\//);
  }
});
