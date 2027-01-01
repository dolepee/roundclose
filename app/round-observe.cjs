'use strict';

// Pure, synchronous verification of one Testnet observation. There is no transport,
// clock, storage, wallet or action here. Matching headers do not establish ledger
// entry inclusion, independent operators or account control. A missing row is not
// proof of nonexistence. Callers must bind the round ID, prior receipts and budget.
const {createHash} = require('node:crypto');
const {xdr, Address, StrKey, Networks, scValToNative: native} = require('@stellar/stellar-sdk');
const {keys: roundKeys, strictJson} = require('./public-native-round-readonly.cjs');
const {NATIVE, createArtifact} = require('./organizer-policy-artifact.cjs');
const {isReviewedPlan} = require('./organizer-round-intake.cjs');
const {accounting} = require('./round-accounting.cjs');
const independent = require('./independent-wire.cjs');
const {isCommittee} = require('./round-independent.cjs');
const {canEnd,closeAt,recordedSteps,shortened} = require('./round-deadline.cjs');
const {fixedWritesFor} = require('./organizer-round-receipts.cjs');

const WASM = '23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2';
const MAX = (1n << 63n) - 1n;
const maxResponse = 1_500_000;
const observed = new WeakSet();
const H = x => createHash('sha256').update(x).digest('hex');
const digest = x => H(JSON.stringify(x));
const hex = b => Buffer.from(b.value ?? b).toString('hex');
const B = x => x.toXDR('base64');
const u32 = x => Number.isSafeInteger(x) && x > 0 && x <= 0xffffffff;
const isHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const own = (x, k) => Object.hasOwn(x, k);

class ObservationError extends Error {
  constructor(code) {
    super('Round observation stopped (' + code + ').');
    this.code = code;
  }
}
function need(ok, code) {
  if (!ok) throw new ObservationError(code);
}
function check(fn) {
  try { return fn(); }
  catch (error) {
    if (error instanceof ObservationError) throw error;
    throw new ObservationError('UNSUPPORTED_DATA');
  }
}
function exact(o, fields, code) {
  need(o && Object.getPrototypeOf(o) === Object.prototype &&
    Object.keys(o).length === fields.length && fields.every(k => own(o, k)), code);
}
function freeze(x) {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    for (const v of Object.values(x)) freeze(v);
    Object.freeze(x);
  }
  return x;
}
function frozenData(x) {
  if (!x || typeof x !== 'object') return x === null || ['number', 'string', 'boolean'].includes(typeof x);
  const array = Array.isArray(x);
  if (!Object.isFrozen(x) || Object.getPrototypeOf(x) !== (array ? Array.prototype : Object.prototype)) return false;
  const fields = Object.keys(x);
  if (array && (x.length !== fields.length || fields.some((k, i) => k !== String(i)))) return false;
  return Reflect.ownKeys(x).length === fields.length + (array ? 1 : 0) && fields.every(k => {
    const d = Object.getOwnPropertyDescriptor(x, k);
    return own(d, 'value') && frozenData(d.value);
  });
}
function decode(T, raw) {
  need(typeof raw === 'string' && raw.length > 0 && raw.length <= maxResponse, 'XDR_SIZE');
  let obj;
  try { obj = T.fromXDR(raw, 'base64'); } catch { throw new ObservationError('XDR_FORMAT'); }
  need(B(obj) === raw, 'XDR_ENCODING');
  return obj;
}

// strictJson checks duplicates and depth. Numeric JSON tokens here must also be
// canonical integers, so a rounded decimal cannot masquerade as an ID or ledger.
function parse(raw, cap) {
  let obj;
  try { obj = strictJson(raw, cap); } catch { throw new ObservationError('INVALID_JSON'); }
  for (let i = 0; i < raw.length; ++i) {
    if (raw[i] === '"') {
      for (++i; i < raw.length && raw[i] !== '"'; ++i) if (raw[i] === '\\') ++i;
    } else if (raw[i] === '-' || (raw[i] >= '0' && raw[i] <= '9')) {
      const start = i;
      while (i + 1 < raw.length && /[0-9eE+.\-]/.test(raw[i + 1])) ++i;
      const text = raw.slice(start, i + 1), n = Number(text);
      need(Number.isSafeInteger(n) && String(n) === text, 'INTEGER');
    }
  }
  return obj;
}
function rpc(raw, id) {
  const doc = parse(raw, id === 1 ? 8192 : maxResponse);
  exact(doc, ['jsonrpc','id','result'], 'RPC_FIELDS');
  need(doc.jsonrpc === '2.0' && doc.id === id && doc.result &&
    Object.getPrototypeOf(doc.result) === Object.prototype, 'RPC_RESULT');
  return doc.result;
}
function network(networkRaw) {
  return check(() => {
    const v = rpc(networkRaw, 1), friendbot = own(v, 'friendbotUrl');
    exact(v, ['passphrase', 'protocolVersion', ...(friendbot ? ['friendbotUrl'] : [])], 'NETWORK_FIELDS');
    need(v.passphrase === Networks.TESTNET && v.protocolVersion === 30 &&
      (!friendbot || ['https://friendbot.stellar.org','https://friendbot.stellar.org/'].includes(v.friendbotUrl)),
      'TESTNET_PROTOCOL');
    return freeze(v);
  });
}
function batch(batchRaw) {
  const v = rpc(batchRaw, 2);
  exact(v, ['latestLedger','entries'], 'BATCH_FIELDS');
  need(u32(v.latestLedger) && Array.isArray(v.entries) && [10,11,12].includes(v.entries.length), 'BATCH');
  return v;
}
function ledger(batchRaw) {
  return check(() => batch(batchRaw).latestLedger);
}

function anchor(checkpointRaw, horizonRaw, nowMs) {
  const cp = rpc(checkpointRaw, 3), h = parse(horizonRaw, 100000);
  exact(cp, ['ledgers','latestLedger','latestLedgerCloseTime','oldestLedger','oldestLedgerCloseTime','cursor'],
    'CHECKPOINT_FIELDS');
  // The requested point is the single selected ledger, not the RPC server's
  // moving head. A close may occur between getLedgerEntries/getLatestLedger
  // and getLedgers. Keep the exact point and cursor, then verify its header
  // against Horizon; inspect() and transport.clock() independently bind L
  // to the original batch or clock lookup. Never replace it with the new head.
  need(Array.isArray(cp.ledgers) && cp.ledgers.length === 1, 'CHECKPOINT_LEDGER');
  const item = cp.ledgers[0];
  exact(item, ['hash','sequence','ledgerCloseTime','headerXdr','metadataXdr'], 'CHECKPOINT_ENTRY');
  const L = item.sequence;
  need(u32(L) && u32(cp.oldestLedger) && u32(cp.latestLedger) &&
    cp.oldestLedger <= L && L <= cp.latestLedger && cp.cursor === String(L), 'CHECKPOINT_LEDGER');
  need(h && !own(h, '_embedded') && h.sequence === L && h.protocol_version === 30, 'HORIZON_POINT');
  const header = decode(xdr.LedgerHeader, h.header_xdr);
  const hash = H(header.toXDR()), seconds = Number(header.scpValue.closeTime), closedAtMs = seconds * 1000;
  need(header.ledgerVersion === 30 && header.ledgerSeq === L && u32(header.baseReserve) &&
    h.id === hash && h.hash === hash && h.prev_hash === hex(header.previousLedgerHash) &&
    h.base_reserve_in_stroops === header.baseReserve && h.base_fee_in_stroops === header.baseFee &&
    h.max_tx_set_size === header.maxTxSetSize, 'HORIZON_HEADER');
  need(u32(seconds) && h.closed_at === new Date(closedAtMs).toISOString().replace('.000Z','Z') &&
    item.ledgerCloseTime === String(seconds) &&
    u32(cp.latestLedgerCloseTime) && (cp.latestLedger === L ? cp.latestLedgerCloseTime === seconds :
      cp.latestLedgerCloseTime > seconds) &&
    u32(cp.oldestLedgerCloseTime) && (cp.oldestLedger === L ? cp.oldestLedgerCloseTime === seconds :
      cp.oldestLedgerCloseTime < seconds), 'CLOSE_TIME');
  need(Number.isSafeInteger(nowMs) && nowMs - closedAtMs >= -2000 && nowMs - closedAtMs <= 35000 &&
    nowMs - cp.latestLedgerCloseTime * 1000 >= -2000, 'STALE_OBSERVATION');
  const history = decode(xdr.LedgerHeaderHistoryEntry, item.headerXdr);
  need(item.hash === hash && hex(history.hash) === hash && B(history.header) === h.header_xdr,
    'CHECKPOINT_HEADER');
  const meta = decode(xdr.LedgerCloseMeta, item.metadataXdr);
  need(meta.type === 'v2' && B(meta.v2.ledgerHeader) === item.headerXdr, 'CHECKPOINT_METADATA');
  return {ledger:L, hash, closedAtMs, baseReserve:header.baseReserve};
}
function inspectClock({networkRaw, checkpointRaw, horizonRaw, nowMs}) {
  return check(() => {
    network(networkRaw);
    const {ledger, hash, closedAtMs} = anchor(checkpointRaw, horizonRaw, nowMs);
    return freeze({ledger, hash, closedAtMs});
  });
}

const sc = xdr.ScVal;
const sym = s => sc.scvSymbol(s);
const account = id => new Address(id).toScVal();
const uint = n => sc.scvU32(n);
const amount = n => sc.scvU64(xdr.Uint64.fromString(String(n)));
const vector = a => sc.scvVec(a);
const record = fields => sc.scvMap(Object.keys(fields).sort().map(k =>
  new xdr.ScMapEntry({key:sym(k), val:fields[k]})));
const identity = () => sc.scvLedgerKeyContractInstance();
const accountKey = id => B(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({
  accountId:new Address(id).toScAddress().accountId
})));
const archivalKey = B(xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({
  configSettingId:xdr.ConfigSettingId.configSettingStateArchival
})));

// Reconstruct the only supported call order from the reviewed branch. A vote
// index identifies a reviewer, while a claim index identifies a recipient.
// In the rejection paths the second selected payer covers recipient 2, not 1.
function verifyStages(plan, p, bonuses, reject) {
  const modes = plan.claimModes;
  need(Array.isArray(modes) && modes.length === 2 &&
    modes.every(m => ['recipient','reviewer-a-relay'].includes(m)), 'PAYER_MODES');
  const vote = reject ? 'reject' : 'approve';
  const calls = [['deploy','deploy',null], ['fund','fund',null], ['clear','claim_base',0]];
  if (reject) calls.push(['clear-3','claim_base',2]);
  calls.push(['reviewer-a',vote,0], ['reviewer-b',vote,1]);
  if (reject) {
    if (plan.path === 'reject-all') calls.push(['bonus-1','claim_tranche',0]);
    calls.push(['bonus-3','claim_tranche',2]);
  } else calls.push(['held','claim_tranche',1]);
  calls.push(['close-after-claim-cutoff','close',null]);
  need(Array.isArray(plan.stages) && plan.stages.length === calls.length, 'PLAN_STAGES');
  for (const [i, [name, method, index]] of calls.entries()) {
    const s = plan.stages[i], claim = method === 'claim_base' || method === 'claim_tranche';
    const voting = method === vote, close = method === 'close';
    const role = claim ? modes[index === 0 ? 0 : 1] : voting ? 'reviewer' : close ? 'reviewer-a-close' : 'sponsor';
    const actor = voting ? p.reviewers[index] : role === 'recipient' ? p.recipients[index] :
      role === 'sponsor' ? p.sponsor : p.reviewers[0];
    const value = claim ? (reject && method === 'claim_tranche' ? bonuses : p.baseline)[index] :
      close ? plan.conditionalRefundStroops : method === 'fund' ? plan.poolStroops : '0';
    const destination = claim ? p.recipients[index] : close && value !== '0' ? p.sponsor : null;
    const through = claim ? p.claim_end : close ? null : method === 'deploy' ? p.decision_end - 1 : p.decision_end;
    const args = method === 'deploy' ? [{type:'policy',value:plan.policyDigest}] :
      voting ? [{type:'address',value:actor}] : claim ? [{type:'u32',value:index}] : [];
    need(Object.is(s.ordinal,i) && s.stage === name && s.method === method && Object.is(s.index,index) &&
      s.actor === actor && s.feePayer === actor && s.role === role && s.destination === destination &&
      s.amountStroops === value && s.asset === NATIVE && s.allowed.through === through &&
      s.allowed.after === (close ? p.claim_end : null) && JSON.stringify(s.argumentList) === JSON.stringify(args),
      'PLAN_STAGES');
  }
}

function context(plan, round, completed, session) {
  need(plan && frozenData(plan) &&
    plan.network === 'Stellar Testnet' && plan.networkPassphrase === Networks.TESTNET &&
    plan.round === null && plan.offlineOnly === true && plan.ACTUAL_ENABLED === false &&
    plan.paymentAuthority === false && plan.maySign === false && plan.maySend === false, 'REVIEW');
  const reject = plan.schema === 'roundclose/organizer-round-intake/v2';
  const v3 = independent.isIndependent(plan);
  let replay = null;
  if (v3) {
    need(session?.plan === plan && session.round === round && Object.is(session.completed,completed), 'OTHER_ROUND');
    replay = independent.prefix(session);
    // The v3 review intentionally excludes display names so redacted files
    // retain the same terms. Only the local constructor can issue a plan.
    const {title,reviewSha256,...body} = plan;
    need(plan.path === 'independent' && plan.wasmHash === WASM && digest(body) === reviewSha256, 'REVIEW_DIGEST');
  } else {
    need(!independent.isIndependent(session?.plan), 'OTHER_ROUND');
    need(reject ? isReviewedPlan(plan) && ['reject-all','reject-residual'].includes(plan.path) :
      plan.schema === 'roundclose/organizer-round-intake/v1' && !own(plan, 'path'), 'REVIEW');
    const {reviewSha256, ...body} = plan;
    need(digest(body) === reviewSha256 && isHash(plan.manifestRawSha256) && isHash(plan.artifactRawSha256) &&
      plan.inputSha256 === digest({schema:plan.schema, manifestRawSha256:plan.manifestRawSha256,
        artifactRawSha256:plan.artifactRawSha256, claimModes:plan.claimModes,
        ...(reject ? {path:plan.path} : {})}), 'REVIEW_DIGEST');
  }
  const artifact = createArtifact(plan.policy, 'practice-manifest'), p = artifact.policy;
  const bonuses = artifact.branches.rows.map(row => row.rejectionBonus);
  const unclaimed = !reject ? 2 : plan.path === 'reject-residual' ? 0 : null;
  const refund = !reject ? p.baseline[2] : unclaimed === 0 ? bonuses[0] : '0';
  need(plan.artifactBodySha256 === artifact.artifactSha256 && p.asset === NATIVE &&
    p.recipients.length === 3 && p.dispute === 1 &&
    (v3 ? bonuses.every((b,i) => b === plan.bonusStroops[i]) :
      Object.is(plan.unclaimedIndex, unclaimed) && plan.conditionalRefundStroops === refund) &&
    (!(reject || v3) || (bonuses[1] === '0' &&
      BigInt(bonuses[0])+BigInt(bonuses[2]) === BigInt(p.baseline[1]) &&
      [0,2].every(i => BigInt(bonuses[i]) >= (isCommittee(plan) ? 0n : 1n) &&
        BigInt(bonuses[i])+BigInt(p.baseline[i]) <= BigInt(p.recipient_cap)))) &&
    plan.poolStroops === artifact.branches.pool &&
    BigInt(plan.poolStroops) <= MAX && plan.capStroops === p.recipient_cap &&
    u32(plan.planningLedger) && plan.planningLedger < p.decision_end &&
    plan.decisionThrough === p.decision_end && plan.claimThrough === p.claim_end &&
    u32(plan.requiredLiveUntil) && plan.requiredLiveUntil === p.claim_end + 120960, 'PLAN_SCOPE');
  const policySc = record({asset:account(NATIVE), baseline:vector(p.baseline.map(amount)),
    claim_end:uint(p.claim_end), decision_end:uint(p.decision_end), dispute:uint(1), recipient_cap:amount(p.recipient_cap),
    recipients:vector(p.recipients.map(account)), reviewers:vector(p.reviewers.map(account)), sponsor:account(p.sponsor)});
  need(H(policySc.toXDR()) === plan.policyDigest, 'POLICY_DIGEST');
  need(StrKey.isValidContract(round) && round !== NATIVE && new Address(round).toString() === round, 'ROUND');
  if (!v3) verifyStages(plan, p, bonuses, reject);
  let stages = v3 ? replay.history : plan.stages;
  if (!v3 && session) {
    need(session.plan === plan && session.round === round && Object.is(session.completed,completed), 'OTHER_ROUND');
    if (shortened(plan,session.proof?.stages)) {
      const proof = session.proof;
      need(fixedWritesFor(proof)?.state.closed && proof.count === completed && !session.pending &&
        proof.round === round && proof.reviewSha256 === plan.reviewSha256 &&
        proof.policyDigest === plan.policyDigest, 'RECEIPTS');
      stages = recordedSteps(plan,proof.stages);
    }
  }
  need(Number.isSafeInteger(completed) && !Object.is(completed, -0) && completed >= 0 &&
    completed <= stages.length, 'COMPLETED');
  const roster = [p.sponsor,...p.recipients,...p.reviewers], k = roundKeys(round);
  const all = [k.code,k.asset,k.round,k.balance,...roster.map(accountKey),archivalKey];
  need(new Set(all).size === 12, 'KEYS');
  return {plan, p, round, completed, roster, k, all, policySc, bonuses, reject, replay, stages, session};
}

// Always request both candidate entries. A fresh round returns only 10 rows,
// an unfunded round 11 and a funded round 12, including the zero balance at close.
function keys({plan, round, completed, session}) {
  return check(() => Object.freeze(context(plan, round, completed, session).all));
}

function entries(ctx, response) {
  const {k, all, completed, plan} = ctx, L = response.latestLedger;
  const expected = new Set(all);
  if (completed === 0) expected.delete(k.round);
  if (completed < 2) expected.delete(k.balance);
  need(L >= plan.planningLedger && response.entries.length === expected.size, 'EXPECTED_ENTRY_COUNT');
  const rows = new Map();
  for (const r of response.entries) {
    need(expected.delete(r.key), 'UNKNOWN_OR_DUPLICATE_KEY');
    const v = decode(xdr.LedgerEntryData, r.xdr);
    const contract = [k.code,k.asset,k.round,k.balance].includes(r.key);
    exact(r, ['key','xdr','lastModifiedLedgerSeq','extXdr',...(contract ? ['liveUntilLedgerSeq'] : [])],
      'LEDGER_ENTRY_FIELDS');
    need(decode(xdr.LedgerKey, r.key).type === v.type &&
      u32(r.lastModifiedLedgerSeq) && r.lastModifiedLedgerSeq <= L &&
      decode(xdr.LedgerEntryExt, r.extXdr).type === 'v0', 'LEDGER_ENTRY');
    rows.set(r.key, {row:r, value:v});
  }
  need(expected.size === 0, 'MISSING_KEY');
  const cfg = rows.get(archivalKey).value.configSetting;
  need(cfg.type === 'configSettingStateArchival', 'ARCHIVAL_KEY');
  const {maxEntryTtl, minTemporaryTtl, minPersistentTtl} = cfg.stateArchivalSettings;
  need(u32(maxEntryTtl) && u32(minTemporaryTtl) && u32(minPersistentTtl) &&
    minTemporaryTtl <= maxEntryTtl && minPersistentTtl <= maxEntryTtl &&
    plan.requiredLiveUntil - L < maxEntryTtl, 'ARCHIVAL_WINDOW');
  for (const {row} of rows.values()) if (own(row, 'liveUntilLedgerSeq')) {
    const ttl = row.liveUntilLedgerSeq;
    need(u32(ttl) && ttl >= L && ttl - L < maxEntryTtl, 'ENTRY_LIFETIME');
  }
  const code = rows.get(k.code);
  need(hex(code.value.contractCode.hash) === WASM && H(code.value.contractCode.code) === WASM, 'WASM');
  const codeUntil = code.row.liveUntilLedgerSeq;
  const instanceUntil = rows.get(k.round)?.row.liveUntilLedgerSeq ?? null;
  const coverage = instanceUntil !== null && codeUntil >= plan.requiredLiveUntil &&
    instanceUntil >= plan.requiredLiveUntil;
  // Constructor execution may extend a short code lifetime. Never infer an extension
  // from a plan or simulation. Observe both lifetimes after creation, before funding.
  if (completed > 0) need(coverage, 'CODE_AND_INSTANCE_LIFETIME');
  return {rows, maxEntryTtl, codeUntil, instanceUntil, storageCoverageAtCapture:coverage,
    entrySetSha256:entrySetSha256(response)};
}
function entrySetSha256(response) {
  const ordered = response.entries.map(r =>
    [r.key, r.xdr, r.extXdr, r.lastModifiedLedgerSeq, r.liveUntilLedgerSeq ?? null])
    .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  return digest(ordered);
}
function matchesEntries(snapshot,response) {
  return observed.has(snapshot) && snapshot.ledger === response.latestLedger &&
    snapshot.entrySetSha256 === entrySetSha256(response);
}

function projectAccount(id, entry, baseReserve) {
  const a = entry.value.account;
  need(Address.fromScAddress(xdr.ScAddress.scAddressTypeAccount(a.accountId)).toString() === id &&
    a.seqNum >= 0n && a.seqNum < MAX, 'ACCOUNT_ID_OR_SEQUENCE');
  const liabs = a.ext.v1?.liabilities, sponsors = a.ext.v1?.ext.v2;
  const buying = liabs?.buying ?? 0n, selling = liabs?.selling ?? 0n;
  const reserveUnits = 2 + a.numSubEntries + (sponsors?.numSponsoring ?? 0) - (sponsors?.numSponsored ?? 0);
  const minimum = BigInt(reserveUnits) * BigInt(baseReserve);
  const spendable = a.balance - selling - minimum, credit = MAX - a.balance - buying;
  need(reserveUnits >= 0 && a.balance >= 0n && buying >= 0n && selling >= 0n &&
    spendable >= 0n && credit >= 0n, 'ACCOUNT_RESERVE_OR_LIABILITIES');
  const thresholds = [...a.thresholds.value];
  need(thresholds.length === 4 && a.signers.length <= a.numSubEntries, 'ACCOUNT_METADATA');
  return {id, sequence:String(a.seqNum), thresholds, additionalSignerWeights:a.signers.map(s => s.weight),
    masterMeetsThreshold:thresholds[0] >= Math.max(1, thresholds[1], thresholds[2]),
    balanceStroops:String(a.balance), reserveUnits:String(reserveUnits), minimumReserveStroops:String(minimum),
    sellingLiabilitiesStroops:String(selling), buyingLiabilitiesStroops:String(buying),
    spendableStroops:String(spendable), creditRoom:String(credit), modifiedLedger:entry.row.lastModifiedLedgerSeq};
}

function accountsFor(ctx, rows, baseReserve, ledger) {
  const {p, plan, roster, completed, bonuses} = ctx;
  const accounts = roster.map(id => projectAccount(id, rows.get(accountKey(id)), baseReserve));
  const byId = new Map(accounts.map(a => [a.id, a]));
  // Fee payer and recipient need not be the same. A passive recipient may even
  // have a disabled master key. Verify the actors required on this planned path.
  // After the cutoff a missed step cannot execute. Check the close payer
  // and the fixed sponsor instead of requiring the expired action's payer.
  const next = ctx.replay ? ctx.session.selection :
    ctx.stages[completed] && canEnd(plan,completed) && ledger > p.claim_end ?
      closeAt(plan,completed) : ctx.stages[completed];
  const actors = completed < 2 ? (ctx.replay ? [p.sponsor,...p.reviewers] : plan.stages.map(t => t.actor)) :
    next ? [next.actor] : [];
  need(actors.every(id => byId.get(id)?.masterMeetsThreshold), 'ACTOR_THRESHOLD');
  if (completed < 2) {
    need(BigInt(byId.get(p.sponsor).spendableStroops) >= BigInt(plan.poolStroops), 'SPONSOR_PRINCIPAL');
    if (ctx.replay) need(p.reviewers.every(id => BigInt(byId.get(id).spendableStroops) > 0n), 'LOW_BALANCE');
    need(p.recipients.every((id,i) =>
      BigInt(byId.get(id).creditRoom) >= BigInt(p.baseline[i]) + BigInt(bonuses[i])), 'RECIPIENT_CAPACITY');
  }
  if (next?.destination) need(BigInt(byId.get(next.destination).creditRoom) >= BigInt(next.amountStroops),
    'DESTINATION_CAPACITY');
  return accounts;
}

function data(entry, id, key) {
  const d = entry.value.contractData;
  need(d.ext.type === 'v0' && d.durability.name === 'persistent' &&
    Address.fromScAddress(d.contract).toString() === id && B(d.key) === B(key), 'CONTRACT_DATA_ID');
  return d.val;
}
function exactStorage(value, expected, code) {
  const pairs = value.instance.storage;
  need(Array.isArray(pairs) && pairs.length === expected.length && pairs.every(({key, val}, i) =>
    B(key) === B(expected[i][0]) && B(val) === B(expected[i][1])), code);
}
function nativeAsset(entry) {
  const v = data(entry, NATIVE, identity());
  need(v.type === 'scvContractInstance' &&
    v.instance.executable.type === 'contractExecutableStellarAsset', 'NATIVE_EXECUTABLE');
  exactStorage(v, [
    [sym('METADATA'), record({decimal:uint(7), name:sc.scvString('native'), symbol:sc.scvString('native')})],
    [vector([sym('AssetInfo')]), vector([sym('Native')])]
  ], 'NATIVE_IDENTITY');
}
function stateAt({p, stages, bonuses, completed:n, reject}) {
  // Only use methods and indices after independent verification of the call
  // sequence. The actual monetary totals come from the policy and allocation.
  let approvals = 0, rejections = 0, base = 0, tranche = 0, closed = false, funded = false;
  for (const {method,index} of stages.slice(0,n)) {
    if (method === 'fund') funded = true;
    if (method === 'approve') approvals |= 1 << index;
    if (method === 'reject') rejections |= 1 << index;
    if (method === 'claim_base') base |= 1 << index;
    if (method === 'claim_tranche') tranche |= 1 << index;
    if (method === 'close') closed = true;
  }
  const paid = (values, mask) => values.reduce((total, value, i) =>
    total + ((mask & (1 << i)) ? BigInt(value) : 0n), 0n);
  const expired = closed && rejections !== 3 && approvals !== 3;
  return {
    approvals, base_paid:base, closed,
    decision:[rejections === 3 ? 'Rejected' : approvals === 3 ? 'Approved' : expired ? 'Expired' : 'Pending'], funded,
    rejections,
    total_paid:String(paid(p.baseline,base) + paid(reject ? bonuses : p.baseline,tranche)),
    total_refunded:closed ? stages[n-1].amountStroops : '0', tranche_expired:expired, tranche_paid:tranche
  };
}
function stateSc(s) {
  return record({approvals:uint(s.approvals), base_paid:uint(s.base_paid), closed:sc.scvBool(s.closed),
    decision:vector(s.decision.map(sym)), funded:sc.scvBool(s.funded), rejections:uint(s.rejections),
    total_paid:amount(s.total_paid), total_refunded:amount(s.total_refunded),
    tranche_expired:sc.scvBool(s.tranche_expired), tranche_paid:uint(s.tranche_paid)});
}
function readState(ctx, rows) {
  const {k, round, completed:n, p, plan, policySc, bonuses} = ctx;
  nativeAsset(rows.get(k.asset));
  if (n === 0) return {state:null, instanceHash:null, instanceModifiedLedger:null,
    balanceModifiedLedger:null, remainingStroops:null, nativeBalanceStroops:null};
  const entry = rows.get(k.round);
  const v = data(entry, round, identity()), modified = entry.row.lastModifiedLedgerSeq;
  const {after, through} = ctx.stages[n - 1].allowed;
  need(modified >= plan.planningLedger && (after === null || modified > after) &&
    (through === null || modified <= through), 'STAGE_LEDGER');
  need(v.type === 'scvContractInstance' && v.instance.executable.type === 'contractExecutableWasm' &&
    hex(v.instance.executable.wasmHash) === WASM, 'ROUND_EXECUTABLE');
  const state = ctx.replay ? ctx.replay.state : stateAt(ctx);
  // Compare every stored ScVal byte, including type, ordered policy/roster,
  // exact cap-derived rejection bonus and the paid and approval bit masks.
  exactStorage(v, [
    [vector([sym('Bonus')]),vector(bonuses.map(amount))],
    [vector([sym('Policy')]),policySc],
    [vector([sym('Pool')]),amount(plan.poolStroops)],
    [vector([sym('State')]),stateSc(state)]
  ], 'INSTANCE_POLICY_OR_STATE');
  const {remaining} = accounting({policy:p,state,bonuses,pool:plan.poolStroops,ledger:modified});
  let balanceModifiedLedger = null;
  if (n >= 2) {
    const balance = rows.get(k.balance), b = data(balance, NATIVE, k.balanceKey);
    balanceModifiedLedger = balance.row.lastModifiedLedgerSeq;
    // Neither a vote nor a zero-refund close writes the native balance.
    // A positive transfer must have changed the balance in that call's ledger.
    const transferIndex = ctx.stages.slice(0,n).findLastIndex(s => s.amountStroops !== '0');
    const window = ctx.stages[transferIndex].allowed;
    need(balanceModifiedLedger >= plan.planningLedger && balanceModifiedLedger <= modified &&
      (transferIndex !== n - 1 || balanceModifiedLedger === modified) &&
      (window.after === null || balanceModifiedLedger > window.after) &&
      (window.through === null || balanceModifiedLedger <= window.through), 'BALANCE_LEDGER');
    need(b.type === 'scvMap' && b.map?.length === 3 && b.map[0].val.type === 'scvI128' &&
      native(b.map[0].val) === remaining && B(b) === B(record({amount:b.map[0].val,
        authorized:sc.scvBool(true), clawback:sc.scvBool(false)})), 'NATIVE_BALANCE');
  }
  const instanceHash = H(entry.value.toXDR());
  if (ctx.replay) {
    const {proof} = ctx.session;
    need(proof.instanceHash === instanceHash && proof.stages.at(-1).ledger === modified &&
      proof.balanceModifiedLedger === balanceModifiedLedger, 'RECEIPT_WRITES');
  }
  return {state, instanceHash, instanceModifiedLedger:modified,
    balanceModifiedLedger, remainingStroops:String(remaining),
    nativeBalanceStroops:n < 2 ? null : String(remaining)};
}

function inspect({plan,round,completed,session,networkRaw,batchRaw,checkpointRaw,horizonRaw,nowMs}) {
  return check(() => {
    const ctx = context(plan, round, completed, session);
    network(networkRaw);
    const response = batch(batchRaw);
    const {ledger,hash,closedAtMs,baseReserve} = anchor(checkpointRaw,horizonRaw,nowMs);
    need(ledger === response.latestLedger, 'DIFFERENT_LEDGERS');
    const {rows, ...storage} = entries(ctx, response);
    const snapshot = freeze({
      round, completed, reviewSha256:plan.reviewSha256, policyDigest:plan.policyDigest,
      ...(ctx.replay ? {roundIdentitySha256:ctx.replay.roundIdentitySha256,historySha256:ctx.replay.historySha256} : {}),
      network:Networks.TESTNET, protocolVersion:30, wasmHash:WASM, asset:NATIVE,
      ledger, hash, closedAtMs, checkedAtMs:nowMs, checkpointLedger:ledger,
      baseReserveStroops:String(baseReserve), requiredUntil:plan.requiredLiveUntil, ...storage,
      accounts:accountsFor(ctx,rows,baseReserve,ledger), ...readState(ctx,rows),
      priorInstanceAbsenceProven:false, receiptProvenanceVerified:false,
      ledgerEntryInclusionProven:false, independentOperatorsVerified:false, ownershipVerified:false,
      currentAuthority:false, paymentAuthority:false, maySign:false, maySend:false
    });
    observed.add(snapshot);
    return snapshot;
  });
}

// Only establishes this in-memory object passed the parser. Never use this
// predicate alone to assert transport provenance, freshness or authorization.
const isObservation = value => observed.has(value);
module.exports = Object.freeze({keys, network, ledger, inspectClock, inspect, isObservation, matchesEntries});
