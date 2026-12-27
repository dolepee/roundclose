'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {StrKey} = require('@stellar/stellar-sdk');
const C = require('../app/operator-state-change.cjs');
const V = require('../app/operator-state-change-view.cjs');
const {buildReport, verifyReport} = require('../app/operator-state-reconciliation.cjs');
const {deterministicRejectedBonus} = require('../app/operator-model.cjs');
const {records} = require('../app/recipient-award-build.cjs');
const {retainedPair} = require('../app/operator-state-change-build.cjs');

const H = text => createHash('sha256').update(text).digest('hex');
const J = JSON.stringify, cmp = C.compareReports;
const [open, final, timeout] = records().map(x => x.view);
const first = verifyReport(open.reconciliation, open);
const last = verifyReport(final.reconciliation, final);
const policy = {...first.policy, baseline: ['4000000', '3000000', '2000000'],
  recipient_cap: '6000000', decision_end: 200, claim_end: 300};
const sum = xs => xs.reduce((n, x) => n + BigInt(x), 0n);
const approved = {decision: 'Approved', approvals: 3};
const rejected = {decision: 'Rejected', rejections: 3};
const expired = {decision: 'Expired'};

// Synthetic states here test interval constraints only. Derive amounts directly
// from a policy and independent paid bits so both endpoints can be valid alone.
function snapshot(ledger, changes = {}, p = policy) {
  const {round = first.round, funded = true, closed = false, decision = 'Pending',
    approvals = 0, rejections = 0, base_paid = 0, tranche_paid = 0,
    surplus = '0', hash = H('test ledger ' + ledger),
    closedAt = new Date(1700000000000 + 5000 * ledger).toISOString()} = changes;
  const base = p.baseline.map(BigInt), pool = sum(base);
  const bonus = deterministicRejectedBonus(base, p.dispute, BigInt(p.recipient_cap));
  const basePaid = sum(base.filter((_, i) => base_paid & (1 << i)));
  const tranchePaid = sum(base.map((x, i) => (tranche_paid & (1 << i)) ?
    (decision === 'Approved' ? x : bonus[i]) : 0n));
  const paid = basePaid + tranchePaid;
  const refunded = closed ? pool - paid : decision === 'Expired' ? base[p.dispute] : 0n;
  const remaining = funded ? pool - paid - refunded : 0n;
  const state = {funded, closed, decision: [decision], approvals, rejections, base_paid, tranche_paid,
    total_paid: String(paid), total_refunded: String(refunded), tranche_expired: decision === 'Expired'};
  const view = {schema: open.schema, network: open.network, round, wasmHash: open.wasmHash, ledger,
    hash, closedAt, funded, closed, state: decision, committedPool: String(pool), paid: String(paid),
    refunded: String(refunded), remaining: String(remaining),
    nativeBalance: surplus === null ? null : String(remaining + BigInt(surplus)),
    nativeSurplus: surplus, receiptProvenanceVerified: false, maySign: false, maySend: false, mayAdvance: false};
  return verifyReport(buildReport(view, p, state, bonus), view);
}

function rehash(q, mutation, key = 'reportSha256') {
  const result = structuredClone(q);
  delete result[key];
  mutation(result);
  result[key] = H(J(result));
  return result;
}

test('retained reports show one lost eligibility and one attributed refund, with paid unchanged', () => {
  const c = cmp(first, last);
  assert.deepEqual(c.interval, {afterLedgerExclusive:6440875, throughLedgerInclusive:6450534});
  assert.equal(c.earlier.reportSha256, '6b00ed225429c7c607f217af3aa6528b6e90c771b8027803075f7eaaadd3a990');
  assert.equal(c.later.reportSha256, '6adf809c27f7034400bc2f76e4346eaef29edad8ac33b6c5e7da0e2bde4e67ba');
  assert.deepEqual(c.changedRecipientIndices, [2]);
  assert.equal(c.settlementChanged, true);
  assert.equal(c.totals.before.paidStroops, '8000000');
  assert.equal(c.totals.after.paidStroops, '8000000');
  assert.deepEqual(c.totals.delta, {committedPoolStroops:'0', paidStroops:'0',
    sponsorRefundStroops:'1000000', remainingCommittedStroops:'-1000000', observedEligibleStroops:'-1000000'});
  assert.equal(c.rows[2].before.observedEligibleStroops, '1000000');
  assert.equal(c.rows[2].after.observedEligibleStroops, '0');
  assert.equal(c.rows[2].after.paidStroops, '0');
  assert.equal(c.rows[2].delta.sponsorRefundAttributionStroops, '1000000');
  assert.deepEqual(c.exceptions.map(x => [x.code, x.index]), [['SPONSOR_REFUND', 2]]);
  for (const k of ['receiptProvenanceVerified','ledgerEntryInclusionProven','maySign','maySend','mayAdvance','paymentAuthority'])
    assert.equal(c[k], false);
  assert.doesNotMatch(J(c), /6450523|createdAt|transactionHash|eventTime/);
});

test('historical replay stays distinct from the generic comparison and records only a pool transfer', () => {
  const pair = retainedPair();
  assert.deepEqual(pair.earlier, first);
  assert.deepEqual(pair.later, last);
  assert.equal(pair.close.hash, '0d04b2f870ac6d2491653b9217fb4f7e0e0daac74b1e9e9a627ea8c213839d60');
  assert.equal(pair.close.ledger, 6450523);
  assert.equal(pair.close.destination, first.policy.sponsor);
  assert.equal(pair.close.amountStroops, '1000000');
  assert.equal(pair.close.packetSha256, 'f9180172d6e874b9965dc85cc1037bc5fb954b1d1d35c9259240b94f8a5a4bcc');
  assert.match(V.page(pair), /Recipient 3 received no payment/);
  assert.doesNotMatch(V.result(cmp(first,last)), /6450523|Separate historical receipt/);
});

test('unchanged later state and a vote-only interval distinguish row movement from round changes', () => {
  const laterCopy = rehash(last, q => {
    q.ledger++;
    q.headerHash = H('synthetic subsequent ledger for unchanged approved state');
    q.closedAt = new Date(Date.parse(q.closedAt) + 5000).toISOString();
  });
  assert.equal(cmp(last, laterCopy).settlementChanged, false);
  assert.deepEqual(cmp(last, laterCopy).changedRecipientIndices, []);
  const unchanged = cmp(snapshot(101), snapshot(102));
  assert.equal(unchanged.settlementChanged, false);
  assert.deepEqual(unchanged.changedRecipientIndices, []);
  assert.ok(unchanged.exceptions.some(x => x.code === 'PENDING'));
  assert.ok(unchanged.exceptions.some(x => x.code === 'ELIGIBLE'));
  const closed = {...approved, closed:true, base_paid:1, tranche_paid:2};
  const stillClosed = cmp(snapshot(301,closed), snapshot(302,closed));
  assert.equal(stillClosed.settlementChanged, false);
  assert.deepEqual(stillClosed.exceptions, []);
  const votes = cmp(snapshot(100), snapshot(101,{approvals:1}));
  assert.equal(votes.settlementChanged, true);
  assert.deepEqual(votes.changedRecipientIndices, []);
});

test('reverse, same ledger (even identical), same ledger conflict, header replay and reversed clock fail', () => {
  const a = snapshot(100);
  assert.throws(() => cmp(last,first), /CHANGE_LEDGER_ORDER/);
  for (const other of [a, snapshot(100,{approvals:1}), snapshot(100,{hash:H('conflict')})])
    assert.throws(() => cmp(a,other), /CHANGE_LEDGER_ORDER/);
  for (const other of [snapshot(101,{hash:a.headerHash}),snapshot(101,{closedAt:a.closedAt}),
    snapshot(101,{closedAt:snapshot(99).closedAt})]) assert.throws(() => cmp(a,other), /CHANGE_HEADERS/);
});

test('cross-contract, network, WASM, asset, ordered sponsor, reviewer, recipient and policy changes fail', () => {
  assert.throws(() => cmp(first,timeout.reconciliation), /CHANGE_ROUND/);
  for (const mutation of [
    q => {q.network='Stellar Mainnet';}, q => {q.wasmHash=H('different');},
    q => {q.policy.asset=first.round;}, q => {q.round=q.policy.asset;},
    q => {q.headerHash=[q.headerHash];}
  ]) assert.throws(() => cmp(first,rehash(last,mutation)));
  for (const update of [
    {sponsor:StrKey.encodeEd25519PublicKey(Buffer.alloc(32,97))},
    {reviewers:[...policy.reviewers].reverse()}, {recipients:[...policy.recipients].reverse()},
    {baseline:['2000000','3000000','4000000']}, {recipient_cap:'7000000'},
    {dispute:2}, {decision_end:201}, {claim_end:301}
  ]) {
    const b = snapshot(120,{}, {...policy, ...update});
    assert.throws(() => cmp(snapshot(110),b), /CHANGE_POLICY/);
  }
});

test('invalid sums, row amounts, status, masks, source metadata or claims fail even with recomputed digests', () => {
  for (const mutation of [
    q => {q.totals.paidStroops='9000000';}, q => {q.rows[2].paidStroops='1000000';},
    q => {q.rows[0].recipient=q.rows[2].recipient;}, q => {q.rows[2].sponsorRefundAttributionStroops='0';},
    q => {q.rows[2].status='Paid';}, q => {q.state.total_refunded='0';},
    q => {q.state.base_paid=5;}, q => {q.totals.uncommittedNativeSurplusStroops='1';},
    q => {q.state.approvals=7;}, q => {q.state.rejections=1;},
    q => {q.precomputedRejectionBonusStroops[0]='0';}, q => {q.maySign=true;},
    q => {q.paymentAuthority=true;}, q => {q.receiptProvenanceVerified=true;}, q => {q.unknown=true;}
  ]) assert.throws(() => cmp(first, rehash(last,mutation)));
  assert.throws(() => cmp(rehash(first,q=>{q.totals.observedEligibleStroops='0';}), last));
});

test('funding, vote and paid bits cannot disappear, switch sides or move between recipients', () => {
  const no = (x,y) => assert.throws(() => cmp(snapshot(100,x),snapshot(101,y)));
  no({}, {funded:false});
  no({approvals:1},{approvals:2});
  no({rejections:1},{approvals:1});
  no({base_paid:4},{base_paid:1}); // Larger paid total still loses an existing bit.
  no({...approved,tranche_paid:2},{...approved,base_paid:1});
  no({...rejected,tranche_paid:4},{...rejected,tranche_paid:1});
  no(approved,{...approved,rejections:4});
  no(approved,rejected);
  no(rejected,approved);
  no(approved,{approvals:1});
});

test('expiry, close, paid totals and sponsor attribution cannot regress', () => {
  const closed = {...expired,closed:true};
  assert.throws(() => cmp(snapshot(210,expired),snapshot(220)), /CHANGE_FINAL_DECISION/);
  assert.throws(() => cmp(snapshot(210,expired),snapshot(220,approved)), /CHANGE_FINAL_DECISION/);
  assert.throws(() => cmp(snapshot(301,closed),snapshot(302,expired)), /CHANGE_CLOSED/);
  assert.throws(() => cmp(snapshot(301,closed),snapshot(302,{...closed,base_paid:1})), /CHANGE_CLOSED/);
  const transfer = cmp(snapshot(302,closed),snapshot(303,{...closed,surplus:'15'}));
  assert.equal(transfer.settlementChanged,false);
  assert.equal(transfer.totals.delta.sponsorRefundStroops,'0');
  assert.deepEqual(transfer.exceptions.map(x=>x.code),['SURPLUS']);
});

test('review and claim ledgers are inclusive but new activity first seen after an already closed window fails', () => {
  assert.equal(cmp(snapshot(199,{funded:false}),snapshot(200,approved)).totals.delta.committedPoolStroops,'9000000');
  assert.throws(() => cmp(snapshot(200,{funded:false}),snapshot(201)), /CHANGE_DECISION_WINDOW/);
  assert.throws(() => cmp(snapshot(200),snapshot(201,approved)), /CHANGE_DECISION_WINDOW/);
  assert.throws(() => cmp(snapshot(200),snapshot(201,{approvals:2})), /CHANGE_DECISION_WINDOW/);
  assert.throws(() => cmp(snapshot(200),snapshot(202,{...expired,rejections:1})), /CHANGE_DECISION_WINDOW/);
  const pay = {...approved,tranche_paid:2};
  assert.equal(cmp(snapshot(299,approved),snapshot(300,pay)).rows[1].delta.paidStroops,'3000000');
  assert.throws(() => cmp(snapshot(300,approved),snapshot(301,pay)), /CHANGE_CLAIM_WINDOW/);
  assert.throws(() => cmp(snapshot(300),snapshot(301,{base_paid:1})), /CHANGE_CLAIM_WINDOW/);
  assert.equal(cmp(snapshot(299,approved),snapshot(302,{...pay,closed:true})).totals.delta.paidStroops,'3000000');
  const passed = cmp(snapshot(300),snapshot(301));
  assert.equal(passed.totals.delta.observedEligibleStroops,'-6000000');
  assert.equal(passed.totals.delta.sponsorRefundStroops,'0');
  assert.equal(passed.totals.delta.paidStroops,'0');
  assert.deepEqual(passed.exceptions.map(x => x.code),['CHECK_CLOSE']);
});

test('approval, rejection redistribution, timeout and direct close conserve every row independently', () => {
  const yes = cmp(snapshot(90),snapshot(101,approved));
  assert.equal(yes.rows[1].delta.observedEligibleStroops,'3000000');
  assert.equal(yes.rows[1].delta.paidStroops,'0');
  const no = cmp(snapshot(90),snapshot(101,rejected));
  assert.deepEqual(no.rows.map(x=>x.delta.committedEntitlementStroops),['2000000','-3000000','1000000']);
  assert.equal(no.totals.delta.sponsorRefundStroops,'0');
  assert.equal(no.totals.delta.paidStroops,'0');
  const claimed = cmp(snapshot(100,rejected),snapshot(101,{...rejected,base_paid:5,tranche_paid:5}));
  assert.deepEqual(claimed.rows.map(x=>x.delta.paidStroops),['6000000','0','3000000']);
  assert.equal(claimed.totals.delta.paidStroops,'9000000');
  const timed = cmp(snapshot(200),snapshot(201,expired));
  assert.deepEqual(timed.rows.map(x=>x.delta.sponsorRefundAttributionStroops),['0','3000000','0']);
  const late = cmp(snapshot(201,expired),snapshot(301,{...expired, closed:true,base_paid:1}));
  assert.deepEqual(late.rows.map(x=>x.delta.sponsorRefundAttributionStroops),['0','0','2000000']);
  assert.equal(late.rows[0].delta.paidStroops,'4000000');
  const direct = cmp(snapshot(200),snapshot(301,{...expired,closed:true}));
  assert.equal(direct.totals.delta.sponsorRefundStroops,'9000000');
});

test('two and sixteen recipient rosters use exact integer arithmetic, including bit 15 and values above 2^53', () => {
  const two = {...policy,recipients:policy.recipients.slice(0,2),
    baseline:['9007199254740993','1'],recipient_cap:'9007199254740994'};
  const a = cmp(snapshot(100,{},two),snapshot(101,{base_paid:1},two));
  assert.equal(a.totals.delta.paidStroops,'9007199254740993');
  assert.equal(V.money(a.totals.delta.paidStroops),'900719925.4740993');
  assert.equal(V.money('-1'),'−0.0000001');
  const full = {...policy, baseline:Array(16).fill('10'), recipient_cap:'100',
    recipients:Array.from({length:16},(_,i)=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,i+1)))};
  const b = cmp(snapshot(100,{},full),snapshot(101,{base_paid:32768},full));
  assert.deepEqual(b.changedRecipientIndices,[15]);
  assert.equal(b.rows[15].delta.paidStroops,'10');
  assert.throws(()=>cmp(snapshot(101,{base_paid:32768},full),snapshot(102,{base_paid:1},full)));
});

test('changes export verifies only by rederiving the entire document with both originals', () => {
  const c = cmp(first,last), a = C.serialize(first), b = C.serialize(last), text = C.serialize(c);
  assert.equal(C.serialize(cmp(structuredClone(first), structuredClone(last))), text);
  assert.deepEqual(C.verifyExport(text,a,b),c);
  assert.deepEqual(C.verifyExport(text,J(first),b.replace(/\n/g,'\r\n')),c);
  for (const mutation of [
    x=>{x.rows[2].delta.paidStroops='1000000';}, x=>{x.exceptions=[];},
    x=>{x.receiptProvenanceVerified=true;}, x=>{x.earlier.reportSha256=last.reportSha256;},
    x=>{x.interval.throughLedgerInclusive=6450523;}, x=>{x.mayAdvance=true;}
  ]) assert.throws(()=>C.verifyExport(C.serialize(rehash(c,mutation,'changeSha256')),a,b),/CHANGE_EXPORT_MISMATCH/);
  const other = rehash(last,q=>{q.headerHash=H('other ledger header');});
  assert.throws(()=>C.verifyExport(text,a,C.serialize(other)), /CHANGE_EXPORT_MISMATCH/);
  assert.throws(()=>C.verifyExport(text,b,a));
  assert.throws(()=>C.verifyExport(text,a));
  assert.throws(()=>C.verifyExport(text,a,b.replace('{','{"ledger":6450534,')));
  assert.throws(()=>C.verifyExport(text + ' ',a,b));
  assert.throws(()=>C.parseReport(' '.repeat(C.LIMIT + 1)),/CHANGE_INPUT_SIZE/);
});

test('comparison source has no read transport, persistence, wallet or signing integration', () => {
  for (const name of ['operator-state-change.cjs','operator-state-change-view.cjs']) {
    const text = fs.readFileSync(path.join(__dirname,'../app',name),'utf8');
    assert.doesNotMatch(text,/\b(?:fetch|WebSocket|XMLHttpRequest|localStorage|sessionStorage|TransactionBuilder|signTransaction|simulateTransaction|sendTransaction)\b/);
  }
});
