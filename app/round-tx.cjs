'use strict';

// Pure Testnet wire codec. Approval, fresh state, predecessor receipts, TTL,
// budget and one-use dispatch belong to the caller. A quote grants no authority.
const {
  Account, Address, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  hash, nativeToScVal, rpc, xdr
} = require('@stellar/stellar-sdk');
const {isReviewedPlan} = require('./organizer-round-intake.cjs');
const {TESTED_WASM, deploymentId} = require('./organizer-testnet-identity.cjs');
const {NATIVE} = require('./organizer-policy-artifact.cjs');
const {keys, strictJson} = require('./public-native-round-readonly.cjs');

const network = Networks.TESTNET;
const issued = new WeakSet();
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
  check(isReviewedPlan(plan) && plan.networkPassphrase === network &&
    plan.policy.asset === NATIVE && plan.offlineOnly === true && plan.maySend === false, 'REVIEW_REQUIRED');
  check(typeof saltHex === 'string' && /^[a-f0-9]{64}$/.test(saltHex) && !/^0+$/.test(saltHex), 'SALT');
  const round = deploymentId(plan.policy.sponsor, saltHex);
  check(round !== NATIVE && StrKey.isValidContract(round), 'ROUND');
  return round;
}
function operation(plan, intent) {
  const {round, ordinal, actor, index, method, saltHex} = intent;
  if (ordinal === 0) {
    const value = policyValue(plan.policy);
    check(digest(value.toXDR()) === plan.policyDigest, 'POLICY_DIGEST');
    return Operation.createCustomContract({
      address:new Address(actor), salt:Buffer.from(saltHex, 'hex'),
      wasmHash:Buffer.from(TESTED_WASM, 'hex'), constructorArgs:[value]
    });
  }
  const args = method === 'approve' ? [addr(actor)] : index === null ? [] : [xdr.ScVal.scvU32(index)];
  return new Contract(round).call(method, ...args);
}
function intentOf({plan, saltHex, ordinal, ledger, sequence, nowMs}) {
  const round = deriveRound(plan, saltHex);
  check(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal < 7 && !Object.is(ordinal, -0), 'STEP');
  const step = plan.stages[ordinal], {after, through} = step.allowed;
  check(Number.isSafeInteger(ledger) && ledger > 0 && ledger >= plan.planningLedger &&
    ledger <= 0xffffffff && (after === null || ledger > after) &&
    (through === null || ledger <= through), 'CUTOFF');
  // maxLedger is exclusive. At creation the decision ledger itself is forbidden.
  const last = through === null ? 0xffffffff : through + (ordinal === 0 ? 1 : 0);
  const maxLedger = Math.min(ledger + 120, last);
  check(maxLedger - ledger > 36, 'LEDGER_MARGIN');
  check(Number.isSafeInteger(nowMs) && nowMs > 0 && nowMs <= 8640000000000000 - 600000, 'TIME');
  check(typeof sequence === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(sequence) &&
    BigInt(sequence) < (1n << 63n) - 1n, 'SEQUENCE');
  const destination = ordinal === 1 ? round : step.destination;
  return {
    round, ordinal, saltHex, sequence, txSequence:String(BigInt(sequence) + 1n),
    ledger, maxLedger, createdAtMs:nowMs, expiresAtMs:(Math.floor(nowMs / 1000) + 600) * 1000,
    networkPassphrase:network, wasmHash:TESTED_WASM, asset:NATIVE,
    policyDigest:plan.policyDigest, reviewSha256:plan.reviewSha256,
    actor:step.actor, feePayer:step.actor, stage:step.stage, role:step.role,
    method:step.method, index:step.index, amountStroops:step.amountStroops, destination,
    transferSource:ordinal === 1 ? step.actor : destination ? round : null,
    authMode:step.authorization === 'none' ? 'enforce' : 'record'
  };
}

function build({plan, saltHex, ordinal, ledger, sequence, nowMs}) {
  const intent = intentOf({plan, saltHex, ordinal, ledger, sequence, nowMs}), op = operation(plan, intent);
  const tx = new TransactionBuilder(new Account(intent.actor, intent.sequence),
    {networkPassphrase:network, fee:String(inclusion)})
    .setLedgerbounds(intent.ledger, intent.maxLedger)
    .setTimebounds(0, intent.expiresAtMs / 1000)
    .addOperation(op).build();
  return {intent, op, tx};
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
  const root = intent.ordinal === 0 ?
    F.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(host.createContractV2) :
    F.sorobanAuthorizedFunctionTypeContractFn(host.invokeContract);
  const children = [];
  if (intent.ordinal === 1) {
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
  if (intent.ordinal === 0) return addr(intent.round);
  if (intent.method === 'approve') {
    return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(intent.index === 0 ? 'Pending' : 'Approved')]);
  }
  return u64(intent.amountStroops);
}
function resources(intent, data, resourceBid) {
  const k = keys(intent.round), read = [k.code], write = [k.round];
  if (intent.destination !== null) {
    const account = intent.ordinal === 1 ? intent.actor : intent.destination;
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
    check(intent.ordinal === 0 && cap <= creationLimit && Object.isFrozen(creationReview) &&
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
  check(s && s.latestLedger === intent.ledger && !Object.hasOwn(s, 'restorePreamble') &&
    !Object.hasOwn(s, 'error') && !Object.hasOwn(s, '_parsed') &&
    Array.isArray(s.results) && s.results.length === 1, 'SIMULATION');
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
  const {intent, op, tx} = build(input);
  const {simulationRaw, feeCapStroops, creationReview = null} = input;
  const sim = simulation(simulationRaw, intent, op);
  const feeStroops = budget(intent, feeCapStroops, creationReview, sim.minResourceFee);
  resources(intent, decode(xdr.SorobanTransactionData, sim.transactionData), BigInt(sim.minResourceFee));
  const prepared = rpc.assembleTransaction(tx, sim).build();
  const wire = verifyBody(prepared, intent, op, sim, feeStroops);
  const quote = Object.freeze({...intent, ...wire, feeStroops, feeCapStroops,
    resourceFeeStroops:sim.minResourceFee, simulationSha256:digest(Buffer.from(simulationRaw))});
  issued.add(quote);
  return quote;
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

module.exports = Object.freeze({deriveRound, prepare, assemble, checkSigned, isQuote:value => issued.has(value)});
