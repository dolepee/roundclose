'use strict';

// Pure organizer review. No contract address, chain observation, account control
// or authority follows from matching these two independently supplied files.
const {createHash} = require('node:crypto');
const {Address, Networks, StrKey, xdr} = require('@stellar/stellar-sdk');
const {DRAFT_LIMIT, reopenDraft} = require('./operator-model.cjs');
const {exportPracticeManifest} = require('./product-model.cjs');
const {NATIVE, createArtifact, parseArtifact} = require('./organizer-policy-artifact.cjs');

const SCHEMA = 'roundclose/organizer-round-intake/v1';
const REJECTION = 'roundclose/organizer-round-intake/v2';
// Local identity only. A saved review must be re-derived from the two source files.
const reviewedPlans = new WeakSet();
const BUFFER_LEDGERS = 120960;
const hash = raw => createHash('sha256').update(raw).digest('hex');
const digest = obj => hash(JSON.stringify(obj));
const freeze = obj => {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    for (const v of Object.values(obj)) freeze(v);
    Object.freeze(obj);
  }
  return obj;
};
function requireThat(ok, code, message) {
  if (!ok) throw Object.assign(new Error(message), {code});
}
const supported = (ok, reason) => requireThat(ok, 'UNSUPPORTED_PLAN', reason);
const rawText = (s, limit) => typeof s === 'string' && s.length > 0 && s.length <= limit &&
  Buffer.byteLength(s, 'utf8') <= limit && Buffer.from(s, 'utf8').toString('utf8') === s;

function dataField(x, k) {
  const descriptor = Object.getOwnPropertyDescriptor(x, k);
  return descriptor?.enumerable && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
}
function readInputs(input) {
  const branching = input != null && Object.hasOwn(input, 'path');
  const ok = input && Object.getPrototypeOf(input) === Object.prototype &&
    Reflect.ownKeys(input).length === (branching ? 4 : 3) && ['manifestRaw', 'artifactRaw', 'claimModes']
      .every(k => dataField(input, k) !== undefined);
  requireThat(ok, 'INTAKE_INPUTS', 'Choose both files and who will pay the fee for each claim.');
  const path = branching ? dataField(input, 'path') : null;
  requireThat(!branching || path === 'reject-all' || path === 'reject-residual',
    'INTAKE_PATH', 'Choose a supported settlement path.');
  const modes = dataField(input, 'claimModes');
  const valid = Array.isArray(modes) && Object.getPrototypeOf(modes) === Array.prototype &&
    modes.length === 2 && Reflect.ownKeys(modes).length === 3;
  const claimModes = valid && [dataField(modes, '0'), dataField(modes, '1')];
  requireThat(valid && claimModes.every(m => m === 'recipient' || m === 'reviewer-a-relay'),
    'CLAIM_MODES', 'Choose the recipient or reviewer A for each of the two claim fees.');
  return {manifestRaw:dataField(input, 'manifestRaw'), artifactRaw:dataField(input, 'artifactRaw'), claimModes, path};
}

// Match the exact saved manifest, ignoring only whitespace outside JSON
// strings. Re-export through the product model without starting a practice
// session or consuming random bytes. Duplicate and hidden fields must fail.
function compact(raw) {
  let result = '', quoted = false, escape = false;
  for (const c of raw) {
    if (quoted) {
      result += c;
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') {
      result += c;
      quoted = true;
    } else if (!/[ \t\r\n]/.test(c)) result += c;
  }
  return result;
}
function manifestFrom(raw) {
  const invalid = () => requireThat(false, 'INVALID_MANIFEST',
    'Open the saved RoundClose practice manifest with its original draft and checksums.');
  if (!rawText(raw, DRAFT_LIMIT + 1024)) invalid();
  try {
    const manifest = JSON.parse(raw);
    const draft = reopenDraft(JSON.stringify(manifest.draft));
    if (!draft.preview || draft.preview.policy.claim_end === 0xffffffff) invalid();
    const canonical = exportPracticeManifest({fields:draft.data, policy:draft.preview.policy});
    if (compact(raw) !== JSON.stringify(canonical)) invalid();
    return {manifest:canonical, preview:draft.preview};
  } catch { invalid(); }
}
function artifactFrom(raw) {
  if (rawText(raw, DRAFT_LIMIT)) {
    try { return parseArtifact(raw); } catch { /* never echo input */ }
  }
  requireThat(false, 'INVALID_ARTIFACT', 'Open a complete RoundClose intended policy file with a valid checksum.');
}

// Match organizer-testnet-plan.policyDigest without importing its transaction
// planner into the browser. Soroban contracttype symbol keys are XDR-ordered.
function policyDigest(p) {
  const {ScVal, ScMapEntry, Uint64} = xdr;
  const addr = s => new Address(s).toScVal();
  const u64 = n => ScVal.scvU64(Uint64.fromString(n));
  const entries = [
    ['asset', addr(p.asset)],
    ['baseline', ScVal.scvVec(p.baseline.map(u64))],
    ['claim_end', ScVal.scvU32(p.claim_end)],
    ['decision_end', ScVal.scvU32(p.decision_end)],
    ['dispute', ScVal.scvU32(p.dispute)],
    ['recipient_cap', u64(p.recipient_cap)],
    ['recipients', ScVal.scvVec(p.recipients.map(addr))],
    ['reviewers', ScVal.scvVec(p.reviewers.map(addr))],
    ['sponsor', addr(p.sponsor)]
  ];
  const policy = ScVal.scvMap(entries.map(([key, val]) => new ScMapEntry({key:ScVal.scvSymbol(key), val})));
  return hash(policy.toXDR());
}

function stagesFor(p, pool, policyHash, modes, path, bonuses) {
  const [a,b] = p.reviewers;
  const decision = p.decision_end, claim = p.claim_end;
  const stage = (ordinal, name, method, index, role, actor, destination, destinationKind,
    amountStroops, authorization, argumentList, through, condition) => ({
      ordinal, stage:name, method, index, role, actor, feePayer:actor, destination,
      destinationKind, amountStroops, asset:p.asset, authorization, argumentList,
      allowed:{after:method === 'close' ? claim : null, through}, condition
    });
  const award = (ordinal, index, condition) => stage(ordinal, index === 0 ? 'clear' : 'held',
    index === 0 ? 'claim_base' : 'claim_tranche', index, modes[index], modes[index] === 'recipient'
      ? p.recipients[index] : a, p.recipients[index], 'recipient', p.baseline[index], 'none',
    [{type:'u32', value:index}], claim, condition);
  const vote = (ordinal, index, actor) => stage(ordinal, index === 0 ? 'reviewer-a' : 'reviewer-b',
    'approve', index, 'reviewer', actor, null, 'none', '0', 'reviewer-only',
    [{type:'address', value:actor}], decision, index === 0
      ? 'Reviewer A would cast the first approval while the dispute is pending.'
      : 'Reviewer B would provide a second matching approval. Voting moves no funds.');
  const initial = [
    stage(0, 'deploy', 'deploy', null, 'sponsor', p.sponsor, null, 'none', '0', 'source-create-v2',
      [{type:'policy', value:policyHash}], decision - 1,
      'The sponsor would create a round for this exact policy. No round address is assigned here.'),
    stage(1, 'fund', 'fund', null, 'sponsor', p.sponsor, null, 'future-round', pool,
      'sponsor-and-native-transfer', [], decision,
      'The sponsor would fund the verified, unfunded round with the full pool.'),
    award(2, 0, 'Once funded, the first clear award can be claimed once without a vote.')
  ];
  if (path) {
    // The path records what the participants intend to do. It cannot compel
    // votes, withhold another recipient's claim or redirect any payment.
    const steps = initial;
    const claimFor = (index, name, method, value, condition) => {
      const mode = modes[index === 0 ? 0 : 1];
      const recipient = p.recipients[index];
      steps.push(stage(steps.length, name, method, index, mode, mode === 'recipient' ? recipient : a,
        recipient, 'recipient', value, 'none', [{type:'u32', value:index}], claim, condition));
    };
    claimFor(2, 'clear-3', 'claim_base', p.baseline[2],
      'The third recipient’s original clear award has been available since funding.');
    for (const [index, actor] of [a,b].entries()) {
      steps.push(stage(steps.length, index === 0 ? 'reviewer-a' : 'reviewer-b', 'reject', index,
        'reviewer', actor, null, 'none', '0', 'reviewer-only', [{type:'address', value:actor}], decision,
        index === 0 ? 'Reviewer A would cast one rejection. The held award would remain pending.' :
        'A second rejection would make both clear recipients eligible for their fixed bonuses. Voting moves no funds.'));
    }
    const full = path === 'reject-all';
    if (full) claimFor(0, 'bonus-1', 'claim_tranche', bonuses[0],
      'The first recipient can collect the rejection bonus separately from the clear award.');
    claimFor(2, 'bonus-3', 'claim_tranche', bonuses[2],
      'The third recipient can collect the rejection bonus separately from the clear award.');
    steps.push(stage(steps.length, 'close-after-claim-cutoff', 'close', null, 'reviewer-a-close', a,
      full ? null : p.sponsor, full ? 'none' : 'sponsor', full ? '0' : bonuses[0], 'none', [], null,
      full ? 'After the claim cutoff, close the fully paid round. No funds would move.' :
      'The first bonus remains claimable through the cutoff. Only if it stays unclaimed would close return it to the fixed sponsor.'));
    return steps;
  }
  return [
    ...initial,
    vote(3, 0, a),
    vote(4, 1, b),
    award(5, 1, 'Two approvals would make the held award claimable once by the cutoff.'),
    stage(6, 'close-after-claim-cutoff', 'close', null, 'reviewer-a-close', a, p.sponsor,
      'sponsor', p.baseline[2], 'none', [], null,
      'The third award stays claimable through the cutoff. This refund assumes only that award remains unclaimed. Someone must call close afterward.')
  ];
}

function reviewPlan(input) {
  const {manifestRaw, artifactRaw, claimModes, path} = readInputs(input);
  const {manifest, preview} = manifestFrom(manifestRaw);
  const artifact = artifactFrom(artifactRaw);
  const fromDraft = createArtifact(preview.policy, 'practice-manifest');
  requireThat(artifact.origin === 'practice-manifest' && JSON.stringify(artifact) === JSON.stringify(fromDraft),
    'POLICY_MISMATCH', 'Choose the intended policy exported from this practice plan.');
  const p = artifact.policy;
  supported(manifest.draft.provenance === 'entered-draft',
    'The example remains available in practice. Enter your own public roster for this review.');
  supported(p.asset === NATIVE && artifact.network === 'Stellar Testnet',
    'This review covers native test XLM only. Other assets remain available in planning.');
  supported(p.recipients.length === 3 && p.reviewers.length === 3 && p.dispute === 1,
    'This review needs three recipients with the second award held. Your plan can still be used in practice.');
  const roster = [p.sponsor, ...p.reviewers, ...p.recipients];
  supported(new Set(roster).size === 7 && roster.every(a => /^[A-Z2-7]{56}$/.test(a) &&
    StrKey.encodeEd25519PublicKey(StrKey.decodeEd25519PublicKey(a)) === a),
    'Use seven distinct, canonical public account addresses.');
  const pool = p.baseline.reduce((sum, amount) => sum + BigInt(amount), 0n);
  const cap = BigInt(p.recipient_cap);
  supported(cap > 0n && p.baseline.every(v => BigInt(v) > 0n && BigInt(v) <= cap) &&
    pool <= (1n << 63n) - 1n && String(pool) === artifact.branches.pool,
    'The native pool must fit in a Stellar account balance and every award must fit within the cap.');
  supported(p.claim_end <= 0xffffffff - BUFFER_LEDGERS,
    'The claim cutoff leaves too little ledger range for the required storage lifetime.');
  const bonuses = artifact.branches.rows.map(row => row.rejectionBonus);
  if (path) requireThat(bonuses[1] === '0' && BigInt(bonuses[0]) > 0n && BigInt(bonuses[2]) > 0n &&
    BigInt(bonuses[0]) + BigInt(bonuses[2]) === BigInt(p.baseline[1]) &&
    [0,2].every(i => BigInt(bonuses[i]) + BigInt(p.baseline[i]) <= cap),
    'BONUSES', 'The guided rejection path requires two positive bonuses, one for each clear recipient.');
  const binding = {schema:path ? REJECTION : SCHEMA, manifestRawSha256:hash(manifestRaw),
    artifactRawSha256:hash(artifactRaw), claimModes, ...(path ? {path} : {})};
  const policyHash = policyDigest(p);
  const body = {
    ...binding, inputSha256:digest(binding), artifactBodySha256:artifact.artifactSha256,
    scope:path ? 'Offline review of a proposed rejection path. No votes, transfers or account ownership are established.' :
      'Offline review of a proposed approval path. No votes, transfers or account ownership are established.',
    network:artifact.network, networkPassphrase:Networks.TESTNET, title:preview.title,
    policy:p, policyDigest:policyHash, planningLedger:Number(manifest.draft.fields.now),
    decisionThrough:p.decision_end, claimThrough:p.claim_end, requiredLiveUntil:p.claim_end + BUFFER_LEDGERS,
    poolStroops:String(pool), capStroops:p.recipient_cap,
    unclaimedIndex:path ? (path === 'reject-all' ? null : 0) : 2, unclaimedIsIntentOnly:true,
    conditionalRefundStroops:path ? (path === 'reject-all' ? '0' : bonuses[0]) : p.baseline[2],
    stages:stagesFor(p, String(pool), policyHash, claimModes, path, bonuses),
    round:null, receiptCount:0, offlineOnly:true, ACTUAL_ENABLED:false, transportEnabled:false,
    currentAuthority:false, ownershipVerified:false, currentEligibilityVerified:false,
    liveStateVerified:false, receiptProvenanceVerified:false, paymentAuthority:false,
    ...(path ? {ledgerEntryInclusionProven:false} : {}),
    mayAdvance:false, mayQuote:false, mayPrepare:false, maySimulate:false, maySign:false, maySend:false,
    mayDeploy:false, mayFund:false
  };
  const reviewed = freeze({...body, reviewSha256:digest(body)});
  reviewedPlans.add(reviewed);
  return reviewed;
}

// Compare ordinary data properties directly. A JSON digest alone would accept
// ignored fields, getter substitutions, sparse arrays and alternate numeric types.
function sameData(actual, expected) {
  if (expected === null || typeof expected !== 'object') return Object.is(actual, expected);
  if (!actual || typeof actual !== 'object' || Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return false;
  const keys = Reflect.ownKeys(expected), seen = Reflect.ownKeys(actual);
  if (keys.length !== seen.length) return false;
  return keys.every((k, i) => {
    const d = Object.getOwnPropertyDescriptor(actual, k);
    return seen[i] === k && d && d.enumerable === Object.getOwnPropertyDescriptor(expected, k).enumerable &&
      Object.hasOwn(d, 'value') && sameData(d.value, expected[k]);
  });
}
function verifyReview(review, inputs) {
  const expected = reviewPlan(inputs);
  requireThat(sameData(review, expected), 'REVIEW_MISMATCH',
    'The review has changed. Reopen the original files and check both claim fee payers.');
  return expected;
}
module.exports = Object.freeze({reviewPlan, verifyReview, isReviewedPlan:value => reviewedPlans.has(value)});
