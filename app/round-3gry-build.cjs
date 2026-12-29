'use strict';
// Render a dated, separately pinned Testnet observation without changing the
// original receipt archive. Imported state can never populate this index.
const a=require('node:assert/strict');
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {format,receiptUrl}=require('./product-evidence.cjs');
const P=require('./organizer-policy-artifact.cjs');
const C=require('./operator-state-change.cjs');
const R=require('./operator-state-reconciliation.cjs');
const N=require('./recipient-award-notice.cjs');
const {checkFiles}=require('./round-file-check.cjs');
const {shell}=require('./product-view.cjs');
const Horizon=require('../evidence/3gry/verify-horizon-observations.cjs');
const pins=require('../evidence/3gry/files.json');
const round='CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY';
const pathBase='/reports/3gry/';
const pretty=o=>JSON.stringify(o,null,2)+'\n';
const number=x=>x.toLocaleString('en-US');
const utc=v=>v.slice(0,10)+' · '+v.slice(11,19)+' UTC';
const money=s=>format(s)+' test XLM';
const h=x=>crypto.createHash('sha256').update(x).digest('hex');
const html=x=>String(x).replace(/[&<>"]/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[t]));
function read(name){
 a.match(name,/^[a-z-]+\.json$/);
 const raw=fs.readFileSync(path.join(__dirname,'../evidence/3gry',name),'utf8');
 a.equal(h(raw),pins[name]);
 return raw;
}
function verify(doc,plan,funded,awards,last){
 const p=plan.policy,rows=doc.receipts;
 a.equal(doc.schema,'roundclose/recorded-round-index/v1');
 a.equal(doc.round,round);a.equal(doc.network,'Stellar Testnet');
 a.deepEqual([doc.paymentAuthority,doc.ledgerEntryInclusionProven,doc.liveStateVerified],[false,false,false]);
 a.equal(doc.receiptCount,doc.closed?7:6);a.equal(rows.length,doc.receiptCount);
 a.equal(plan.origin,'practice-manifest');a.equal(p.asset,P.NATIVE);
 a.deepEqual(p.baseline,['4000000','3000000','2000000']);
 a.deepEqual([p.dispute,p.recipient_cap,p.decision_end,p.claim_end],[1,'6000000',6489644,6490844]);
 const [A,B]=p.reviewers,[one,two,three]=p.recipients;
 a.deepEqual([p.sponsor,...p.reviewers,one,two,three].map(x=>x.slice(-4)),['NO2R','X3YH','5MLN','H2MY','DJBF','EREN','RTIM']);
 const expected=[
  ['deploy',null,p.sponsor,null,'0'],['fund',null,p.sponsor,round,'9000000'],
  ['claim_base',0,A,one,'4000000'],['approve',0,A,null,'0'],['approve',1,B,null,'0'],
  ['claim_tranche',1,A,two,'3000000'],['close',null,A,p.sponsor,'2000000']
 ];
 const seen=new Set();
 for(const [i,s]of rows.entries()){
  a.equal(s.ordinal,i);a.deepEqual([s.method,s.index,s.feePayer,s.destination,s.amountStroops],expected[i]);
  a.match(s.txHash,/^[0-9a-f]{64}$/);a.ok(!seen.has(s.txHash));seen.add(s.txHash);
  a.match(s.laterStateSha256,/^[0-9a-f]{64}$/);
  a.match(s.feeChargedStroops,/^[1-9][0-9]{0,9}$/);
  a.equal(new Date(s.closedAtUtc).toISOString(),s.closedAtUtc);
  a.ok(Number.isSafeInteger(s.ledger)&&s.ledger>0&&Number.isSafeInteger(s.laterStateLedger)&&s.laterStateLedger>=s.ledger);
  if(i)a.ok(s.ledger>rows[i-1].laterStateLedger&&Date.parse(s.closedAtUtc)>Date.parse(rows[i-1].closedAtUtc));
  if(i>1)a.notEqual(s.feePayer,p.sponsor);
  if(i===6)a.ok(s.ledger>p.claim_end);
  else a.ok(s.ledger<=(i===2||i===5?p.claim_end:p.decision_end));
 }
 a.equal(rows[4].ledger-rows[2].ledger,262);
 a.equal(Date.parse(rows[4].closedAtUtc)-Date.parse(rows[2].closedAtUtc),1310000);
 a.equal(String(rows.reduce((f,r)=>f+BigInt(r.feeChargedStroops),0n)),doc.feeTotalStroops);
 for(const [i,v] of [[1,funded],[5,awards],[rows.length-1,last]]){
  const q=R.verifyReport(v.reconciliation,v),s=q.state,t=q.totals;
  a.equal(q.round,round);a.equal(q.ledger,rows[i].laterStateLedger);
  a.equal(q.reportSha256,rows[i].laterStateSha256);
  a.deepEqual(P.canonicalPolicy(q.policy),p);
  a.deepEqual([s.funded,s.closed,s.base_paid,s.tranche_paid,s.approvals,s.rejections],[true,i===6,i===1?0:1,i===1?0:2,i===1?0:3,0]);
  a.deepEqual([t.committedPoolStroops,t.paidStroops,t.sponsorRefundStroops,t.remainingCommittedStroops],
   ['9000000',i===1?'0':'7000000',i===6?'2000000': '0',i===1?'9000000':i===5?'2000000':'0']);
  a.equal(q.rows[2].paidStroops,'0');a.equal(q.rows[2].sponsorRefundAttributionStroops,i===6?'2000000':'0');
 }
 return true;
}
function draw(doc,plan,latest,currentName){
 const {closed,receipts:rows}=doc,q=latest.reconciliation,t=q.totals;
 const labels=['Sponsor created 3GRY','Sponsor funded the pool','Clear award to DJBF','Reviewer A voted to approve','Reviewer B voted to approve','Held award to EREN','Unclaimed balance to sponsor NO2R'];
 const effectsLink=(r,label)=>'<a href="'+receiptUrl(r.txHash)+'/effects" class="button secondary">'+label+'</a>';
 const operationLink=(r,label)=>'<a href="'+receiptUrl(r.txHash)+'/operations" class="button secondary">'+label+'</a>';
 const receipts=rows.map((r,i)=>{
  const label=labels[i],value=r.amountStroops==='0'?'No transfer':money(r.amountStroops);
  return '<li class="receipt" id="original-'+(i+1)+'" tabindex="-1"><div><strong>'+label+'</strong><small>Ledger '+number(r.ledger)+' · <time datetime="'+r.closedAtUtc+'">'+utc(r.closedAtUtc)+'</time></small>'+
   '<small>Fee payer '+r.feePayer.slice(-4)+' · Fee '+money(r.feeChargedStroops)+'</small><code>'+r.txHash+'</code></div>'+
   '<div class="receipt-action"><b>'+value+'</b><a class="button secondary" href="'+receiptUrl(r.txHash)+'" aria-label="View receipt '+(i+1)+' for '+html(label)+'">View receipt</a>'+([1,2,5,6].includes(i)?effectsLink(r,'View transfer effects'):[3,4].includes(i)?operationLink(r,'View vote operation')+' '+effectsLink(r,'View zero-transfer effects'):'')+'</div></li>';
 }).join('');
 const link=(file,title)=>'<a class="button secondary" href="'+pathBase+file+'" download>'+title+'</a>';
 const title=closed?'Two awards paid. The sponsor received the rest.':'Two awards paid. One remained open.';
 const lastText=closed?'The closing transaction returned 0.2 test XLM to the original sponsor after the cutoff. RTIM received zero.':'RTIM could still claim 0.2 test XLM at this observation. A separate call after ledger 6,490,844 can return it to the original sponsor if it stays unclaimed. No closing receipt is recorded here.';
 const closeRow=closed?'0.2 returned to sponsor':'0.2 outstanding at this ledger';
 const line=(i,title,amount,address)=>{const direct=i===1?effectsLink(rows[2],'DJBF payment effects'):i===2?effectsLink(rows[5],'EREN payment effects'):closed?effectsLink(rows[6],'Sponsor refund effects (not a payment to RTIM)'):'';return '<li class="receipt"><div><strong>'+title+'</strong><small>'+amount+'</small><code>'+address+'</code></div><div class="receipt-action">'+link('notice-'+i+'.json','Row '+i+' notice')+direct+'</div></li>'};
 return shell('/evidence','3GRY · Recorded Testnet round',`
  <section class="pagehead"><div>
   <a href="/evidence/">← All evidence</a>
   <p class="eyebrow">3GRY · Recorded Stellar Testnet round</p>
   <h1>${title}</h1>
   <p>A sponsor locked 0.9 test XLM. DJBF received 0.4 while the reviewers were still deciding EREN’s 0.3. Two of three designated reviewer accounts approved, then EREN received the held amount.</p>
  </div></section>
  <section class="panel proof-panel featured-proof" aria-labelledby="balance">
   <p class="eyebrow"><time datetime="${q.closedAt}">${utc(q.closedAt)}</time> · Ledger ${number(q.ledger)}</p>
   <h2 id="balance">${closed?'Final accounting':'Saved accounting before close'}</h2>
   <dl class="proof-stats">
    <div><dt>Funded pool</dt><dd>${money(t.committedPoolStroops)}</dd></div>
    <div><dt>Paid to recipients</dt><dd>${money(t.paidStroops)}</dd></div>
    <div><dt>Returned to sponsor</dt><dd>${money(t.sponsorRefundStroops)}</dd></div>
    <div><dt>Remaining</dt><dd>${money(t.remainingCommittedStroops)}</dd></div>
   </dl>
   <p>${lastText}</p>
   <p class="contract"><strong>Testnet contract</strong><code>${round}</code></p>
   <p class="subtle">This round has its own policy and transactions. <a href="/evidence/#sbr7q">SBR7Q</a> is an earlier round with a different split.</p>
   <div class="actions"><a href="#transactions" class="button primary">See ${rows.length} receipts</a><a href="#reports" class="button secondary">Check a role</a></div>
  </section>
  <section class="panel proof-panel" id="reports" aria-labelledby="check" tabindex="-1">
   <h2 id="check">Check a role against this record</h2>
   <noscript><p>You can download notices and check the receipt links here. Enable JavaScript to open a plan and compare files.</p></noscript>
   <p>In <a href="/policy/#open-plan">Check my role</a>, choose <strong>Recorded approval · 3GRY</strong>, check a listed address and explicitly compare with the selected dated report. Confirm the contract ends in 3GRY. For portable verification, download the two original files below; open the intended policy first and then the separate state report.</p>
   <div class="actions">${link('intended-policy.json','1. Intended policy')}${link(currentName,'2. State report')}</div>
   <p>The report describes a historical ledger. Its version 1 source label says Gateway; these observations actually used Stellar Testnet RPC with a matching Horizon header. A downloaded file can be edited. Use the payment-effect references and transaction links below to check transfers separately.</p>
   <ul class="receipts">
    ${line(1,'DJBF · Clear award','0.4 paid',plan.policy.recipients[0])}
    ${line(2,'EREN · Held award','0.3 paid after two approvals',plan.policy.recipients[1])}
    ${line(3,'RTIM · Clear award',closeRow,plan.policy.recipients[2])}
   </ul>
   <details class="practice-detail"><summary>Compare two ledgers or download the accounts</summary>
    <p>In <a href="/compare/#change-import">Compare reports</a>, choose the earlier state first and the report above second. ${closed?'The two awards stayed paid while the sponsor refund rose by 0.2.':'Recipient payments rose from zero to 0.7.'} These changes follow from the recorded balances.</p>
    <div class="actions">${link(closed?'after-awards.json':'after-funding.json',closed?'Before close':'Earlier state')}${closed?link('after-funding.json','After funding'):''}${link('accounting.csv','Accounting CSV')}${link('receipt-index.json','Receipt index')}${link('comparison.json','Example comparison')}</div>
   </details>
  </section>
  <section class="panel proof-panel" id="transactions" aria-labelledby="receipt-list" tabindex="-1">
   <p class="eyebrow">3GRY · ${rows.length} original transactions</p>
   <h2 id="receipt-list">Where the money went</h2>
   <p>Reviewer A paid the fees for both awards. The contract transferred the awards directly to DJBF and EREN. Neither recipient needed to sign here. The two approval votes themselves transferred zero. The third reviewer did not vote in this run.</p>
   <p>DJBF’s payment preceded the second vote by 262 ledgers, or 21 minutes and 50 seconds in this run. The sponsor signed the creation and funding transactions only; no later transaction signature for this round. A separate address-verification message is not a transaction.</p>
   <ol class="receipts">${receipts}</ol>
   <section class="practice-detail" aria-label="Dated Horizon readback">
    <div><h3>Reproduce the public receipt check</h3><p>On 28 December 2026, all seven exact public Horizon transactions were independently read. The retained witness recomputes seven signed envelope hashes, verifies seven source signatures and successful result XDR fees, checks four native transfer-effect pairs and two approval operations. The deploy and votes have empty asset-effect lists.</p>
    <p>Existing records were inspected; no new transaction or wallet action was performed. The witness does not include raw RPC result metadata, a current state read or a cryptographic ledger-entry inclusion proof.</p>
    <div class="actions">${link('horizon-observation-20261228.json','Download dated Horizon witness')}</div>
    <p>From the matching source with dependencies installed, run <code>node evidence/3gry/verify-horizon-observations.cjs</code> for the offline check. A fresh optional bounded Horizon read is documented in the source. Do not send the retained envelope bytes as a transaction.</p></div>
   </section>
   <p>These ${rows.length} transactions cost ${money(doc.feeTotalStroops)} in fees, including ${money(rows[0].feeChargedStroops)} for creation. Creation alone cost more than the small example pool. This excludes earlier code upload and account setup.</p>
   <details class="practice-detail"><summary>How to interpret these records</summary>
    <p>For this recorded 3GRY run, the operator used a private local RoundClose interface and confirmed actions in Varial on Testnet. This dated record proves neither browser self-service transaction dispatch nor ownership of the recipient accounts; evidence for any later public workflow is a separate record.</p>
    <p>The original saved RPC envelopes and results were checked against their policy and later state; that private review and the downloadable public Horizon witness have different scopes. The public witness supports receipt and effect verification. State reports alone cannot prove payment, current eligibility or inclusion in a ledger.</p>
    <p>These observations used Stellar Testnet RPC and a matching Horizon ledger header. Version 1 of the state report uses a fixed “Gateway” label. Header agreement does not establish independent providers. Public Testnet records can expire.</p>
   </details>
  </section>`);
}
function assets(){
 const index=read('receipt-index.json'),doc=JSON.parse(index),raw=read('intended-policy.json'),plan=P.parseArtifact(raw);
 const files=new Map([['receipt-index.json',index],['intended-policy.json',raw]]);
 const load=name=>{
  const text=read(name);
  const v=C.viewFromReport(C.parseReport(text));
  files.set(name,text);
  return v;
 };
 const funded=load('after-funding.json'),awards=load('after-awards.json');
 const name=doc.closed?'after-close.json':'after-awards.json',last=doc.closed?load(name):awards;
 a.equal(Object.keys(pins).length,files.size);
 verify(doc,plan,funded,awards,last);
 // Keep the original five-file manifest unchanged. The dated public Horizon
 // witness is separately pinned and verified, and contains only public chain data.
 const witness=Horizon.inputs();
 Horizon.verify3gryProjection(witness.i,witness.intent,witness.g);
 Horizon.verifyRcusdProjection(witness.p,witness.r);
 const publicWitness=fs.readFileSync(path.join(__dirname,'../evidence/3gry/horizon-observation-20261228.json'),'utf8');
 a.equal(h(publicWitness),Horizon.PINS.g);
 files.set('horizon-observation-20261228.json',publicWitness);
 const packet=P.exportComparison(plan,last,'user-supplied-state-report');
 const body=pretty(packet);
 a.equal(checkFiles(round,raw,files.get(name),body).policyStatus,'POLICY_MATCH_FUNDED_OBSERVED');
 files.set('comparison.json',body);
 files.set('accounting.csv',R.csv(last.reconciliation,last));
 for(let row=0;row<3;row++){
  const n=N.buildNotice(last,row);
  N.verifyAgainstReport(n,last.reconciliation);
  a.equal(n.provenance.receiptLinks.length,0);
  files.set('notice-'+(row+1)+'.json',pretty(n));
 }
 const earlier=doc.closed?awards:funded;
 const delta=C.compareReports(earlier.reconciliation,last.reconciliation);
 C.verifyExport(pretty(delta),pretty(earlier.reconciliation),pretty(last.reconciliation));
 return {files,html:draw(doc,plan,last,name),doc};
}
module.exports={assets,verify};
