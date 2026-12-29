'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {assets,verify} = require('../app/round-sbwd-build.cjs');
const {parseArtifact} = require('../app/organizer-policy-artifact.cjs');
const {compareReports,serialize,verifyExport} = require('../app/operator-state-change.cjs');
const {verifyAgainstReport} = require('../app/recipient-award-notice.cjs');
const {files,doc,html} = assets();
const names = ['after-votes.json','after-awards.json'];
if(doc.closed) names.push('after-close.json');
const reports = names.map(name=>JSON.parse(files.get(name)));
const intent = parseArtifact(files.get('intended-policy.json'));
const page = relative=>fs.readFileSync(path.join(__dirname,'../cloudflare-dist',relative),'utf8');
function refuse(edit) {
  const c = structuredClone({doc,intent,reports});
  edit(c);
  a.throws(()=>verify(c.doc,c.intent,c.reports));
}

test('public-site record keeps each original reference on the same contract in order',()=>{
  const txs = [...html.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([a-f0-9]{64})"/g)];
  a.deepEqual(txs.map(m=>m[1]),doc.receipts.map(x=>x.txHash));
  a.equal(txs.length,doc.closed?7:6);
  a.equal(doc.receipts.slice(0,6).reduce((s,x)=>s+BigInt(x.feeChargedStroops),0n),2204162n);
  a.ok(doc.receipts.slice(2).every(r=>r.feePayer!==intent.policy.sponsor));
  a.equal(doc.receipts[2].feePayer,doc.receipts[5].feePayer);
  a.equal(doc.receipts[5].destination,intent.policy.recipients[1]);
  a.equal(doc.receipts[3].amountStroops,'0');
  a.equal(doc.receipts[4].amountStroops,'0');
  a.equal(html.includes('id="action-7"'),doc.closed);
  a.equal(html.includes('No closing receipt is recorded here.'),!doc.closed);
  a.equal(files.has('after-close.json'),doc.closed);
  if (doc.closed) {
    const close = doc.receipts.at(-1);
    a.ok(close.ledger>intent.policy.claim_end && reports.at(-1).ledger>=close.ledger);
    a.equal(close.destination,intent.policy.sponsor);
    a.equal(close.amountStroops,'2000000');
    a.equal(reports.at(-1).totals.nativeBalanceStroops,'0');
  }
});

test('state differences distinguish a held payment from any later sponsor refund',()=>{
  for(let j=1;j<reports.length;j++) {
    const delta = compareReports(reports[j-1],reports[j]);
    a.deepEqual(verifyExport(serialize(delta),files.get(names[j-1]),files.get(names[j])),delta);
    a.deepEqual(delta.changedRecipientIndices,[j]);
    a.equal(delta.rows[j].delta.paidStroops,j===1?'3000000':'0');
    a.equal(delta.rows[j].delta.sponsorRefundAttributionStroops,j===2?'2000000':'0');
    a.throws(()=>verifyExport(serialize(delta),files.get(names[j]),files.get(names[j-1])));
  }
  for (const row of [0,1,2]) {
    const notice = JSON.parse(files.get('notice-'+(row+1)+'.json'));
    verifyAgainstReport(notice,reports.at(-1));
    a.equal(notice.observed.paidStroops,['4000000','3000000','0'][row]);
    a.equal(notice.observed.refundAttributionStroops,doc.closed&&row===2?'2000000':'0');
    a.deepEqual(notice.provenance.receiptLinks,[]);
    a.throws(()=>verifyAgainstReport(notice,require('../evidence/3gry/after-close.json')));
  }
});

test('mixed rounds, misdirected awards, late votes and unearned closure are refused',()=>{
  for (const f of [
    c=>c.doc.round=require('../evidence/3gry/after-close.json').round,
    c=>c.doc.receipts[5].destination=c.doc.receipts[5].feePayer,
    c=>c.doc.receipts[3].amountStroops='1',
    c=>c.doc.receipts[4].feePayer=c.doc.receipts[3].feePayer,
    c=>c.doc.receipts[4].ledger=c.intent.policy.decision_end+1,
    c=>c.doc.receipts[3].index=1,
    c=>c.doc.receipts[0].txHash=c.doc.receipts[1].txHash,
    c=>c.doc.feeTotalStroops='0', c=>c.doc.closed=!c.doc.closed,
    c=>c.doc.liveStateVerified=true, c=>c.doc.receiptProvenanceVerified=true,
    c=>c.doc.paymentAuthority=true, c=>c.intent.policy.claim_end--,
    c=>c.reports.reverse(), c=>c.reports.pop(),
    c=>c.reports[0]=require('../evidence/3gry/after-awards.json'),
    c=>c.reports.at(-1).rows[2].paidStroops='2000000'
  ]) refuse(f);
  if (doc.closed) {
    refuse(c=>c.doc.receipts[6].destination=c.intent.policy.recipients[2]);
    refuse(c=>c.doc.receipts[6].ledger=c.intent.policy.claim_end);
  }
});

test('static evidence is accessible from the workflow and exposes only the selected public projections',()=>{
  for (const p of ['round/index.html','evidence/index.html']) a.match(page(p),/href="\/evidence\/sbwd\/"/);
  const rendered = page('evidence/sbwd/index.html');
  a.ok(rendered.includes(doc.round));
  a.doesNotMatch(rendered,/<script\b|<iframe\b|<form\b|<input\b/i);
  a.match(rendered,/href="\/compare\/"/);
  a.ok(rendered.includes('/compare/#change-preset-sbwd-awards'));
  if(doc.closed){a.ok(rendered.includes('/compare/#change-preset-sbwd-close'));a.ok(rendered.includes('/policy/#sbwd'));}
  a.ok(page('index.html').includes('<a href="/evidence/sbwd/">Approval · SBWD</a>'));
  a.ok(page('compare/index.html').includes('id="change-preset-sbwd-awards"'));
  a.ok(page('policy/index.html').includes('id="policy-demo-sbwd"'));
  a.match(rendered,/href="\/policy\/#open-plan"/);
  a.deepEqual([...rendered.matchAll(/href="\/reports\/sbwd\/([a-z0-9.-]+)" download/g)].map(m=>m[1]).sort(),[...files.keys()].sort());
  const pins = require('../evidence/sbwd/files.json');
  for (const [name,raw] of files) {
    a.equal(page('reports/sbwd/'+name),raw);
    if (pins[name]) a.equal(createHash('sha256').update(raw).digest('hex'),pins[name]);
    a.doesNotMatch(raw,/rawReceipts|saltHex|signatureXdr|envelopeXdr|signedXdr|transactionMeta|\/Users\/|privateKey|sessionId|localhost|\bS[A-Z2-7]{55}\b/);
  }
});

test('SBWD address checks keep the independently chosen v2 source for every role',()=>{
  const {createSettlementHandoff,importedReport} = require('../app/policy-settlement-handoff.cjs');
  const P = require('../app/organizer-policy-artifact.cjs');
  const p = intent.policy;
  const selections = [['sponsor',null,p.sponsor],
    ...p.reviewers.map((address,i)=>['reviewer',i,address]),
    ...p.recipients.map((address,i)=>['recipient',i,address])];
  for (const name of names) {
    let bytes = files.get(name);
    const independent = importedReport(bytes);
    const desk = createSettlementHandoff({},null,()=>bytes);
    const packet = P.exportComparison(intent,independent.view,independent.source);
    // Portable v1 comparisons omit the view's reader hint. Keep wire bytes stable.
    a.equal(Object.hasOwn(packet.observed,'reportReader'),false);
    a.equal(independent.view.reportReader,'stellar-testnet-rpc');
    for (const [role,index,address] of selections) {
      const input = {artifactRaw:files.get('intended-policy.json'),packetRaw:serialize(packet),
        observationKey:independent.key,selection:{role,index,address,artifactSha256:intent.artifactSha256}};
      const row = desk.review(input), q = independent.view.reconciliation;
      a.equal(row.packetSha256,packet.packetSha256);
      a.equal(row.observation.source,'user-supplied-state-report');
      a.equal(row.observation.reportSha256,q.reportSha256);
      a.ok(Object.values(row.limits).every(value=>value===false));
      if (role==='recipient') {
        a.equal(row.settlement.beneficiary,address);
        a.equal(row.settlement.recordedNoticePath,null);
        const notice = row.settlement.notice;
        a.equal(notice.observed.paidStroops,q.rows[index].paidStroops);
        a.equal(notice.observed.refundAttributionStroops,q.rows[index].sponsorRefundAttributionStroops);
        a.deepEqual(notice.provenance.receiptLinks,[]);
      } else if (role==='reviewer') {
        a.equal(row.settlement.vote,index<2?'approved':'none-observed');
      } else {
        a.equal(row.settlement.returnedToSponsorStroops,q.totals.sponsorRefundStroops);
        a.equal(row.settlement.paidToRecipientsStroops,q.totals.paidStroops);
      }
      const altered = structuredClone(packet);
      altered.observed.reportReader = 'stellar-testnet-rpc';
      a.throws(()=>desk.review({...input,packetRaw:serialize(altered)}));
      bytes = files.get(name===names[0]?names[1]:names[0]);
      a.throws(()=>desk.review(input),/REPORT_FILE_CHANGED/);
      bytes = files.get(name);
      a.throws(()=>desk.review({...input,selection:{...input.selection,address:p.sponsor===address?p.reviewers[0]:p.sponsor}}));
    }
  }
});

test('SBWD comparison links choose the correct dated preset and keep SBR7Q separate',()=>{
  const V=require('../app/operator-state-change-view.cjs');
  const {retainedPair,sbwdPairs}=require('../app/operator-state-change-build.cjs');
  const pair=retainedPair(), examples=sbwdPairs({files,doc});
  a.ok(html.includes('/compare/#change-preset-sbwd-awards'));
  a.equal(examples['sbwd-awards'].earlier.ledger,reports[0].ledger);
  a.equal(examples['sbwd-awards'].later.ledger,reports[1].ledger);
  if(!doc.closed)return;
  a.ok(html.includes('/compare/#change-preset-sbwd-close'));
  a.ok(html.includes('/policy/#sbwd'));
  a.equal(examples['sbwd-close'].later.ledger,reports[2].ledger);
  a.ok(V.page(pair,examples).includes('id="change-preset-sbwd-close"'));
  // Lightweight DOM interface for the preset selection logic, not browser layout.
  const nodes=new Map(), handlers={};
  function element(){
    return {files:[],value:'',hidden:true,attrs:{},handlers:{},textContent:'',innerHTML:'',
      replaceChildren(){this.innerHTML='';},removeAttribute(n){delete this.attrs[n];},
      setAttribute(n,v){this.attrs[n]=v;},addEventListener(k,fn){this.handlers[k]=fn;},
      querySelector(){return {append(){}};},focus(){}};
  }
  const localDoc={getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},
    createElement:element,defaultView:{location:{hash:'#change-preset-sbwd-close'},addEventListener(k,fn){handlers[k]=fn;}}};
  V.mount(localDoc,pair,examples);
  const content=()=>nodes.get('change-results').innerHTML;
  a.match(content(),/SBWD · Awards to close/);
  a.match(content(),/Recipient 3 changed/);
  a.match(content(),/refund rose by 0\.2 test XLM/);
  a.doesNotMatch(content(),/Separate historical receipt|sbr7q-reconciliation/);
  a.match(content(),/\/evidence\/sbwd\/#action-7/);
  a.equal(nodes.get('change-preset-sbwd-close').attrs['aria-pressed'],'true');
  nodes.get('change-preset-sbwd-awards').handlers.click({isTrusted:true});
  a.match(content(),/SBWD · Votes to awards/);
  a.match(content(),/Recipient 2 changed/);
  a.match(content(),/payments rose by 0\.3 test XLM/);
  a.equal(nodes.get('change-preset-sbwd-close').attrs['aria-pressed'],'false');
  a.equal(nodes.get('change-preset-sbwd-awards').attrs['aria-pressed'],'true');
  nodes.get('change-preset-sbr7q').handlers.click({isTrusted:true});
  a.match(content(),/Recorded Testnet example · SBR7Q/);
  a.match(content(),/refund rose by 0\.1 test XLM/);
  a.match(content(),/Separate historical receipt/);
  localDoc.defaultView.location.hash='#change-preset-sbwd-close';
  handlers.hashchange();
  a.match(content(),/refund rose by 0\.2 test XLM/);
});

test('SBWD preset can compare each exact role with the final retained report',()=>{
  if(!doc.closed)return;
  const {createSettlementHandoff}=require('../app/policy-settlement-handoff.cjs');
  const C=require('../app/operator-state-change.cjs');
  const P=require('../app/organizer-policy-artifact.cjs');
  const view=C.viewFromReport(C.parseReport(files.get('after-close.json')));
  const demo=P.createArtifact(view.reconciliation.policy,'retrospective-example');
  const packet=P.exportComparison(demo,view,'retained-provider-observation');
  const desk=createSettlementHandoff({sbwd:view},null);
  const p=demo.policy;
  const selections=[['sponsor',null,p.sponsor],
    ...p.reviewers.map((address,i)=>['reviewer',i,address]),
    ...p.recipients.map((address,i)=>['recipient',i,address])];
  for(const [role,index,address] of selections){
    const r=desk.review({artifactRaw:serialize(demo),packetRaw:serialize(packet),observationKey:'sbwd',
      selection:{role,index,address,artifactSha256:demo.artifactSha256}});
    a.equal(r.observation.source,'retained-provider-observation');
    a.equal(r.observation.reportSha256,view.reconciliation.reportSha256);
    a.ok(Object.values(r.limits).every(value=>value===false));
    if(role==='sponsor') a.equal(r.settlement.returnedToSponsorStroops,'2000000');
    if(role==='recipient'){
      a.equal(r.settlement.recordedNoticePath,null);
      a.equal(r.settlement.notice.observed.paidStroops,['4000000','3000000','0'][index]);
      a.equal(r.settlement.notice.observed.refundAttributionStroops,index===2?'2000000':'0');
    }
  }
});
