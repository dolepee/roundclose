'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {assets,verify}=require('../app/round-3gry-build.cjs');
const {checkFiles}=require('../app/round-file-check.cjs');
const {importedReport}=require('../app/policy-settlement-handoff.cjs');
const P=require('../app/organizer-policy-artifact.cjs');
const {files,doc,html}=assets(),round=doc.round;
const policy=files.get('intended-policy.json'),packet=files.get('comparison.json');
const last=files.get(doc.closed?'after-close.json':'after-awards.json');
const observation=raw=>importedReport(raw).view;
const [first,awards,latest]=[files.get('after-funding.json'),files.get('after-awards.json'),last].map(observation);
const changed=fn=>{const copy=structuredClone(doc);fn(copy);a.throws(()=>verify(copy,P.parseArtifact(policy),first,awards,latest));};
test('3GRY has a distinct record with one official link per original and exact retained reports',()=>{
 const receipts=[...html.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([a-f0-9]{64})"/g)].map(v=>v[1]);
 a.deepEqual(receipts,doc.receipts.map(x=>x.txHash));
 a.equal(receipts.length,doc.closed?7:6);
 a.equal(html.includes('id="original-7"'),doc.closed);
 a.equal(files.has('after-close.json'),doc.closed);
 a.equal(html.includes('No closing receipt is recorded here.'),!doc.closed);
 for(const i of [1,2,3]){
  const notice=JSON.parse(files.get('notice-'+i+'.json'));
  a.equal(notice.observed.paidStroops,['4000000','3000000','0'][i-1]);
  a.equal(notice.observed.refundAttributionStroops,i===3&&doc.closed?'2000000':'0');
  a.deepEqual(notice.provenance.receiptLinks,[]);
 }
});
test('fee payer cannot become beneficiary and each distinct vote moves zero',()=>{
 changed(x=>x.receipts[5].destination=x.receipts[5].feePayer);
 changed(x=>x.receipts[3].amountStroops='1');
 changed(x=>x.receipts[4].feePayer=x.receipts[3].feePayer);
 changed(x=>x.receipts[2].ledger++);
 changed(x=>x.receipts[2].txHash=x.receipts[1].txHash);
 changed(x=>x.receipts[1].destination=x.receipts[0].feePayer);
 changed(x=>x.receipts[5].laterStateSha256='0'.repeat(64));
 changed(x=>x.feeTotalStroops='0');
 changed(x=>x.closed=!x.closed);
 if(doc.closed){
  changed(x=>x.receipts[6].destination=x.receipts[5].destination);
  changed(x=>x.receipts[6].ledger=6490844);
 }
});
test('a browser download must reproduce from the exact intended policy, separate report and chosen round',()=>{
 const v=checkFiles(round,policy,last,packet);
 a.equal(v.comparisonReproduced,true);a.equal(v.policyStatus,'POLICY_MATCH_FUNDED_OBSERVED');a.equal(v.ledger,latest.ledger);
 for(const k of ['receiptProvenanceVerified','ledgerEntryInclusionProven','paymentAuthority','ownershipVerified','currentStateVerified'])a.equal(v[k],false);
 a.throws(()=>checkFiles(first.reconciliation.policy.asset,policy,last,packet));
 a.throws(()=>checkFiles(round,policy,files.get('after-funding.json'),packet));
 a.throws(()=>checkFiles(round,policy,packet,packet));
 a.throws(()=>checkFiles(round,policy,last,'{"extra":1,'+packet.trim().slice(1)));
 const item=JSON.parse(packet);item.comparison.receiptProvenanceVerified=true;
 a.throws(()=>checkFiles(round,policy,last,JSON.stringify(item)));
 const other=P.createArtifact(first.reconciliation.policy,'retrospective-example');
 a.throws(()=>checkFiles(round,JSON.stringify(other),last,packet));
});
test('the static assets and the report links are generated from the same pinned record',()=>{
 const root=path.resolve(__dirname,'../cloudflare-dist');
 a.ok(fs.readFileSync(path.join(root,'evidence/index.html'),'utf8').includes('href="/evidence/3gry/"'));
 for(const [file,data] of files)a.equal(fs.readFileSync(path.join(root,'reports/3gry',file),'utf8'),data);
 for(const link of html.matchAll(/href="\/reports\/3gry\/([a-z0-9.-]+)"/g))a.ok(files.has(link[1]));
});

test('separate dated RCUSD evidence is scoped, downloadable and directly links the historical cap effects',()=>{
 const view=require('../app/product-view.cjs'),e=require('../app/product-evidence.cjs').readEvidence();
 const page=view.proof(e,{staticPages:true}),local=view.proof(e);
 a(page.includes('all 30 indexed effect records: 28 test-asset transfer pairs and two distinct reject-operation projections'));
 a(page.includes('All 12 bonus recipients match their own base recipients'));
 a(page.includes('not a fresh RCUSD signature or state check'));
 a(page.includes('href="/reports/rcusd-dec18/horizon-effects-observation-20261228.json" download'));
 for(const h of ['4336d2b04ee54632abf362e23fd0d5189adc016d86e7afdac966fbf3a96d0b22','bee3382c0bc9e3fedf1b53636a78d8f9932e481e01fc65405eddcc8c7e06a8fa'])a(page.includes('https://horizon-testnet.stellar.org/transactions/'+h+'/effects'));
 a(local.includes('https://github.com/dolepee/roundclose/blob/2d94e4cdc4216579b9d6f4c8f86b4589229a1105/evidence/rcusd-dec18/horizon-effects-observation-20261228.json'));
 a(!local.includes('href="/reports/rcusd-dec18/horizon-effects-observation-20261228.json"'));
 a(html.includes('For this recorded 3GRY run')&&html.includes('evidence for any later public workflow is a separate record'));
});
test('static RCUSD witness download equals the already-pinned public historical projection',()=>{
 const root=path.resolve(__dirname,'..');
 const file='horizon-effects-observation-20261228.json';
 a.deepEqual(fs.readFileSync(path.join(root,'cloudflare-dist/reports/rcusd-dec18',file)),fs.readFileSync(path.join(root,'evidence/rcusd-dec18',file)));
 a(fs.readFileSync(path.join(root,'cloudflare-dist/evidence/index.html'),'utf8').includes('href="/reports/rcusd-dec18/'+file+'" download'));
});
