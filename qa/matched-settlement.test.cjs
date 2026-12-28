'use strict';
// Recheck the detailed guide against retained data only. No client, signer or transport.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const S = require('@stellar/stellar-sdk');
const {buildPacket} = require('../app/sbr7q-packet.cjs');
const {branches} = require('../app/organizer-policy-artifact.cjs');
const {deterministicRejectedBonus} = require('../app/operator-model.cjs');
const {accounting} = require('../app/round-accounting.cjs');

const read = file => fs.readFileSync(path.join(__dirname, '..', file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sum = amounts => amounts.reduce((s, n) => s + BigInt(n), 0n);
const amount = n => ((n / 10000000n) + '.' + String(n % 10000000n).padStart(7,'0')).replace(/\.?0+$/, '');
const raw = stage => JSON.parse(read('evidence/sbr7q/' + stage + '.json')).result;
const envelope = stage => S.TransactionBuilder.fromXDR(raw(stage).envelopeXdr, S.Networks.TESTNET);
const {packet} = buildPacket(); // Verifies the pinned envelopes, signatures, events and final state.
const sc = envelope('deploy').operations[0].func.createContractV2.constructorArgs[0];
const p = S.scValToNative(sc);
const policy = {...p, baseline:p.baseline.map(String), recipient_cap:String(p.recipient_cap)};
const plan = branches(policy);
const bonuses = plan.rows.map(r => BigInt(r.rejectionBonus));
const pool = BigInt(plan.pool);
const guide = read('DETAILS.md').toString();
const fees = guide.split('## Recorded network fees\n')[1].split('\n## What is not claimed')[0];
const prose = guide.split('## Who controls the held award?\n')[1].split('\n## Contract and native action code')[0];
const sections = prose.split('\n### ');
const [, native, local, comparison, issued] = sections;

test('Same historical contract, policy, role order, cap and inclusive ledgers', () => {
  assert.equal(packet.source.indexSha256, '8b8dcca4ab9af6abfda36d7a60e00e0803c03e25e4af40461fb6accdba3f4af2');
  assert.equal(hash(sc.toXDR()), JSON.parse(read('evidence/sbr7q/index.json')).policyDigest);
  assert.equal(p.asset, S.Asset.native().contractId(S.Networks.TESTNET));
  assert.equal(new Set([p.sponsor,...p.reviewers,...p.recipients]).size, 7);
  assert.deepEqual(plan.rows.map(r => r.address), packet.rows.map(r => r.recipient));
  assert.deepEqual(p.baseline, [6000000n,2000000n,1000000n]);
  assert.deepEqual([p.dispute,p.recipient_cap,p.decision_end,p.claim_end], [1,10000000n,6444031,6448351]);
  assert.equal(plan.clearBeforeDecision, '7000000');
  assert.throws(() => branches({...policy, recipient_cap:'5999999'}));
  assert.throws(() => branches({...policy, recipients:[p.recipients[0],...p.recipients.slice(0,2)]}));
  assert.throws(() => branches({...policy, decision_end:policy.claim_end}));
  assert.deepEqual(packet.rows.map(r => r.paidStroops), ['6000000','2000000','0']);
  assert.equal(packet.rows[2].refundAttribution.actualRecipient, p.sponsor);
  assert.equal(packet.rows[2].unclaimedReturnedToSponsorStroops, '1000000');
  assert.match(native, /0\.9 test XLM funded\. Of 0\.7 eligible, \*\*0\.6 was paid before either vote/);
  assert.match(native, /held recipient received 0\.2\. The sponsor recovered the unclaimed 0\.1\. Total paid was 0\.8, with zero remaining/);
  assert.match(local, /1 XLM per-recipient cap and 0\.9 pool/);
  assert.match(local, /through ledger 6,444,031\. Claims run through 6,448,351/);
});

test('Recorded totals use actual charged fees and source authorizations after funding', () => {
  const {receipts} = packet;
  const charges = receipts.map(r => S.xdr.TransactionResult.fromXDR(raw(r.stage).resultXdr, 'base64').feeCharged.toString());
  assert.deepEqual(charges, receipts.map(r => r.feeStroops));
  const after = receipts.slice(2);
  const [clear,a,b] = after;
  assert.deepEqual([a,b].map(r => (Date.parse(r.createdAt)-Date.parse(clear.createdAt))/1000), [625,3655]);
  assert.equal(b.ledger-clear.ledger, 731);
  assert.match(native, /10m 25s and 1h 00m 55s \(731 ledgers to quorum\)\. These intervals describe one run/);
  assert.deepEqual(after.map(r => r.actor), [0,0,1,0,0].map(i => p.reviewers[i]));
  for (const row of after) {
    const tx = envelope(row.stage);
    const op = tx.operations[0];
    assert.equal(tx.signatures.length, 1);
    assert.equal(tx.source, row.actor);
    assert.equal(op.source ?? tx.source, row.actor);
    const vote = row.stage.startsWith('reviewer-');
    assert.deepEqual(op.auth.map(a => a.credentials.type), vote ? ['sorobanCredentialsSourceAccount'] : []);
    if (vote) assert.deepEqual(op.func.invokeContract.args.map(S.scValToNative), [row.actor]);
  }
  assert.deepEqual([receipts.length,after.length,sum(charges),sum(charges.slice(2))], [7,5,656879n,31934n]);
  const feeRow=fees.split('\n').find(line=>line.startsWith('| [SBR7Q'));
  const feeCells=feeRow.split('|').map(x=>x.trim().replace(/\*\*/g,''));
  assert.deepEqual(feeCells.slice(2,7), [
    amount(9000000n), amount(BigInt(charges[0])), amount(BigInt(charges[1])),
    amount(sum(charges.slice(2))), amount(sum(charges))
  ]);
  assert.match(native, /operator-controlled reviewer accounts/);
  assert.match(native, /neither the sponsor nor recipients supplied a further transaction signature for those operations/);
  assert.match(native, /reviewer accounts were the transaction signers and fee payers/);
  assert.match(fees, /exclude original WASM upload and provisioning of role accounts/);
});

const cases = [
  ['Approve','approval','Approved',2,8000000n,1000000n],
  ['Reject','rejection','Rejected',1,7714286n,1285714n],
  ['Timeout','timeout','Expired',0,6000000n,3000000n]
];
test('One claim pattern gives exact end totals under all three outcomes', () => {
  // With a non-binding cap the 6:1 share has a single residual stroop, awarded to row 1.
  const tranche = p.baseline[p.dispute];
  assert.deepEqual(bonuses, [tranche * 6n / 7n + 1n,0n,tranche / 7n]);
  assert.equal(sum(bonuses), tranche);
  assert.ok(plan.rows.every(row => BigInt(row.rejection) < p.recipient_cap));
  const rows = local.split('\n').filter(line => /^\| (Approve|Reject|Timeout) /.test(line));
  assert.equal(rows.length, 3);
  for (const [i,[label,branch,decision,bits,paid,refunded]] of cases.entries()) {
    const eligible = plan.rows.map(row => BigInt(row[branch]));
    const expiry = branch === 'timeout' ? tranche : 0n;
    assert.ok(eligible.every(n => n >= 0n && n <= p.recipient_cap));
    assert.equal(sum(eligible) + expiry, pool);
    assert.equal(eligible[0] + eligible[1], paid); // Third address stays unclaimed, including any bonus.
    assert.equal(eligible[2] + expiry, refunded);
    assert.equal(paid + refunded, 9000000n);
    const state = {funded:true, closed:true, decision, approvals:i === 0 ? 3 : 0, rejections:i === 1 ? 3 : 0,
      base_paid:1, tranche_paid:bits, total_paid:paid, total_refunded:refunded};
    const check = (ledger, overrides={}) => accounting({policy, state:{...state,...overrides}, bonuses, pool, ledger});
    assert.equal(check(p.claim_end + 1).remaining, 0n);
    assert.throws(() => check(p.claim_end)); // Close is strictly after the claim cutoff.
    assert.throws(() => check(p.claim_end + 1, {total_refunded: refunded - 1n}));
    assert.throws(() => check(p.claim_end + 1, {base_paid:5})); // Recipient 3 was not paid.
    const open = {closed:false, total_refunded:expiry};
    assert.equal(check(p.claim_end, open).claimable, true);
    if (expiry) {
      assert.throws(() => check(p.decision_end, open));
      assert.equal(check(p.decision_end + 1, open).claimable, true);
    }
    const cells = rows[i].split('|').map(s => s.trim());
    assert.deepEqual([cells[1],cells[3],cells[4]], [label,amount(paid),amount(refunded)]);
  }
  assert.match(local, /Approve \| Recipient 2 claims 0\.2/);
  assert.match(local, /Timeout \| Sponsor receives 0\.2 on expiry plus 0\.1 at close/);
  assert.match(local, /Recipient 1 claims 0\.1714286\. Recipient 3 leaves 0\.0285714 unclaimed/);
  assert.match(local, /Only approval occurred on SBR7Q/);
  assert.match(local, /covers another round/);
});

test('The separate issued-test projection conserves every unit under the recorded 5 RCUSD cap', () => {
  const bytes = read('evidence/rcusd-dec18/proof.json');
  assert.equal(hash(bytes),'b5320b2f9427970a267da6b2142f1c62b18686616c62b780b4c704216f382a99');
  const q = JSON.parse(bytes);
  assert.deepEqual([q.network,q.asset,q.unitScale,q.disputedSlot],['Stellar Testnet','RCUSD',7,13]);
  assert.notEqual(q.roundContract, packet.round);
  assert.notEqual(q.assetContract, p.asset);
  const base = q.baseUnits.map(BigInt), held = q.disputedSlot - 1, cap = 50000000n;
  const [fund,fixed,votes,credits] = ['fund','fixed','vote','credit'].map(k => q.receipts.filter(r => r.kind === k));
  assert.deepEqual([fund.length,fixed.length,votes.length,credits.length,q.receipts.length], [1,15,2,12,30]);
  assert.equal(new Set(q.receipts.map(r => r.hash)).size, 30);
  assert.ok(fixed.every(r => r.ledger < votes[0].ledger && r.ledger > fund[0].ledger));
  assert.ok(votes[0].ledger < votes[1].ledger && credits.every(r => r.ledger > votes[1].ledger));
  assert.notEqual(votes[0].reviewer, votes[1].reviewer); // Aliases only.
  function bySlot(group) {
    const cells = base.map(() => 0n);
    for (const r of group) {
      const i = r.slot - 1;
      assert.ok(i !== held && cells[i] === 0n && BigInt(r.units) > 0n);
      cells[i] = BigInt(r.units);
    }
    return cells;
  }
  const clear = bySlot(fixed), extra = bySlot(credits);
  assert.deepEqual(clear, base.map((n,i) => i === held ? 0n : n));
  assert.deepEqual(extra, deterministicRejectedBonus(base, held, cap));
  assert.deepEqual([sum(clear),sum(extra),sum(base)], [485853100n,14146900n,500000000n]);
  assert.equal(sum(clear) + sum(extra), BigInt(fund[0].units));
  assert.equal(sum(extra), base[held]);
  assert.equal(clear[held] + extra[held], 0n);
  assert.equal(clear.filter((n,i) => n === cap && extra[i] === 0n).length, 3);
  assert.deepEqual([clear[3], extra[3], sum(extra)-extra[3]], [49879300n,120700n,14026200n]);
  assert.equal(clear.filter((n,i) => n < cap && n + extra[i] === cap).length, 1);
  assert.ok(clear.every((n,i) => n + extra[i] <= cap));
  assert.throws(() => bySlot([...credits,credits[0]]));
  assert.throws(() => bySlot([{...credits[0],slot:q.disputedSlot}]));
  assert.match(issued, /48\.58531 preceded two reject votes\. Twelve fixed bonus credits added 1\.41469 for \*\*50 paid, zero refunded and zero committed remainder/);
  assert.match(issued, /5 RCUSD cap with 4\.98793 plus 0\.01207\. The other eleven credits shared 1\.40262\. Three already capped received zero bonus\. The disputed recipient received zero/);
});

test('Historical archive statements remain attributed and separate from native receipts and model', () => {
  assert.deepEqual(sections.slice(1).map(s => s.split('\n')[0]), [
    'HISTORICAL TESTNET · Native XLM approval', 'LOCAL MODEL · Same roster and claims',
    'DOCUMENTED COMPARATOR · Same terms, different controls', 'HISTORICAL TESTNET · Separate RCUSD rejection'
  ]);
  assert.doesNotMatch(native + local, /RCUSD|USDC|28 of 32/);
  assert.match(issued, /self-issued test RCUSD, separate from native XLM and USDC/);
  assert.match(issued, /archive reported 38 successful receipts/);
  assert.match(issued, /supplemental check matched 28 of 32 targeted signed envelopes\. Four were unavailable/);
  assert.match(issued, /no separate close proof or current-state verification/);
  const note = read('evidence/rcusd-dec18/README.md').toString();
  assert.match(note, /28 of 32 targeted signed transaction receipts/);
  assert.match(note, /four unavailable requests/);
  assert.match(note, /not evidence of a separate `close` transaction/);
  assert.doesNotMatch(issued, /sponsor or recipient contract approval signatures/);
});

test('Compare strong alternatives with their control trade-offs and no invented performance data', () => {
  for (const url of [
    'https://stellar.org/solutions/payroll-and-disbursements',
    'https://developers.stellar.org/docs/build/guides/transactions/claimable-balances',
    'https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-types',
    'https://www.trustlesswork.com/escrow-times/news-v2-testnet',
    'https://boundless.userjot.com/updates/p/grants-on-boundless',
    'https://gov.gitcoin.co/t/proposal-remove-ratification-requirement-for-gitcoin-grants-round-results/19068',
    'https://gov.gitcoin.co/t/proposal-ratify-the-results-of-grants-round-15-and-formally-request-the-community-multisig-holders-to-payout-matching-allocations/11593'
  ]) assert.ok(comparison.includes('](' + url + ')'));
  assert.match(comparison, /same 0\.2 hold.*both bonus amounts and the refund rules before voting/);
  assert.match(comparison, /Exact ledger cutoffs, reviewer decisions and capped split payments need separate coordination/);
  assert.match(comparison, /multisig .*retains discretion.*Pre-signed alternatives can constrain branches/);
  assert.match(comparison, /fixed amounts with time and Boolean predicates.*claimant authorization/);
  assert.match(comparison, /Independent milestones.*release signer and dispute resolver.*custom workflow could match/);
  assert.match(comparison, /individual payments pending checks/);
  assert.match(comparison, /reallocation rule at funding, including where excess goes when a cap binds/);
  assert.match(comparison, /do not establish buyer demand, cost or speed advantage\. No competitor fees, latency or throughput were measured/);
  assert.doesNotMatch(comparison, /\b(faster|cheaper|impossible|outperforms|guaranteed|unmatched)\b|\d+\s*(stroops|XLM|ms|seconds)/i);
});

test('The ordinary payments row links Stellar multisig and scopes preauthorization to one transaction', () => {
  const rows = comparison.split('\n').filter(line => line.startsWith('| [Independent payments]('));
  assert.equal(rows.length, 1);
  const [left,approach,ordinary,coordination,right] = rows[0].split('|').map(cell => cell.trim());
  assert.deepEqual([left,right],['','']);
  const source = 'https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig';
  assert.ok(approach.includes('[multisig and preauthorized transactions](' + source + ')'));
  assert.match(ordinary, /sender or signing group ordinarily retains discretion over the rest/);
  assert.equal(coordination, 'Pre-signed alternatives can constrain branches. Preauthorization binds a specific transaction hash. Organizers still need to coordinate mutually exclusive payouts, exact destinations, deadlines and refunds.');
});
