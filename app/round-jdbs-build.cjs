'use strict';
// Build only from pinned public projections. The original provider responses
// and wallet handoff files stay private. No browser code or network requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const Policy = require('./organizer-policy-artifact.cjs');
const {policyDigest, TESTED_WASM} = require('./organizer-testnet-plan.cjs');
const Change = require('./operator-state-change.cjs');
const Notice = require('./recipient-award-notice.cjs');
const {checkFiles} = require('./round-file-check.cjs');
const {render} = require('./round-jdbs-view.cjs');

const round = 'CD7ANXTDTEK7P55HQDSKT3JIXXXS4RX44MSFZOZJ4E6WPDARQDJSJDBS';
const directory = path.resolve(__dirname, '../evidence/jdbs');
const filesDigest = '3c91184a5660e2a2ad791ce2186b9db86db5bb92660bcc3edee59c153db47dbe';
const stages = ['creation','funding','first-claim','clear-awards','first-vote','votes','bonus','close'];
const sha = raw => createHash('sha256').update(raw).digest('hex');

function verify(doc, intent, reports) {
  assert.equal(doc.schema, 'roundclose/public-round-record/v1');
  assert.equal(doc.round, round);
  assert.equal(doc.network, 'Stellar Testnet');
  assert.equal(typeof doc.closed,'boolean');
  assert.equal(doc.receiptCount, doc.closed ? 8 : 7);
  assert.equal(doc.receipts.length, doc.receiptCount);
  assert.equal(reports.length, doc.receiptCount);
  for (const key of ['paymentAuthority','receiptProvenanceVerified','ledgerEntryInclusionProven','liveStateVerified']) {
    assert.equal(doc[key], false);
  }

  const p = intent.policy;
  assert.deepEqual(Policy.createArtifact(p,'practice-manifest'), intent);
  assert.equal(doc.policyDigest, '9d80ffadd6f061aed5a927dceddffec660b529eacd3899d4e9c91ad196a90f76');
  assert.equal(policyDigest(p), doc.policyDigest);
  assert.equal(p.asset, Policy.NATIVE);
  assert.deepEqual([p.baseline,p.dispute,p.recipient_cap,p.decision_end,p.claim_end],
    [['4000000','3000000','2000000'],1,'5000000',6506903,6508103]);
  const [A,B] = p.reviewers;
  const [first,,third] = p.recipients;
  const expected = [
    ['deploy',null,p.sponsor,null,'0'],
    ['fund',null,p.sponsor,round,'9000000'],
    ['claim_base',0,A,first,'4000000'],
    ['claim_base',2,A,third,'2000000'],
    ['reject',0,A,null,'0'],
    ['reject',1,B,null,'0'],
    ['claim_tranche',2,A,third,'2000000'],
    ['close',null,A,p.sponsor,'1000000']
  ];
  const bonuses = intent.branches.rows.map(row => row.rejectionBonus);
  assert.deepEqual(bonuses, ['1000000','0','2000000']);
  // Only the counterfactual cap changes. Neither calculation is a transfer.
  const alternative = Policy.branches({...p, recipient_cap:'6000000'}).rows.map(r=>r.rejectionBonus);
  assert.deepEqual(alternative, ['2000000','0','1000000']);
  const seen = new Set();
  let fees = 0n, paid = 0n, refund = 0n;
  for (const [i, r] of doc.receipts.entries()) {
    assert.equal(r.ordinal,i);
    assert.deepEqual([r.method,r.index,r.feePayer,r.destination,r.amountStroops],expected[i]);
    assert.match(r.txHash,/^[a-f0-9]{64}$/);
    assert.ok(!seen.has(r.txHash));
    seen.add(r.txHash);
    assert.match(r.feeChargedStroops,/^[1-9][0-9]{0,9}$/);
    fees += BigInt(r.feeChargedStroops);
    const claim = r.method==='claim_base' || r.method==='claim_tranche';
    const close = r.method==='close';
    if (claim) paid += BigInt(r.amountStroops);
    if (close) refund += BigInt(r.amountStroops);
    assert.ok(Number.isSafeInteger(r.applicationOrder) && r.applicationOrder>0);
    assert.equal(new Date(r.closedAtUtc).toISOString(),r.closedAtUtc);
    assert.ok(Number.isSafeInteger(r.ledger) && r.ledger>6504503 && r.ledger<=0xffffffff);
    assert.ok(close ? r.ledger>p.claim_end : r.ledger<=(claim ? p.claim_end : p.decision_end));
    const q = Change.viewFromReport(reports[i]).reconciliation;
    assert.equal(q.network,doc.network);
    assert.equal(q.round,round);
    assert.equal(q.wasmHash,TESTED_WASM);
    assert.deepEqual(Policy.canonicalPolicy(q.policy),p);
    assert.deepEqual(q.precomputedRejectionBonusStroops,bonuses);
    assert.ok(q.ledger===r.ledger ? q.closedAt===r.closedAtUtc : q.ledger>r.ledger && q.closedAt>r.closedAtUtc);
    if (i>0) {
      const before = reports[i-1];
      assert.ok(before.ledger<r.ledger && before.closedAt<r.closedAtUtc);
      const delta = Change.compareReports(before,q).totals.delta;
      assert.equal(delta.paidStroops,claim ? r.amountStroops : '0');
      assert.equal(delta.sponsorRefundStroops,close ? r.amountStroops : '0');
    }
    const {state:s,totals:t} = q;
    assert.deepEqual([s.funded,s.closed,s.decision,s.approvals,s.rejections,s.base_paid,s.tranche_paid,s.tranche_expired],
      [i>0,close,[i<5?'Pending':'Rejected'],0,i<4?0:i===4?1:3,i<2?0:i===2?1:5,i<6?0:4,false]);
    const pool = i===0 ? 0n : 9000000n;
    const left = String(pool-paid-refund);
    assert.deepEqual([t.plannedPoolStroops,t.committedPoolStroops,t.paidStroops,t.sponsorRefundStroops,
      t.remainingCommittedStroops,t.nativeBalanceStroops,t.uncommittedNativeSurplusStroops],
      ['9000000',String(pool),String(paid),String(refund),left,i===0?null:left,i===0?null:'0']);
    assert.deepEqual(q.rows.map(x=>x.basePaidStroops), [i>=2?'4000000':'0','0',i>=3?'2000000':'0']);
    assert.deepEqual(q.rows.map(x=>x.tranchePaidStroops), ['0','0',i>=6?'2000000':'0']);
    assert.deepEqual(q.rows.map(x=>x.observedTrancheEligibleStroops),
      [i>=5 && !close?'1000000':'0','0',i===5?'2000000':'0']);
    assert.deepEqual(q.rows.map(x=>x.sponsorRefundAttributionStroops),[String(refund),'0','0']);
  }
  assert.equal(String(fees),doc.feeTotalStroops);
  return {bonuses,alternative};
}

function assets() {
  const load = name => fs.readFileSync(path.join(directory,name),'utf8');
  const list = load('files.json');
  assert.equal(sha(list),filesDigest);
  const pins = JSON.parse(list);
  const files = new Map();
  function read(name) {
    const text = load(name);
    assert.equal(sha(text),pins[name]);
    files.set(name,text);
    return text;
  }
  const doc = JSON.parse(read('receipt-index.json'));
  const raw = read('intended-policy.json'), intent = Policy.parseArtifact(raw);
  const names = stages.slice(0,doc.receiptCount).map(name=>'after-'+name+'.json');
  const reports = names.map(name=>Change.parseReport(read(name)));
  assert.equal(files.size,Object.keys(pins).length);
  const comparison = verify(doc,intent,reports);
  const view = Change.viewFromReport(reports.at(-1));
  const packet = Policy.exportComparison(intent,view,'user-supplied-state-report');
  const result = checkFiles(round,raw,files.get(names.at(-1)),Change.serialize(packet));
  assert.equal(result.policyStatus,'POLICY_MATCH_FUNDED_OBSERVED');
  for (const row of view.reconciliation.rows) {
    const notice = Notice.buildNotice(view,row.index);
    Notice.verifyAgainstReport(notice,view.reconciliation);
    assert.deepEqual(notice.provenance.receiptLinks,[]);
    files.set('notice-'+(row.index+1)+'.json',Change.serialize(notice));
  }
  return {doc,files,view,html:render({doc,reports,names,comparison})};
}
module.exports = Object.freeze({assets,verify});
