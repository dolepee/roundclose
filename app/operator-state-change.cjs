'use strict';

// Compares two exported operator reports. No clock, storage, provider, receipt
// lookup or execution path. Amounts and signed differences are integer strings.
const {createHash} = require('node:crypto');
const {verifyReport} = require('./operator-state-reconciliation.cjs');
const J = JSON.stringify;
const H = value => createHash('sha256').update(J(value)).digest('hex');
const check = (value, code) => { if (!value) throw Error(code); };
const LIMIT = 131072;
const serialize = value => J(value, null, 2) + '\n';

// The inspector exports ordered pretty JSON. Also accept its exact compact form.
// Re-serialization prevents duplicate object keys and ambiguous number spellings.
function parseReport(raw) {
  check(typeof raw === 'string' && raw.length > 0 && raw.length <= LIMIT, 'CHANGE_INPUT_SIZE');
  const text = raw.replace(/\r\n/g, '\n').trim();
  const report = JSON.parse(text);
  check(text === J(report) || text === J(report, null, 2), 'CHANGE_REPORT_ENCODING');
  return report;
}

// Match a report to its own source fields, just as for an exported award notice.
// This verifies consistency only. A digest cannot authenticate who made a file.
// The report supplies every field. Checking its accounting does not establish
// who supplied the file or whether it was included in a ledger.
function viewFromReport(report) {
  const q = report, t = q?.totals, s = q?.state;
  check(q?.schema === 'roundclose/operator-state-report/v1' && t && s &&
    typeof q.headerHash === 'string' && typeof q.reportSha256 === 'string' &&
    typeof q.round === 'string' && q.round !== q.policy?.asset, 'CHANGE_REPORT');
  const view = {
    schema: 'roundclose/read-only-state/v1', network: q.network, round: q.round,
    wasmHash: q.wasmHash, ledger: q.ledger, hash: q.headerHash, closedAt: q.closedAt,
    receiptProvenanceVerified: false, maySign: false, maySend: false, mayAdvance: false,
    funded: s.funded, closed: s.closed, state: s.decision[0],
    committedPool: t.plannedPoolStroops, paid: t.paidStroops,
    refunded: t.sponsorRefundStroops, remaining: t.remainingCommittedStroops,
    nativeBalance: t.nativeBalanceStroops, nativeSurplus: t.uncommittedNativeSurplusStroops
  };
  return {...view, reconciliation:verifyReport(q, view)};
}
function checked(report) {
  return viewFromReport(report).reconciliation;
}

function checkTransition(a, b) {
  check(a.network === b.network && a.round === b.round && a.wasmHash === b.wasmHash,
    'CHANGE_ROUND');
  check(J(a.policy) === J(b.policy) &&
    J(a.precomputedRejectionBonusStroops) === J(b.precomputedRejectionBonusStroops),
    'CHANGE_POLICY');
  check(b.ledger > a.ledger, 'CHANGE_LEDGER_ORDER');
  check(b.headerHash !== a.headerHash && Date.parse(b.closedAt) > Date.parse(a.closedAt),
    'CHANGE_HEADERS');

  const x = a.state, y = b.state, p = a.policy;
  check(!x.closed || J(x) === J(y), 'CHANGE_CLOSED');
  check(!x.funded || y.funded, 'CHANGE_UNFUNDED');
  const votesChanged = x.approvals !== y.approvals || x.rejections !== y.rejections;
  const claimsChanged = x.base_paid !== y.base_paid || x.tranche_paid !== y.tranche_paid;
  if (x.decision[0] !== 'Pending') {
    check(y.decision[0] === x.decision[0] && !votesChanged, 'CHANGE_FINAL_DECISION');
  }
  for (const mask of ['approvals', 'rejections', 'base_paid', 'tranche_paid']) {
    check((x[mask] & y[mask]) === x[mask], 'CHANGE_BIT_REGRESSION');
  }
  // Both snapshots are end-of-ledger. The first possible action is A + 1.
  // A later observation past a cutoff is fine if the interval crossed it.
  if (a.ledger >= p.decision_end) {
    check(x.funded === y.funded && !votesChanged, 'CHANGE_DECISION_WINDOW');
  }
  if (a.ledger >= p.claim_end) check(!claimsChanged, 'CHANGE_CLAIM_WINDOW');
}

function observation(q) {
  return {
    reportSha256: q.reportSha256, ledger: q.ledger, headerHash: q.headerHash,
    ledgerClosedAt: q.closedAt, state: q.state,
    nativeBalanceStroops: q.totals.nativeBalanceStroops,
    uncommittedNativeSurplusStroops: q.totals.uncommittedNativeSurplusStroops
  };
}

function amounts(r) {
  return {
    committedEntitlementStroops: r.committedEntitlementStroops,
    basePaidStroops: r.basePaidStroops, tranchePaidStroops: r.tranchePaidStroops,
    paidStroops: r.paidStroops,
    sponsorRefundAttributionStroops: r.sponsorRefundAttributionStroops,
    remainingCommittedStroops: r.remainingCommittedStroops,
    baseEligibleStroops: r.observedBaseEligibleStroops,
    trancheEligibleStroops: r.observedTrancheEligibleStroops,
    observedEligibleStroops: String(BigInt(r.observedBaseEligibleStroops) +
      BigInt(r.observedTrancheEligibleStroops))
  };
}

function totals(t) {
  const {committedPoolStroops, paidStroops, sponsorRefundStroops,
    remainingCommittedStroops, observedEligibleStroops} = t;
  return {committedPoolStroops, paidStroops, sponsorRefundStroops,
    remainingCommittedStroops, observedEligibleStroops};
}

function difference(before, after) {
  const delta = {};
  for (const k of Object.keys(before)) delta[k] = String(BigInt(after[k]) - BigInt(before[k]));
  return {before, after, delta};
}

function recipient(a, b) {
  const change = difference(amounts(a), amounts(b)), d = change.delta;
  check(BigInt(d.paidStroops) >= 0n && BigInt(d.sponsorRefundAttributionStroops) >= 0n,
    'CHANGE_ROW_REGRESSION');
  check(BigInt(d.committedEntitlementStroops) === BigInt(d.paidStroops) +
    BigInt(d.sponsorRefundAttributionStroops) + BigInt(d.remainingCommittedStroops),
    'CHANGE_ROW_CONSERVATION');
  return {
    index: a.index, recipient: a.recipient, lane: a.lane,
    changed: a.status !== b.status || Object.values(d).some(v => v !== '0'),
    beforeStatus: a.status, afterStatus: b.status, ...change
  };
}

function reconcile(rows, delta) {
  for (const [key, rowKey] of [
    ['committedPoolStroops', 'committedEntitlementStroops'],
    ['paidStroops', 'paidStroops'],
    ['sponsorRefundStroops', 'sponsorRefundAttributionStroops'],
    ['remainingCommittedStroops', 'remainingCommittedStroops'],
    ['observedEligibleStroops', 'observedEligibleStroops']
  ]) {
    const sum = rows.reduce((v, r) => v + BigInt(r.delta[rowKey]), 0n);
    check(sum === BigInt(delta[key]), 'CHANGE_SUMS');
  }
}

// Work items describe the second snapshot, including outstanding exceptions
// that did not change. Never turn an expired award into an action to pay it.
function exceptions(q, rows) {
  const list = [], p = q.policy, s = q.state;
  const add = (code, index, amountStroops, action) =>
    list.push({code, index, amountStroops, action});
  if (!s.funded) {
    add('UNFUNDED', null, q.totals.plannedPoolStroops,
      q.ledger >= p.decision_end ? 'Record the funding window as ended. No award was committed.'
        : 'Confirm funding in a newer observation before treating any award as committed.');
  }
  for (const r of rows) {
    const after = r.after, refund = r.delta.sponsorRefundAttributionStroops;
    if (refund !== '0') {
      add('SPONSOR_REFUND', r.index, refund,
        'Reconcile this share against the fixed sponsor’s pool refund. Keep it out of recipient payments.');
    }
    if (after.observedEligibleStroops !== '0') {
      add('ELIGIBLE', r.index, after.observedEligibleStroops, q.ledger === p.claim_end
        ? 'The last claim ledger has closed. Check the next observation for an unclaimed amount.'
        : 'Check a newer observation and the claim cutoff before contacting the recipient.');
    }
    if (s.funded && s.decision[0] === 'Pending' && r.lane === 'held' && q.ledger <= p.claim_end) {
      add('PENDING', r.index, after.remainingCommittedStroops, q.ledger >= p.decision_end
        ? 'The review window has ended. Look for expiry or close evidence.'
        : 'Check the recorded votes and follow up with the designated reviewers.');
    }
  }
  if (s.funded && !s.closed && q.ledger > p.claim_end) {
    add('CHECK_CLOSE', null, q.totals.remainingCommittedStroops,
      'The claim cutoff has passed. Look for a later close and reconcile any sponsor transfer.');
  }
  const surplus = q.totals.uncommittedNativeSurplusStroops;
  if (surplus !== null && surplus !== '0') {
    add('SURPLUS', null, surplus, 'Track the uncommitted balance separately from awards and refunds.');
  }
  return list;
}

function compareReports(earlier, later) {
  const a = checked(earlier), b = checked(later);
  checkTransition(a, b);
  const rows = a.rows.map((r, i) => recipient(r, b.rows[i]));
  const money = difference(totals(a.totals), totals(b.totals));
  reconcile(rows, money.delta);
  const changedRecipientIndices = rows.filter(r => r.changed).map(r => r.index);
  const report = {
    schema: 'roundclose/operator-state-change/v1', network: a.network,
    round: a.round, wasmHash: a.wasmHash, policy: a.policy,
    precomputedRejectionBonusStroops: a.precomputedRejectionBonusStroops,
    earlier: observation(a), later: observation(b),
    interval: {afterLedgerExclusive: a.ledger, throughLedgerInclusive: b.ledger},
    settlementChanged: J(a.state) !== J(b.state) || changedRecipientIndices.length > 0,
    changedRecipientIndices, totals: money, rows, exceptions: exceptions(b, rows),
    scope: 'State differences between two supplied reports. Ledger close times identify observations only. Refund shares are accounting attribution to the fixed sponsor. No event time, receipt or present eligibility is established.',
    receiptProvenanceVerified: false, ledgerEntryInclusionProven: false,
    paymentAuthority: false, maySign: false, maySend: false, mayAdvance: false,
    digestScope: 'SHA-256 of ordered compact JSON before changeSha256. Verify by rebuilding with both separate source reports.'
  };
  return {...report, changeSha256: H(report)};
}

function verifyExport(exportText, earlierText, laterText) {
  const expected = compareReports(parseReport(earlierText), parseReport(laterText));
  check(exportText === serialize(expected), 'CHANGE_EXPORT_MISMATCH');
  return expected;
}

module.exports = {compareReports, parseReport, viewFromReport, serialize, verifyExport, LIMIT};
