'use strict';
// Build a read-only exhibit from the indexed references and matching reports.
// This checks consistency. It has no wallet, transport or raw signed envelopes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {policyDigest,TESTED_WASM} = require('./organizer-testnet-plan.cjs');
const Policy = require('./organizer-policy-artifact.cjs');
const Change = require('./operator-state-change.cjs');
const Notice = require('./recipient-award-notice.cjs');
const {checkFiles} = require('./round-file-check.cjs');
const {render} = require('./round-o3e3-view.cjs');

const round = 'CCGRJKNLFU2CE7CDACFG76UUDTYVNCV5FK4TME3CODNNA3J6F7XDO3E3';
const folder = path.resolve(__dirname,'../evidence/o3e3');
const inventory = '8c9d13fb0a8d3ceda67fe6d427d8358d84bbe0284f25d5455d1013810872be2e';
const sha = text => createHash('sha256').update(text).digest('hex');
const names = ['creation','funding','a-vote','split','first-clear','clear-awards',
  'tie-break','first-bonus','bonuses','close'].map(stage => 'after-'+stage+'.json');

function verify(doc,intent,reports) {
  assert.equal(doc.schema,'roundclose/public-round-record/v1');
  assert.equal(doc.network,'Stellar Testnet');
  assert.equal(doc.round,round);
  assert.equal(typeof doc.closed,'boolean');
  assert.equal(doc.receiptCount,doc.closed ? 10 : 9);
  assert.equal(doc.receipts.length,doc.receiptCount);
  assert.equal(reports.length,doc.receiptCount);
  for (const flag of ['paymentAuthority','receiptProvenanceVerified','ledgerEntryInclusionProven','liveStateVerified']) {
    assert.equal(doc[flag],false);
  }
  const p = intent.policy;
  assert.deepEqual(Policy.createArtifact(p,'practice-manifest'),intent);
  assert.equal(policyDigest(p),'87b7286c3c2cd8387f054634cf55a903830d9f62106d150dbbcb3c3ba40be030');
  assert.equal(doc.policyDigest,policyDigest(p));
  assert.equal(p.asset,Policy.NATIVE);
  assert.deepEqual([p.baseline,p.dispute,p.recipient_cap,p.decision_end,p.claim_end],
    [['4000000','3000000','2000000'],1,'5000000',6515148,6516348]);
  const {sponsor,reviewers:[A,B,C],recipients:[one,two,three]} = p;
  assert.equal(new Set([sponsor,A,B,C,one,two,three]).size,7);
  const bonuses = intent.branches.rows.map(row => row.rejectionBonus);
  assert.deepEqual(bonuses,['1000000','0','2000000']);
  // Votes are separate operations, including C's tie-break. Each claim
  // credits its selected fixed recipient, even though A pays the network fee.
  const sequence = [
    ['deploy',null,sponsor,null,'0'],
    ['fund',null,sponsor,round,'9000000'],
    ['approve',0,A,null,'0'],
    ['reject',1,B,null,'0'],
    ['claim_base',0,A,one,'4000000'],
    ['claim_base',2,A,three,'2000000'],
    ['reject',2,C,null,'0'],
    ['claim_tranche',0,A,one,bonuses[0]],
    ['claim_tranche',2,A,three,bonuses[2]],
    ['close',null,A,null,'0']
  ];
  const seen = new Set();
  const paid = [0n,0n,0n];
  let fees = 0n;
  for (const [i,r] of doc.receipts.entries()) {
    assert.equal(r.ordinal,i);
    assert.deepEqual([r.method,r.index,r.feePayer,r.destination,r.amountStroops],sequence[i]);
    assert.match(r.txHash,/^[0-9a-f]{64}$/);
    assert.ok(!seen.has(r.txHash));
    seen.add(r.txHash);
    assert.match(r.feeChargedStroops,/^[1-9][0-9]{0,9}$/);
    fees += BigInt(r.feeChargedStroops);
    assert.ok(Number.isSafeInteger(r.applicationOrder) && r.applicationOrder>0);
    assert.equal(new Date(r.closedAtUtc).toISOString(),r.closedAtUtc);
    assert.ok(Number.isSafeInteger(r.ledger) && r.ledger>6512748 && r.ledger<=0xffffffff);
    const claim = r.method==='claim_base' || r.method==='claim_tranche';
    const close = r.method==='close';
    assert.ok(close ? r.ledger>p.claim_end : r.ledger<=(claim ? p.claim_end : p.decision_end));
    if (claim) paid[r.index] += BigInt(r.amountStroops);
    const q = Change.viewFromReport(reports[i]).reconciliation;
    assert.equal(q.round,round);
    assert.equal(q.network,doc.network);
    assert.equal(q.wasmHash,TESTED_WASM);
    assert.deepEqual(Policy.canonicalPolicy(q.policy),p);
    assert.deepEqual(q.precomputedRejectionBonusStroops,bonuses);
    assert.ok(q.ledger===r.ledger ? q.closedAt===r.closedAtUtc :
      q.ledger>r.ledger && q.closedAt>r.closedAtUtc);
    if (i) {
      const before = reports[i-1];
      assert.ok(before.ledger<r.ledger && before.closedAt<r.closedAtUtc);
      const {delta} = Change.compareReports(before,q).totals;
      assert.equal(delta.paidStroops,claim ? r.amountStroops : '0');
      assert.equal(delta.sponsorRefundStroops,'0');
    }
    const {state:s,totals:t} = q;
    assert.deepEqual([s.funded,s.closed,s.decision,s.approvals,s.rejections,s.base_paid,s.tranche_paid,s.tranche_expired],
      [i>0,close,[i<6?'Pending':'Rejected'],i<2?0:1,i<3?0:i<6?2:6,i<4?0:i<5?1:5,i<7?0:i<8?1:5,false]);
    const pool = i===0 ? 0n : 9000000n, sum = paid[0]+paid[1]+paid[2], left = String(pool-sum);
    assert.deepEqual([t.plannedPoolStroops,t.committedPoolStroops,t.paidStroops,t.sponsorRefundStroops,
      t.remainingCommittedStroops,t.nativeBalanceStroops,t.uncommittedNativeSurplusStroops],
      ['9000000',String(pool),String(sum),'0',left,i===0?null:left,i===0?null:'0']);
    assert.deepEqual(q.rows.map(x=>x.recipient),p.recipients);
    assert.deepEqual(q.rows.map(x=>x.paidStroops),paid.map(String));
    assert.deepEqual(q.rows.map(x=>x.basePaidStroops),[i>=4?'4000000':'0','0',i>=5?'2000000':'0']);
    assert.deepEqual(q.rows.map(x=>x.tranchePaidStroops),[i>=7?bonuses[0]:'0','0',i>=8?bonuses[2]:'0']);
    assert.deepEqual(q.rows.map(x=>x.observedTrancheEligibleStroops),
      [i===6?bonuses[0]:'0','0',i===6||i===7?bonuses[2]:'0']);
    assert.deepEqual(q.rows.map(x=>x.sponsorRefundAttributionStroops),['0','0','0']);
    assert.equal(t.observedEligibleStroops,['0','6000000','6000000','6000000','2000000','0','3000000','2000000','0','0'][i]);
  }
  assert.equal(doc.feeTotalStroops,String(fees));
  assert.deepEqual(paid,[5000000n,0n,4000000n]);
}

function assets() {
  const read = name=>fs.readFileSync(path.join(folder,name),'utf8');
  const list = read('files.json');
  assert.equal(sha(list),inventory);
  const pins = JSON.parse(list), files = new Map();
  function get(name) {
    const bytes = read(name);
    assert.equal(sha(bytes),pins[name]);
    files.set(name,bytes);
    return bytes;
  }
  const doc = JSON.parse(get('receipt-index.json'));
  const raw = get('intended-policy.json'), intent = Policy.parseArtifact(raw);
  const stageNames = names.slice(0,doc.receiptCount);
  const reports = stageNames.map(name=>Change.parseReport(get(name)));
  assert.deepEqual([...files.keys()].sort(),Object.keys(pins).sort());
  verify(doc,intent,reports);
  const view = Change.viewFromReport(reports.at(-1));
  const packet = Policy.exportComparison(intent,view,'user-supplied-state-report');
  const result = checkFiles(round,raw,files.get(stageNames.at(-1)),Change.serialize(packet));
  assert.equal(result.policyStatus,'POLICY_MATCH_FUNDED_OBSERVED');
  for (const row of view.reconciliation.rows) {
    const notice = Notice.buildNotice(view,row.index);
    Notice.verifyAgainstReport(notice,view.reconciliation);
    assert.deepEqual(notice.provenance.receiptLinks,[]);
    files.set('notice-'+(row.index+1)+'.json',Change.serialize(notice));
  }
  return {doc,view,files,html:render({doc,reports,names:stageNames})};
}

module.exports = Object.freeze({assets,verify});
