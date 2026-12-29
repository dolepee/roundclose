'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {assets,verify} = require('../app/round-jdbs-build.cjs');
const Policy = require('../app/organizer-policy-artifact.cjs');
const Change = require('../app/operator-state-change.cjs');
const {jdbsPairs} = require('../app/operator-state-change-build.cjs');
const {createSettlementHandoff,importedReport} = require('../app/policy-settlement-handoff.cjs');
const {verifyAgainstReport} = require('../app/recipient-award-notice.cjs');
const {serialize} = Change;
const record = assets();
const {doc,files,view} = record;
const intent = Policy.parseArtifact(files.get('intended-policy.json'));
const reports = [...files].filter(([name])=>name.startsWith('after-')).map(([,s])=>Change.parseReport(s));
const page = key=>fs.readFileSync(path.join(__dirname,'../cloudflare-dist',key),'utf8');
const sha = data=>createHash('sha256').update(data).digest('hex');

test('JDBS kept the signed-action references, two original payments, zero-transfer votes and one bonus distinct',()=>{
  const tx = doc.receipts;
  a.equal(sha(JSON.stringify(tx.slice(0,7))),'f85953377bbc3d33eaabcdf08d85fcb72c1826595f35ceb6e0e307a0eb606aef');
  a.equal(tx.slice(0,7).reduce((v,row)=>v+BigInt(row.feeChargedStroops),0n),3043577n);
  a.deepEqual([tx[4].ledger-tx[2].ledger,tx[4].ledger-tx[3].ledger],[37,20]);
  a.ok(tx.slice(2).every(r=>r.feePayer!==intent.policy.sponsor));
  a.deepEqual(tx.slice(4,6).map(r=>[r.method,r.amountStroops,r.destination]),
    [['reject','0',null],['reject','0',null]]);
  a.deepEqual([reports[4].state.rejections,reports[5].state.rejections],[1,3]);
  a.deepEqual([reports[4].state.decision,reports[5].state.decision],[['Pending'],['Rejected']]);
  const third = tx.filter(r=>r.destination===intent.policy.recipients[2]);
  a.deepEqual(third.map(r=>[r.method,r.amountStroops]),[['claim_base','2000000'],['claim_tranche','2000000']]);
  a.ok(third.every(r=>r.feePayer===intent.policy.reviewers[0]));
  a.ok(!tx.some(r=>r.destination===intent.policy.recipients[1]));
  a.equal(reports[6].ledger,6504802);
  a.deepEqual(reports[6].rows.map(r=>r.paidStroops),['4000000','0','4000000']);
});

test('the recorded cap applies to base plus bonus, the second cap is hypothetical',()=>{
  const {bonuses,alternative}=verify(doc,intent,reports);
  a.deepEqual(bonuses,['1000000','0','2000000']);
  a.deepEqual(alternative,['2000000','0','1000000']);
  a.equal(3n*(BigInt(bonuses[2])-BigInt(alternative[2])),BigInt(intent.policy.baseline[1]));
  a.ok(reports.every(r=>r.policy.recipient_cap==='5000000'));
  a.ok(reports.every(r=>r.rows.every(row=>BigInt(row.paidStroops)<=5000000n)));
  const other = Policy.createArtifact({...intent.policy,recipient_cap:'6000000'},'retrospective-example');
  a.equal(Policy.exportComparison(other,view,'retained-provider-observation').comparison.status,'POLICY_MISMATCH');
  a.match(record.html,/hypothetical calculation/);
  a.match(record.html,/Where the 0.9 test XLM went/);
});

test('eligibility, the second payment to RTIM and any sponsor refund have separate intervals',()=>{
  const pairs=jdbsPairs(record);
  function replay(key) {
    const {earlier,later}=pairs['jdbs-'+key];
    const delta=Change.compareReports(earlier,later);
    a.deepEqual(Change.verifyExport(serialize(delta),serialize(earlier),serialize(later)),delta);
    a.equal(delta.receiptProvenanceVerified,false);
    return delta;
  }
  const votes=replay('votes'),bonus=replay('bonus');
  a.equal(votes.totals.delta.paidStroops,'0');
  a.deepEqual(votes.rows.map(r=>r.delta.observedEligibleStroops),['1000000','0','2000000']);
  a.deepEqual(bonus.changedRecipientIndices,[2]);
  a.equal(bonus.totals.delta.paidStroops,'2000000');
  a.equal(bonus.totals.after.sponsorRefundStroops,'0');
  a.equal(bonus.totals.after.remainingCommittedStroops,'1000000');
  if (doc.closed) {
    const close=replay('close');
    a.deepEqual(close.changedRecipientIndices,[0]);
    a.equal(close.totals.delta.paidStroops,'0');
    a.equal(close.totals.delta.sponsorRefundStroops,'1000000');
    a.equal(close.totals.after.remainingCommittedStroops,'0');
    a.equal(close.rows[0].after.paidStroops,'4000000');
    a.equal(close.rows[0].after.sponsorRefundAttributionStroops,'1000000');
    a.ok(doc.receipts[7].ledger>6508103);
    a.equal(doc.receipts[7].destination,intent.policy.sponsor);
  } else {
    a.ok(!pairs['jdbs-close'] && !files.has('after-close.json'));
    a.doesNotMatch(record.html,/#action-8|#change-preset-jdbs-close/);
    a.match(record.html,/No close or refund is recorded/);
  }
});

test('recorded JDBS roles and notices use the matching report and decline cross-round substitution',()=>{
  const p=intent.policy;
  const artifact=Policy.createArtifact(p,'retrospective-example');
  const packet=Policy.exportComparison(artifact,view,'retained-provider-observation');
  const desk=createSettlementHandoff({jdbs:view});
  for(const [role,index,address] of [['sponsor',null,p.sponsor],...p.reviewers.map((x,i)=>['reviewer',i,x]),
      ...p.recipients.map((x,i)=>['recipient',i,x])]){
    const args={artifactRaw:serialize(artifact),packetRaw:serialize(packet),observationKey:'jdbs',
      selection:{role,index,address,artifactSha256:artifact.artifactSha256}};
    const r=desk.review(args);
    a.equal(r.status,'POLICY_MATCH_FUNDED_OBSERVED');
    a.equal(r.observation.round,doc.round);
    a.equal(r.observation.ledger,reports.at(-1).ledger);
    a.ok(Object.values(r.limits).every(v=>v===false));
    if(role==='reviewer') a.equal(r.settlement.vote,index===2?'none-observed':'rejected');
    if(role==='sponsor') a.equal(r.settlement.returnedToSponsorStroops,doc.closed?'1000000':'0');
    if(role==='recipient'){
      a.equal(r.settlement.recordedNoticePath,null);
      const notice=JSON.parse(files.get('notice-'+(index+1)+'.json'));
      a.deepEqual(r.settlement.notice,notice);
      verifyAgainstReport(notice,reports.at(-1));
      a.deepEqual(notice.provenance.receiptLinks,[]);
      a.equal(notice.observed.paidStroops,['4000000','0','4000000'][index]);
    }
    const sbwd=importedReport(fs.readFileSync(path.join(__dirname,'../evidence/sbwd/after-close.json'),'utf8')).view;
    a.throws(()=>createSettlementHandoff({jdbs:sbwd}).review(args),/RECORDED_INPUT_CHANGED/);
  }
});

test('JDBS refuses the wrong method, payer, beneficiary, cap, evidence order or changed totals',()=>{
  function refuse(change){
    const r=structuredClone({doc,intent,reports});
    change(r);
    a.throws(()=>verify(r.doc,r.intent,r.reports));
  }
  refuse(r=>r.doc.receipts[4].method='approve');
  refuse(r=>r.doc.receipts[5].feePayer=r.doc.receipts[4].feePayer);
  refuse(r=>r.doc.receipts[6].index=0);
  refuse(r=>r.doc.receipts[6].destination=r.intent.policy.reviewers[0]);
  refuse(r=>r.doc.receipts[6].amountStroops='1000000');
  refuse(r=>r.doc.receipts[6].txHash=r.doc.receipts[3].txHash);
  refuse(r=>r.doc.receipts[5].ledger=r.reports[4].ledger);
  refuse(r=>r.doc.feeTotalStroops='0');
  refuse(r=>r.doc.policyDigest='a'.repeat(64));
  refuse(r=>r.doc.liveStateVerified=true);
  refuse(r=>r.intent.policy.recipient_cap='6000000');
  refuse(r=>r.reports[6].rows[2].paidStroops='2000000');
  refuse(r=>r.reports[6]=r.reports[5]);
  refuse(r=>r.doc.closed=!r.doc.closed);
  if(doc.closed) {
    refuse(r=>r.doc.receipts[7].ledger=6508103);
    refuse(r=>r.doc.receipts[7].destination=r.intent.policy.recipients[0]);
  }
});

test('JDBS static proof offers only verified projections, correctly labelled original links and dated comparisons',()=>{
  const html=page('evidence/jdbs/index.html');
  a.doesNotMatch(html,/<script\b|<form\b|<iframe\b|<input\b/);
  for(const route of ['','evidence/','round/','guide/'])a.match(page(route+'index.html'),/href="\/evidence\/jdbs\/"/);
  a.ok(page('policy/index.html').includes('id="policy-demo-jdbs"'));
  a.ok(html.includes('/policy/#jdbs'));
  for(const [key,pair] of Object.entries(jdbsPairs(record))){
    a.ok(html.includes('/compare/#change-preset-'+key));
    a.ok(page('compare/index.html').includes('id="change-preset-'+key+'"'));
    a.ok(html.includes('id="'+pair.evidenceHref.split('#')[1]+'"'));
  }
  const receiptLinks=[...html.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([0-9a-f]{64})"/g)];
  a.deepEqual(receiptLinks.map(x=>x[1]),doc.receipts.map(r=>r.txHash));
  a.deepEqual([...html.matchAll(/download href="\/reports\/jdbs\/([a-z0-9.-]+)"/g)].map(x=>x[1]).sort(),
    [...files.keys()].sort());
  for(const [name,bytes] of files) {
    a.equal(page('reports/jdbs/'+name),bytes);
    a.doesNotMatch(bytes,/rawReceipts|saltHex|envelopeXdr|resultXdr|signatureXdr|\/Users\/|sessionId|privateKey|\bS[A-Z2-7]{55}\b/);
  }
});
