'use strict';

// Pure Testnet wire codec. Approval, fresh state, predecessor receipts, TTL,
// budget and one-use dispatch belong to the caller. A quote grants no authority.
const {
  Account, Address, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  hash, nativeToScVal, rpc, xdr
} = require('@stellar/stellar-sdk');
const {isReviewedPlan} = require('./organizer-round-intake.cjs');
const {TESTED_WASM, deploymentId} = require('./organizer-testnet-identity.cjs');
const {NATIVE, branches} = require('./organizer-policy-artifact.cjs');
const {keys, strictJson} = require('./public-native-round-readonly.cjs');
const independent = require('./independent-wire.cjs');
const {compare,available} = require('./round-match.cjs');
const {isObservation} = require('./round-observe.cjs');
const {isDeadlineReview} = require('./round-recovery.cjs');
const {currentStep} = require('./round-deadline.cjs');

const network = Networks.TESTNET;
const issued = new WeakSet();
const selections = new WeakMap();
const checkedSchedules = new WeakSet();
const inclusion = 1000n;
const defaultLimit = 1_000_000n;
const creationLimit = 15_000_000n;
const hex = b => Buffer.from(b).toString('hex');
const B = value => value.toXDR('base64');
const addr = id => new Address(id).toScVal();
const u64 = n => xdr.ScVal.scvU64(xdr.Uint64.fromString(n));
const digest = bytes => hex(hash(bytes));
const positive = s => typeof s === 'string' && /^[1-9][0-9]{0,9}$/.test(s);
const check = (ok, code) => { if (!ok) throw Object.assign(Error('Round review stopped (' + code + ').'), {code}); };
const ownData = (obj, fields) => obj && Object.getPrototypeOf(obj) === Object.prototype &&
  Reflect.ownKeys(obj).length === fields.length && fields.every(k => {
    const d = Object.getOwnPropertyDescriptor(obj, k);
    return d?.enumerable && Object.hasOwn(d, 'value');
  });
function decode(T, raw) {
  check(typeof raw === 'string' && raw.length > 0 && raw.length <= 24000, 'XDR_SIZE');
  let parsed;
  try { parsed = T.fromXDR(raw, 'base64'); } catch { check(false, 'XDR_INVALID'); }
  check(B(parsed) === raw, 'XDR_CANONICAL');
  return parsed;
}

// Keep the exact contracttype symbol order. No JSON number ever carries money.
function policyValue(p) {
  const vec = xdr.ScVal.scvVec.bind(xdr.ScVal);
  const map = {
    asset:addr(p.asset), baseline:vec(p.baseline.map(u64)), claim_end:xdr.ScVal.scvU32(p.claim_end),
    decision_end:xdr.ScVal.scvU32(p.decision_end), dispute:xdr.ScVal.scvU32(p.dispute),
    recipient_cap:u64(p.recipient_cap), recipients:vec(p.recipients.map(addr)),
    reviewers:vec(p.reviewers.map(addr)), sponsor:addr(p.sponsor)
  };
  return xdr.ScVal.scvMap(Object.entries(map).map(([name, val]) =>
    new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(name), val})));
}
function deriveRound(plan, saltHex) {
  check((isReviewedPlan(plan) || independent.isIndependent(plan)) && plan.networkPassphrase === network &&
    plan.policy.asset === NATIVE && plan.offlineOnly === true && plan.maySend === false, 'REVIEW_REQUIRED');
  check(typeof saltHex === 'string' && /^[a-f0-9]{64}$/.test(saltHex) && !/^0+$/.test(saltHex), 'SALT');
  const round = deploymentId(plan.policy.sponsor, saltHex);
  check(round !== NATIVE && StrKey.isValidContract(round), 'ROUND');
  return round;
}

// Bind each reviewed position to a contract call independently of the UI.
// The second fee-payer choice is row 1 on approval, row 2 on rejection.
// A bonus is its own transfer and cannot include an already paid base.
function checkSchedule(plan) {
  // The intake issues deeply frozen plans. Check the entire route once,
  // before even its first call can be encoded.
  if (checkedSchedules.has(plan)) return;
  const p = plan.policy, [a, b] = p.reviewers;
  const rejection = plan.schema === 'roundclose/organizer-round-intake/v2';
  const full = plan.path === 'reject-all';
  check(rejection ? full || plan.path === 'reject-residual' :
    plan.schema === 'roundclose/organizer-round-intake/v1' && !Object.hasOwn(plan, 'path'), 'REVIEW_REQUIRED');
  const {pool, rows} = branches(p);
  const bonus = rows.map(r => r.rejectionBonus);
  const refund = rejection ? (full ? '0' : bonus[0]) : p.baseline[2];
  check(pool === plan.poolStroops && refund === plan.conditionalRefundStroops &&
    (!rejection || (bonus[0] !== '0' && bonus[2] !== '0')), 'POLICY_AMOUNT');
  const vote = rejection ? 'reject' : 'approve';
  const award = (name, method, index, amount) => {
    const role = plan.claimModes[index === 0 ? 0 : 1];
    check(role === 'reviewer-a-relay' || role === 'recipient', 'CLAIM_MODE');
    const to = p.recipients[index];
    return [name, method, index, role, role === 'recipient' ? to : a, to, 'recipient', amount, 'none'];
  };
  const expected = [
    ['deploy', 'deploy', null, 'sponsor', p.sponsor, null, 'none', '0', 'source-create-v2'],
    ['fund', 'fund', null, 'sponsor', p.sponsor, null, 'future-round', pool, 'sponsor-and-native-transfer'],
    award('clear', 'claim_base', 0, p.baseline[0])
  ];
  if (rejection) expected.push(award('clear-3', 'claim_base', 2, p.baseline[2]));
  expected.push(['reviewer-a', vote, 0, 'reviewer', a, null, 'none', '0', 'reviewer-only'],
    ['reviewer-b', vote, 1, 'reviewer', b, null, 'none', '0', 'reviewer-only']);
  if (rejection) {
    if (full) expected.push(award('bonus-1', 'claim_tranche', 0, bonus[0]));
    expected.push(award('bonus-3', 'claim_tranche', 2, bonus[2]));
  } else expected.push(award('held', 'claim_tranche', 1, p.baseline[1]));
  expected.push(['close-after-claim-cutoff', 'close', null, 'reviewer-a-close', a,
    refund === '0' ? null : p.sponsor, refund === '0' ? 'none' : 'sponsor', refund, 'none']);
  check(plan.stages.length === expected.length, 'STEP_TERMS');
  for (const [ordinal, row] of expected.entries()) {
    const [stage, method, index, role, actor, destination, kind, amount, auth] = row;
    const step = plan.stages[ordinal];
    const args = method === 'deploy' ? [{type:'policy', value:plan.policyDigest}] :
      method === vote ? [{type:'address', value:actor}] : index === null ? [] : [{type:'u32', value:index}];
    const through = method === 'deploy' ? p.decision_end - 1 : method === 'close' ? null :
      method === vote || method === 'fund' ? p.decision_end : p.claim_end;
    check(Object.is(step.ordinal, ordinal) && step.stage === stage && step.method === method && Object.is(step.index, index) &&
      step.role === role && step.actor === actor && step.feePayer === actor && step.destination === destination &&
      step.destinationKind === kind && step.asset === NATIVE && step.amountStroops === amount &&
      step.authorization === auth && step.allowed.through === through &&
      step.allowed.after === (method === 'close' ? p.claim_end : null) &&
      step.argumentList.length === args.length && args.every((arg, i) => step.argumentList[i].type === arg.type &&
        Object.is(step.argumentList[i].value, arg.value)), 'STEP_TERMS');
  }
  checkedSchedules.add(plan);
}

const isVote = method => method === 'approve' || method === 'reject';
function operation(plan, intent) {
  const {round, actor, index, method, saltHex} = intent;
  if (method === 'deploy') {
    const value = policyValue(plan.policy);
    check(digest(value.toXDR()) === plan.policyDigest, 'POLICY_DIGEST');
    return Operation.createCustomContract({
      address:new Address(actor), salt:Buffer.from(saltHex, 'hex'),
      wasmHash:Buffer.from(TESTED_WASM, 'hex'), constructorArgs:[value]
    });
  }
  const args = isVote(method) ? [addr(actor)] : index === null ? [] : [xdr.ScVal.scvU32(index)];
  return new Contract(round).call(method, ...args);
}
function intentOf({plan, saltHex, ordinal, ledger, sequence, nowMs, session, observation}) {
  const round = deriveRound(plan, saltHex);
  let step, binding;
  if (independent.isIndependent(plan)) {
    check(session?.plan === plan && session.round === round && session.saltHex === saltHex &&
      Object.is(session.completed,ordinal) && !session.pending, 'ORIGINAL_ONLY');
    check(isObservation(observation) && observation.ledger === ledger, 'OBSERVATION');
    compare(session,observation,nowMs,isObservation);
    const selected = independent.selected(session,ledger);
    step = selected.step;
    binding = {...selected.binding,ledgerHash:observation.hash,entrySetSha256:observation.entrySetSha256};
    check(available(session,observation).sequence === sequence, 'SEQUENCE');
  } else {
    check(!independent.isIndependent(session?.plan) && !observation?.roundIdentitySha256, 'REVIEW_REQUIRED');
    checkSchedule(plan);
    check(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal < plan.stages.length && !Object.is(ordinal, -0), 'STEP');
    if (session?.deadlineClose) {
      check(isDeadlineReview(session) && session.plan === plan && session.round === round &&
        session.saltHex === saltHex && session.completed === ordinal && !session.pending, 'ORIGINAL_ONLY');
      check(isObservation(observation) && observation.ledger === ledger, 'OBSERVATION');
      compare(session,observation,nowMs,isObservation);
      check(available(session,observation).sequence === sequence, 'SEQUENCE');
      step = currentStep(session);
      check(step?.method === 'close' && step.allowed.after === plan.claimThrough, 'STEP_TERMS');
      binding = {deadlineClose:true,instanceHash:observation.instanceHash,
        ledgerHash:observation.hash,entrySetSha256:observation.entrySetSha256};
    } else {
      check(!session?.pending && session?.proof?.stages?.at(-1)?.method !== 'close', 'ORIGINAL_ONLY');
      step = plan.stages[ordinal];
    }
  }
  const {after, through} = step.allowed;
  check(Number.isSafeInteger(ledger) && ledger > 0 && ledger >= plan.planningLedger &&
    ledger <= 0xffffffff && (after === null || ledger > after) &&
    (through === null || ledger <= through), 'CUTOFF');
  // maxLedger is exclusive. At creation the decision ledger itself is forbidden.
  const last = through === null ? 0xffffffff : through + (step.method === 'deploy' ? 1 : 0);
  const maxLedger = Math.min(ledger + 120, last);
  check(maxLedger - ledger > 36, 'LEDGER_MARGIN');
  check(Number.isSafeInteger(nowMs) && nowMs > 0 && nowMs <= 8640000000000000 - 600000, 'TIME');
  check(typeof sequence === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(sequence) &&
    BigInt(sequence) < (1n << 63n) - 1n, 'SEQUENCE');
  const destination = step.method === 'fund' ? round : step.destination;
  return {
    round, ordinal, saltHex, sequence, txSequence:String(BigInt(sequence) + 1n),
    ledger, maxLedger, createdAtMs:nowMs, expiresAtMs:(Math.floor(nowMs / 1000) + 600) * 1000,
    networkPassphrase:network, wasmHash:TESTED_WASM, asset:NATIVE,
    policyDigest:plan.policyDigest, reviewSha256:plan.reviewSha256,
    actor:step.actor, feePayer:step.actor, stage:step.stage, role:step.role,
    method:step.method, index:step.index, amountStroops:step.amountStroops, destination,
    transferSource:step.method === 'fund' ? step.actor : destination ? round : null,
    authMode:step.authorization === 'none' ? 'enforce' : 'record', ...binding
  };
}

function build({plan, saltHex, ordinal, ledger, sequence, nowMs, session, observation}) {
  const intent = intentOf({plan, saltHex, ordinal, ledger, sequence, nowMs, session, observation});
  const op = operation(plan, intent);
  const tx = new TransactionBuilder(new Account(intent.actor, intent.sequence),
    {networkPassphrase:network, fee:String(inclusion)})
    .setLedgerbounds(intent.ledger, intent.maxLedger)
    .setTimebounds(0, intent.expiresAtMs / 1000)
    .addOperation(op).build();
  return {intent, op, tx, session, observation};
}
function prepare(input) {
  const {intent, tx} = build(input);
  return Object.freeze({...intent, unpreparedXdr:tx.toXdr()});
}

// Build the only permitted auth tree locally. A source credential at the root
// may include exactly one subcall, the sponsor's native SAC transfer at funding.
function expectedAuth(intent, op) {
  if (intent.authMode === 'enforce') return [];
  const host = op.body.invokeHostFunctionOp.hostFunction;
  const F = xdr.SorobanAuthorizedFunction;
  const invoke = (fn, children = []) =>
    new xdr.SorobanAuthorizedInvocation({function:fn, subInvocations:children});
  const root = intent.method === 'deploy' ?
    F.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(host.createContractV2) :
    F.sorobanAuthorizedFunctionTypeContractFn(host.invokeContract);
  const children = [];
  if (intent.method === 'fund') {
    const transfer = new Contract(NATIVE).call('transfer', addr(intent.actor), addr(intent.round),
      nativeToScVal(BigInt(intent.amountStroops), {type:'i128'}));
    const child = transfer.body.invokeHostFunctionOp.hostFunction.invokeContract;
    children.push(invoke(F.sorobanAuthorizedFunctionTypeContractFn(child)));
  }
  return [new xdr.SorobanAuthorizationEntry({
    credentials:xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation:invoke(root, children)
  })];
}
function expectedReturn(intent) {
  if (intent.method === 'deploy') return addr(intent.round);
  if (isVote(intent.method)) {
    const decision = intent.expectedDecision ??
      (intent.index === 0 ? 'Pending' : intent.method === 'reject' ? 'Rejected' : 'Approved');
    return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(decision)]);
  }
  return u64(intent.amountStroops);
}
function resources(intent, data, resourceBid) {
  const k = keys(intent.round), read = [k.code], write = [k.round];
  // Rust send() completely skips the SAC call on a fully paid close.
  if (intent.amountStroops !== '0') {
    const account = intent.method === 'fund' ? intent.actor : intent.destination;
    const accountId = new Address(account).toScAddress().accountId;
    read.push(k.asset);
    write.push(k.balance, B(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId}))));
  }
  const {footprint, instructions, writeBytes} = data.resources;
  const exactKeys = (found, expected) => found.length === expected.length &&
    new Set(found.map(B)).size === expected.length && found.every(key => expected.includes(B(key)));
  check(data.ext.type === 'v0' && data.resourceFee === resourceBid &&
    instructions > 0 && writeBytes > 0, 'RESOURCES');
  check(exactKeys(footprint.readOnly, read) && exactKeys(footprint.readWrite, write), 'FOOTPRINT');
}
function budget(intent, feeCapStroops, creationReview, minResourceFee) {
  check(positive(feeCapStroops) && positive(minResourceFee), 'FEE_SHAPE');
  const cap = BigInt(feeCapStroops), fee = inclusion + BigInt(minResourceFee);
  if (cap > defaultLimit) {
    check(intent.method === 'deploy' && cap <= creationLimit && Object.isFrozen(creationReview) &&
      ownData(creationReview, ['round', 'policyDigest', 'feeCapStroops']) &&
      creationReview.round === intent.round && creationReview.policyDigest === intent.policyDigest &&
      creationReview.feeCapStroops === feeCapStroops, 'CREATION_REVIEW');
  } else check(creationReview === null, 'UNEXPECTED_CREATION_REVIEW');
  check(fee <= cap, 'FEE_CAP');
  return String(fee);
}
function simulation(raw, intent, op) {
  let response;
  try { response = strictJson(raw, 1_500_000); } catch { check(false, 'RPC_JSON'); }
  check(ownData(response, ['jsonrpc','id','result']) && response.jsonrpc === '2.0' &&
    response.id === 4, 'RPC');
  const s = response.result;
  const valid = s && s.latestLedger === intent.ledger && !Object.hasOwn(s, 'restorePreamble') &&
    !Object.hasOwn(s, 'error') && !Object.hasOwn(s, '_parsed') &&
    Array.isArray(s.results) && s.results.length === 1;
  if (!valid) {
    // Only a local category can reach the page. Do not forward provider
    // messages, diagnostic events or transaction fields to the user.
    const l = s?.latestLedger;
    const issue = s && Object.hasOwn(s, 'restorePreamble') ? 'RESTORE' :
      s && Object.hasOwn(s, 'error') ? 'REFUSED' :
      !Number.isSafeInteger(l) || l < 1 || l > 0xffffffff || Object.hasOwn(s, '_parsed') ||
        !Array.isArray(s.results) || s.results.length !== 1 ? 'INCOMPLETE' :
      l > intent.ledger ? 'ADVANCED' : 'BEHIND';
    throw Object.assign(Error('Round review stopped (SIMULATION).'), {code:'SIMULATION', issue});
  }
  const row = s.results[0], auth = expectedAuth(intent, op).map(B);
  check((ownData(row,['xdr']) || ownData(row,['xdr','auth'])) &&
    row.xdr === B(expectedReturn(intent)), 'RETURN_VALUE');
  const supplied = row.auth == null && auth.length === 0 ? [] : row.auth;
  check(Array.isArray(supplied) && supplied.length === auth.length &&
    auth.every((value,i) => supplied[i] === value), 'AUTHORIZATION');
  // Diagnostic events and speculative stateChanges cannot modify the envelope
  // and do not establish settlement. Pass only reviewed fields to the SDK.
  return {latestLedger:s.latestLedger, transactionData:s.transactionData,
    minResourceFee:s.minResourceFee, results:[{auth, xdr:row.xdr}]};
}

// Inspect the resulting wire independently of the builder. Recompute the
// Testnet transaction hash from the literal envelope discriminant and body.
function verifyBody(tx, intent, op, sim, feeStroops) {
  const raw = tx.toXdr(), env = decode(xdr.TransactionEnvelope, raw);
  check(env.type === 'envelopeTypeTx' && env.v1.signatures.length === 0, 'UNSIGNED');
  const t = env.v1.tx, cond = t.cond.v2, [operation] = t.operations;
  check(t.sourceAccount.type === 'keyTypeEd25519' &&
    StrKey.encodeEd25519PublicKey(t.sourceAccount.ed25519.value) === intent.actor &&
    String(t.seqNum) === intent.txSequence && t.memo.type === 'memoNone' &&
    String(t.fee) === feeStroops, 'SOURCE_FEE');
  check(t.cond.type === 'precondV2' && cond.minSeqNum === null && cond.minSeqAge === 0n &&
    cond.minSeqLedgerGap === 0 && cond.extraSigners.length === 0 &&
    cond.ledgerBounds?.minLedger === intent.ledger && cond.ledgerBounds.maxLedger === intent.maxLedger &&
    cond.timeBounds?.minTime === 0n && cond.timeBounds.maxTime === BigInt(intent.expiresAtMs / 1000), 'BOUNDS');
  check(t.operations.length === 1 && operation.sourceAccount === null &&
    operation.body.type === 'invokeHostFunction' && t.ext.type === 'sorobanData' &&
    B(t.ext.sorobanData) === sim.transactionData, 'OPERATION');
  const call = operation.body.invokeHostFunctionOp, expected = sim.results[0].auth;
  check(B(call.hostFunction) === B(op.body.invokeHostFunctionOp.hostFunction) &&
    call.auth.length === expected.length && call.auth.every((x,i) => B(x) === expected[i]), 'PREPARED_AUTH');
  const body = t.toXDR();
  const id = digest(Buffer.concat([Buffer.from(hash(Buffer.from(network))), Buffer.from([0,0,0,2]), Buffer.from(body)]));
  check(hex(tx.hash()) === id, 'TRANSACTION_ID');
  return {unsignedXdr:raw, txHash:id, bodySha256:digest(body)};
}
function assemble(input) {
  const {intent, op, tx, session, observation} = build(input);
  const {simulationRaw, feeCapStroops, creationReview = null} = input;
  const sim = simulation(simulationRaw, intent, op);
  const feeStroops = budget(intent, feeCapStroops, creationReview, sim.minResourceFee);
  if (intent.historySha256 || intent.deadlineClose) available(session,observation,feeStroops);
  resources(intent, decode(xdr.SorobanTransactionData, sim.transactionData), BigInt(sim.minResourceFee));
  const prepared = rpc.assembleTransaction(tx, sim).build();
  const wire = verifyBody(prepared, intent, op, sim, feeStroops);
  const quote = Object.freeze({...intent, ...wire, feeStroops, feeCapStroops,
    resourceFeeStroops:sim.minResourceFee, simulationSha256:digest(Buffer.from(simulationRaw))});
  issued.add(quote);
  if (intent.historySha256 || intent.deadlineClose) selections.set(quote,session);
  return quote;
}

function isQuote(quote,session) {
  if (!issued.has(quote)) return false;
  if (session === undefined) return true;
  if (!selections.has(quote)) return !independent.isIndependent(session?.plan);
  const original = selections.get(quote);
  if (quote.deadlineClose) {
    if (session === original) return isDeadlineReview(session);
    const pending = session?.pending;
    return pending?.deadlineClose === true && !pending.sent && pending.txHash === quote.txHash &&
      session.deadlineClose === original.deadlineClose && session.proof === original.proof;
  }
  if (session === original) return true;
  // A local reservation wraps the same selection. A second choice, even
  // of the same ballot, and a reloaded pending record require fresh review.
  const p = session?.pending;
  return !!p && p.sent === false && p.selection === original.selection &&
    session.selection === original.selection && p.txHash === quote.txHash &&
    p.actionSha256 === quote.actionSha256 && p.historySha256 === quote.historySha256 &&
    p.roundIdentitySha256 === quote.roundIdentitySha256;
}

function checkSigned(quote, signedXdr) {
  check(issued.has(quote), 'ORIGINAL_QUOTE');
  const expected = decode(xdr.TransactionEnvelope, quote.unsignedXdr);
  const signed = decode(xdr.TransactionEnvelope, signedXdr);
  check(signed.type === 'envelopeTypeTx' && signed.v1.signatures.length === 1 &&
    B(signed.v1.tx) === B(expected.v1.tx), 'SIGNED_BODY');
  const tx = TransactionBuilder.fromXDR(signedXdr, network);
  const key = Keypair.fromPublicKey(quote.actor), [sig] = signed.v1.signatures;
  check(tx.source === quote.actor && hex(tx.hash()) === quote.txHash && tx.toXdr() === signedXdr &&
    hex(sig.hint.value ?? sig.hint) === hex(key.signatureHint()) &&
    sig.signature.value.length === 64 && key.verify(tx.hash(), sig.signature.value), 'SIGNATURE');
  return true;
}

module.exports = Object.freeze({deriveRound, prepare, assemble, checkSigned, isQuote});
