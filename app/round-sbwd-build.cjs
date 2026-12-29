'use strict';
// Dated public references only. No wallet, raw handoff, provider or executable action.
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {shell} = require('./product-view.cjs');
const {receiptUrl,format} = require('./product-evidence.cjs');
const Policy = require('./organizer-policy-artifact.cjs');
const Change = require('./operator-state-change.cjs');
const Notice = require('./recipient-award-notice.cjs');
const {checkFiles} = require('./round-file-check.cjs');

const round = 'CALZ6YTFTLILJN2BVPS55AV2SRBMTJ4Q6XI3QCENNRDW4PLJTGQOSBWD';
const digest = '4d1de4b394e299230a0e8c9c16d9a50d0a7a46506c06160f775f93fa410df1fc';
const directory = path.join(__dirname,'../evidence/sbwd');
const sha = s => createHash('sha256').update(s).digest('hex');
const money = value => format(value)+' test XLM';
const ledger = n => n.toLocaleString('en-US');
const time = iso => iso.slice(0,10)+' · '+iso.slice(11,19)+' UTC';
const steps = ['Sponsor created the round','Sponsor funded the pool','DJBF received the clear award',
  'Reviewer A approved','Reviewer B approved','EREN received the held award','Sponsor NO2R received the unclaimed balance'];

function verify(doc, intent, reports) {
  a.equal(doc.schema,'roundclose/public-round-record/v1');
  a.equal(doc.round,round);
  a.equal(doc.policyDigest,digest);
  a.equal(doc.network,'Stellar Testnet');
  for (const key of ['paymentAuthority','receiptProvenanceVerified','ledgerEntryInclusionProven','liveStateVerified']) {
    a.equal(doc[key],false);
  }
  const {policy:p} = intent, rows = doc.receipts;
  a.equal(intent.origin,'practice-manifest');
  a.equal(p.asset,Policy.NATIVE);
  a.deepEqual([p.baseline,p.dispute,p.recipient_cap,p.decision_end,p.claim_end],
    [['4000000','3000000','2000000'],1,'6000000',6496290,6497490]);
  a.deepEqual([p.sponsor,...p.reviewers,...p.recipients].map(x=>x.slice(-4)),
    ['NO2R','X3YH','5MLN','H2MY','DJBF','EREN','RTIM']);
  const [A,B] = p.reviewers;
  const expected = [
    ['deploy',null,p.sponsor,null,'0'], ['fund',null,p.sponsor,round,'9000000'],
    ['claim_base',0,A,p.recipients[0],'4000000'], ['approve',0,A,null,'0'], ['approve',1,B,null,'0'],
    ['claim_tranche',1,A,p.recipients[1],'3000000'], ['close',null,A,p.sponsor,'2000000']
  ];
  a.equal(typeof doc.closed,'boolean');
  a.equal(doc.receiptCount,doc.closed?7:6);
  a.equal(rows.length,doc.receiptCount);
  a.equal(reports.length,rows.length-4);
  const seen = new Set();
  let total = 0n;
  for (const [i,r] of rows.entries()) {
    a.equal(r.ordinal,i);
    a.deepEqual([r.method,r.index,r.feePayer,r.destination,r.amountStroops],expected[i]);
    a.match(r.txHash,/^[a-f0-9]{64}$/);
    a.ok(!seen.has(r.txHash));
    seen.add(r.txHash);
    a.match(r.feeChargedStroops,/^[1-9][0-9]{0,9}$/);
    total += BigInt(r.feeChargedStroops);
    a.equal(new Date(r.closedAtUtc).toISOString(),r.closedAtUtc);
    a.ok(Number.isSafeInteger(r.applicationOrder) && r.applicationOrder>0);
    a.ok(Number.isSafeInteger(r.ledger) && r.ledger>6493890 && r.ledger<=0xffffffff);
    if (i>0) a.ok(r.ledger>rows[i-1].ledger && r.closedAtUtc>rows[i-1].closedAtUtc);
    if (i===6) a.ok(r.ledger>p.claim_end);
    else a.ok(r.ledger<=([2,5].includes(i)?p.claim_end:p.decision_end));
  }
  a.equal(rows[2].ledger,6494445);
  a.equal(rows[3].ledger-rows[2].ledger,34);
  a.equal(rows[4].ledger-rows[2].ledger,54);
  a.equal(String(total),doc.feeTotalStroops);
  for (const [j,report] of reports.entries()) {
    const q = Change.viewFromReport(report).reconciliation;
    const r = rows[4+j], next = rows[5+j];
    a.equal(q.schema,'roundclose/operator-state-report/v2');
    a.equal(q.round,round);
    a.equal(q.network,doc.network);
    a.equal(q.wasmHash,'23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2');
    a.deepEqual(Policy.canonicalPolicy(q.policy),p);
    a.ok(q.ledger===r.ledger?q.closedAt===r.closedAtUtc:q.ledger>r.ledger && q.closedAt>r.closedAtUtc);
    if (next) a.ok(q.ledger<next.ledger && q.closedAt<next.closedAtUtc);
    const {state:s,totals:t} = q;
    a.deepEqual([s.funded,s.closed,s.decision,s.approvals,s.rejections,s.base_paid,s.tranche_paid,s.tranche_expired],
      [true,j===2,['Approved'],3,0,1,j===0?0:2,false]);
    const left = ['5000000','2000000','0'][j];
    a.deepEqual([t.committedPoolStroops,t.paidStroops,t.sponsorRefundStroops,t.remainingCommittedStroops,
      t.nativeBalanceStroops,t.uncommittedNativeSurplusStroops],
      ['9000000',j===0?'4000000':'7000000',j===2?'2000000':'0',left,left,'0']);
    a.deepEqual(q.rows.map(x=>x.paidStroops),['4000000',j===0?'0':'3000000','0']);
    a.deepEqual(q.rows.map(x=>x.sponsorRefundAttributionStroops),['0','0',j===2?'2000000':'0']);
    if (j) {
      const c = Change.compareReports(reports[j-1],q);
      a.deepEqual(c.changedRecipientIndices,[j]);
      a.equal(c.totals.delta.paidStroops,j===1?'3000000':'0');
      a.equal(c.totals.delta.sponsorRefundStroops,j===2?'2000000':'0');
    }
  }
}

function render(doc, reports) {
  const {closed,receipts:tx} = doc, q = reports.at(-1), t = q.totals;
  const download = (file,label) => '<a class="button secondary" href="/reports/sbwd/'+file+'" download>'+label+'</a>';
  const original = (i,label) => '<a class="button secondary" href="#action-'+(i+1)+'">'+label+'</a>';
  const receipts = tx.map((r,i)=>{
    const amount = r.amountStroops==='0'?'No transfer':money(r.amountStroops);
    const related = i===0?'':i===3||i===4?'/operations':'/effects';
    const inspect = related==='/operations'?'Vote operation':'Transfer effects';
    return '<li class="receipt" id="action-'+(i+1)+'" tabindex="-1"><div><strong>'+steps[i]+'</strong>'+
      '<small>Ledger '+ledger(r.ledger)+' · <time datetime="'+r.closedAtUtc+'">'+time(r.closedAtUtc)+'</time></small>'+
      '<small>Fee payer '+r.feePayer.slice(-4)+' · '+money(r.feeChargedStroops)+'</small><code>'+r.txHash+'</code></div>'+
      '<div class="receipt-action"><b>'+amount+'</b><a class="button secondary" href="'+receiptUrl(r.txHash)+
      '" aria-label="View receipt '+(i+1)+' for '+steps[i]+'">View receipt</a>'+
      (related?'<a class="button secondary" aria-label="'+inspect+' for '+steps[i]+'" href="'+receiptUrl(r.txHash)+related+'">'+inspect+'</a>':'')+
      '</div></li>';
  }).join('');
  const awards = ['DJBF · Clear award','EREN · Held award','RTIM · Unclaimed award'].map((label,i)=>{
    const line = i<2?money(q.rows[i].paidStroops)+' paid to this account':closed?
      'RTIM received zero. The sponsor received 0.2 test XLM.':'RTIM had received zero. The 0.2 was still in the pool.';
    const receipt = i===2?(closed?original(6,'Sponsor refund'):''):original(i===0?2:5,'Payment to '+label.slice(0,4));
    return '<li class="receipt"><div><strong>'+label+'</strong><small>'+line+'</small><code>'+q.rows[i].recipient+
      '</code></div><div class="receipt-action">'+receipt+download('notice-'+(i+1)+'.json',label.slice(0,4)+' notice')+'</div></li>';
  }).join('');
  const summary = closed?'The sponsor received the remaining 0.2 after the claim window ended at ledger 6,497,490.':
    'The last report shows 0.2 in the pool. No closing receipt is recorded here.';
  const stats = [['Funded',t.committedPoolStroops],['Paid to recipients',t.paidStroops],
    ['Returned to sponsor',t.sponsorRefundStroops],['Remaining',t.remainingCommittedStroops]]
    .map(([title,value])=>'<div><dt>'+title+'</dt><dd>'+money(value)+'</dd></div>').join('');
  return shell('/evidence','SBWD · Public Testnet round',
    '<section class="pagehead"><div><a href="/evidence/">← All evidence</a>'+
    '<p class="eyebrow">SBWD · Stellar Testnet · Saved record</p><h1>One award paid before either vote.</h1>'+
    '<p>DJBF received 0.4 test XLM while EREN’s award was on hold. Two reviewers approved it. A separate claim paid EREN 0.3. '+summary+'</p></div></section>'+
    '<section class="panel proof-panel featured-proof" aria-labelledby="accounting">'+
    '<p class="eyebrow">Observed at ledger '+ledger(q.ledger)+' · <time datetime="'+q.closedAt+'">'+time(q.closedAt)+'</time></p>'+
    '<h2 id="accounting">Where the pool went</h2><dl class="proof-stats">'+stats+'</dl>'+
    '<p class="contract"><strong>Testnet contract</strong><code>'+round+'</code></p>'+
    '<div class="actions"><a class="button primary" href="#actions">See '+tx.length+' receipts</a>'+
    '<a class="button secondary" href="#awards">Find an award</a><a class="button secondary" href="/round/">Run your own round</a></div></section>'+
    '<section class="panel proof-panel" id="awards" tabindex="-1" aria-labelledby="recipients"><h2 id="recipients">Awards by recipient</h2>'+
    '<p>Reviewer A paid both claim fees. The contract sent each award directly to the address shown. The notices describe the saved state.</p>'+
    '<ul class="receipts">'+awards+'</ul></section>'+
    '<section class="panel proof-panel" aria-labelledby="reports"><h2 id="reports">Check what changed</h2>'+
    '<p>Open the exact dated SBWD comparisons directly: <a href="/compare/#change-preset-sbwd-awards">Votes to awards</a> shows EREN’s payment.'+
    (closed?' <a href="/compare/#change-preset-sbwd-close">Awards to close</a> shows the sponsor refund and no extra recipient payment.':'')+'</p>'+
    '<p>For independent file-based review, download two reports and open <a href="/compare/">Compare my two reports</a>. Choose the earlier file first.</p>'+
    '<div class="actions">'+download('after-votes.json','1. After votes')+download('after-awards.json','2. After awards')+
    (closed?download('after-close.json','3. After close'):'')+'</div>'+
    '<p>To check an address, '+(closed?'<a href="/policy/#sbwd">Open the SBWD policy and final report</a> directly. ':'')+
    'Choose a listed account, check its role and compare with the '+(closed?'after-close':'after-awards')+' report. Confirm the contract ends in SBWD. You can also download and <a href="/policy/#open-plan">open the policy manually</a>.</p>'+
    '<div class="actions">'+download('intended-policy.json','SBWD policy')+download('receipt-index.json','Transaction index')+'</div></section>'+
    '<section class="panel proof-panel" id="actions" tabindex="-1" aria-labelledby="records"><h2 id="records">Transactions in order</h2>'+
    '<p>The sponsor signed creation and funding. The reviewers signed the remaining steps. The fees totaled '+money(doc.feeTotalStroops)+
    ', excluding the earlier code upload and account setup. Testnet transaction links may expire.</p><ol class="receipts">'+receipts+'</ol>'+
    '<p>The operator used the public round page and Varial with accounts under the operator’s control. This run demonstrates relayed claims. It cannot establish recipient wallet control or independent reviewer participation.</p>'+
    '<p>These are saved Testnet observations. Compare each hash with Horizon to check the transaction separately. The files alone cannot prove ledger inclusion or present eligibility.</p></section>');
}

function assets() {
  const pinFile = fs.readFileSync(path.join(directory,'files.json'),'utf8');
  a.equal(sha(pinFile),'7400ea00d9c04d11deb27e198a6e23b6842910700851bfa80cc80b261b5a35c0');
  const pins = JSON.parse(pinFile), files = new Map();
  const read = key => {
    const s = fs.readFileSync(path.join(directory,key),'utf8');
    a.equal(sha(s),pins[key]);
    files.set(key,s);
    return s;
  };
  const doc = JSON.parse(read('receipt-index.json'));
  const raw = read('intended-policy.json'), intent = Policy.parseArtifact(raw);
  const names = ['after-votes.json','after-awards.json'];
  if (doc.closed) names.push('after-close.json');
  const reports = names.map(key=>Change.parseReport(read(key)));
  a.equal(files.size,Object.keys(pins).length);
  verify(doc,intent,reports);
  const name = names.at(-1), view = Change.viewFromReport(reports.at(-1));
  const packet = Policy.exportComparison(intent,view,'user-supplied-state-report');
  a.equal(checkFiles(round,raw,files.get(name),Change.serialize(packet)).policyStatus,'POLICY_MATCH_FUNDED_OBSERVED');
  for (let i=0;i<3;i++) {
    const notice = Notice.buildNotice(view,i);
    Notice.verifyAgainstReport(notice,view.reconciliation);
    a.deepEqual(notice.provenance.receiptLinks,[]);
    files.set('notice-'+(i+1)+'.json',Change.serialize(notice));
  }
  return {doc,files,html:render(doc,reports)};
}
module.exports = Object.freeze({assets,verify});
