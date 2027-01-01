'use strict';

// The journal records public terms, original hashes and successful receipt files.
// It cannot prepare, sign, submit or authorize an operation. The caller takes
// the origin's exclusive Web Lock for the round across each change or dispatch.
const {createHash} = require('node:crypto');
const {StrKey} = require('@stellar/stellar-sdk');
const {reviewPlan} = require('./organizer-round-intake.cjs');
const {verifyReceiptPrefix} = require('./organizer-round-receipts.cjs');
const {canEnd,closeAt,currentStep,shortened} = require('./round-deadline.cjs');
const {compare,available} = require('./round-match.cjs');
const {canonicalPolicy, createArtifact, NATIVE} = require('./organizer-policy-artifact.cjs');
const {strictJson} = require('./public-native-round-readonly.cjs');
const {inspectDraft} = require('./operator-model.cjs');
const {exportPracticeManifest} = require('./product-model.cjs');
const {format} = require('./product-evidence.cjs');

const SCHEMA = 'roundclose/round-handoff/v1';
const REJECTION = 'roundclose/round-handoff/v2';
const LOCAL = 'roundclose/browser-recovery/v1';
const INDEPENDENT_LOCAL = 'roundclose/browser-recovery/v3';
const LIMIT = 8_000_000;
// A file can convey a reserved original, never an active close review.
const deadlineReviews = new WeakSet();
const J = JSON.stringify;
const digest = value => createHash('sha256').update(J(value)).digest('hex');
const hex = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const timestamp = n => Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
const ledger = n => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;
const u64 = n => typeof n === 'string' && /^(0|[1-9]\d{0,18})$/.test(n) && BigInt(n) < (1n << 63n);
const contract = s => typeof s === 'string' && /^C[A-Z2-7]{55}$/.test(s) && s !== NATIVE && StrKey.isValidContract(s);
const deepFreeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};
const flags = Object.freeze({
  offlineOnly:true, ACTUAL_ENABLED:false, transportEnabled:false, ownershipVerified:false,
  liveStateVerified:false, currentAuthority:false, currentEligibilityVerified:false,
  receiptProvenanceVerified:false, ledgerEntryInclusionProven:false, paymentAuthority:false,
  mayPrepare:false, mayQuote:false, maySimulate:false, maySign:false, maySend:false,
  mayAdvance:false, mayDeploy:false, mayFund:false, replacementAllowed:false, retryAllowed:false
});
function need(ok, code, hint) {
  if (!ok) throw Object.assign(new Error(hint), {code:'RECOVERY_' + code});
}
const intact = ok => need(ok, 'PACKET', 'Choose the original, complete RoundClose recovery file.');
const conflict = ok => need(ok, 'CONFLICT', 'This browser has a different or newer record. Reopen it and check the original hash.');
const current = ok => need(ok, 'STALE', 'The saved round changed. Stop and reopen the latest record before continuing.');
const hold = ok => need(ok, 'UNRESOLVED', 'Keep the original hash. Check its receipt and current round before doing anything else.');
const bounds = ok => need(ok, 'EXPIRY', 'Wait until a later ledger and close time both exceed the original limits.');
const observation = ok => need(ok, 'OBSERVATION', 'A fresh matching observation of the round and fee payer is required.');
const storageError = () => need(false, 'STORAGE', 'This browser could not confirm the saved record. Stop and check the original hash.');
function parse(raw) {
  intact(typeof raw === 'string' && raw.length > 0 && raw.length <= LIMIT);
  try { return strictJson(raw, LIMIT); } catch { intact(false); }
}
function encode(record) {
  const raw = J(record);
  need(Buffer.byteLength(raw, 'utf8') <= LIMIT, 'SIZE', 'This recovery record exceeds the file limit.');
  return raw;
}
function prefix(plan, round, rawReceipts) {
  intact(Array.isArray(rawReceipts) && rawReceipts.length <= plan.stages.length);
  if (!rawReceipts.length) return null;
  try { return verifyReceiptPrefix({plan, round, rawReceipts}); }
  catch { need(false, 'RECEIPT', 'Check the original successful receipt files, fee payers, round and step order.'); }
}

// Each side has already passed strict replay. Two successful lookups may
// differ in RPC id and the server's advertised ledger retention window.
// Keep every other field, including the presence of optional projections.
function receiptContent(raw) {
  const rpc = strictJson(raw,1_000_000);
  delete rpc.id;
  delete rpc.result.latestLedger;
  delete rpc.result.latestLedgerCloseTime;
  delete rpc.result.oldestLedger;
  delete rpc.result.oldestLedgerCloseTime;
  return rpc;
}
function equalJson(a,b) {
  if (Object.is(a,b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equalJson(a[k],b[k]));
}
function mergePrefix(saved,incoming) {
  if (saved.every((raw,i) => raw === incoming[i])) return incoming;
  conflict(saved.every((raw,i) => raw === incoming[i] ||
    equalJson(receiptContent(raw),receiptContent(incoming[i]))));
  // Keep the local raw hashes. make() replays this combined prefix before use.
  return [...saved,...incoming.slice(saved.length)];
}

// Restore a new review using neutral labels. Neither original text nor its hash
// is shared. Policy identity, planning ledger and both claim fee payers survive.
function publicInputs({policy, planningLedger, claimModes, schema, path}) {
  const p = canonicalPolicy(policy);
  intact(ledger(planningLedger) && p.recipients.length === 3 && p.dispute === 1 && p.asset === NATIVE);
  const fields = {
    title:'Shared Testnet round', asset:p.asset, sponsor:p.sponsor, cap:format(p.recipient_cap),
    reviewer1:p.reviewers[0], reviewer2:p.reviewers[1], reviewer3:p.reviewers[2],
    now:String(planningLedger), decision:String(p.decision_end), claim:String(p.claim_end),
    csv:['name,address,amount,lane', ...p.recipients.map((a,i) =>
      ['Recipient ' + (i+1), a, format(p.baseline[i]), i === p.dispute ? 'hold' : 'clear'].join(','))].join('\n')
  };
  const {preview} = inspectDraft(fields);
  intact(preview);
  return {manifestRaw:J(exportPracticeManifest({fields,policy:preview.policy})),
    artifactRaw:J(createArtifact(p, 'practice-manifest')), claimModes,
    ...(schema === REJECTION ? {path} : {})};
}
// Reviewers choose their own vote. The immutable on-chain policy covers all
// outcomes, so a policy digest alone cannot identify a proposed sequence.
// This comparison code uses public terms only and survives label redaction.
function routeId({plan, saltHex, round}) {
  return digest([REJECTION, plan.networkPassphrase, round, saltHex, plan.policyDigest, plan.planningLedger,
    plan.path, plan.claimModes, plan.stages.map(t => [t.ordinal,t.method,t.index,t.role,t.actor,t.destination,
      t.amountStroops,t.authorization,t.allowed.after,t.allowed.through])]);
}
function handoff(s) {
  const {plan, saltHex, round, rawReceipts, pending} = s;
  const body = {schema:plan.path ? REJECTION : SCHEMA, network:plan.network, policy:plan.policy, policyDigest:plan.policyDigest,
    planningLedger:plan.planningLedger, claimModes:plan.claimModes,
    ...(plan.path ? {path:plan.path, routeSha256:s.routeSha256} : {}), saltHex, round, rawReceipts, pending};
  return {...body, packageSha256:digest(body)};
}
function samePolicy(a,b) {
  return a.round === b.round && a.saltHex === b.saltHex && a.plan.policyDigest === b.plan.policyDigest &&
    a.plan.path === b.plan.path && a.routeSha256 === b.routeSha256 &&
    a.plan.planningLedger === b.plan.planningLedger && J(a.plan.claimModes) === J(b.plan.claimModes);
}
function checkMarker(p, plan, ordinal) {
  const deadline = p?.deadlineClose === true;
  intact(!deadline || (canEnd(plan,ordinal) && p.maxLedger - p.ledger > 36 &&
    p.maxLedger <= p.ledger + 120 && u64(p.feeStroops) && BigInt(p.feeStroops) <= 1000000n));
  const step = deadline ? closeAt(plan,ordinal) : plan.stages[ordinal];
  intact(step && p && Object.is(p.ordinal, ordinal) && p.actor === step.actor &&
    hex(p.txHash) && u64(p.feeStroops) && BigInt(p.feeStroops) > 0n && BigInt(p.feeStroops) <= 0xffffffffn &&
    u64(p.sequence) && ledger(p.ledger) && p.ledger >= plan.planningLedger &&
    ledger(p.maxLedger) && p.maxLedger > p.ledger && timestamp(p.expiresAtMs) &&
    (step.allowed.after === null || p.ledger > step.allowed.after) &&
    (step.allowed.through === null || p.ledger <= step.allowed.through) &&
    hex(p.ledgerHash) && hex(p.stateSha256) && typeof p.sent === 'boolean');
  const {actor, txHash, feeStroops, sequence, ledger:l, ledgerHash, maxLedger, expiresAtMs, stateSha256, sent} = p;
  intact(J(p) === J({ordinal, actor, txHash, feeStroops, sequence, ledger:l, ledgerHash, maxLedger, expiresAtMs, stateSha256, sent,
    ...(deadline ? {deadlineClose:true} : {})}));
}
function matchReceipt(p, proof, plan) {
  const r = proof?.stages[p.ordinal];
  need(r && (p.deadlineClose === true) === (r.method === 'close' && canEnd(plan,p.ordinal)) &&
    r.txHash === p.txHash && r.source === p.actor && r.ledger >= p.ledger &&
    r.ledger < p.maxLedger && Date.parse(r.closedAtUtc) < p.expiresAtMs &&
    BigInt(r.feeChargedStroops) <= BigInt(p.feeStroops),
    'ORIGINAL', 'The receipt must match the exact original hash, fee payer and approved limits.');
}
function stateIdentity(o) {
  // Exclude TTL and the ledger head. A changed award, account balance of the
  // pool, instance or write ledger invalidates a never-dispatched recovery.
  return digest([o.round, o.policyDigest, o.completed, o.instanceHash, o.instanceModifiedLedger,
    o.balanceModifiedLedger, o.remainingStroops, o.nativeBalanceStroops,
    J(o.state, (k,v) => typeof v === 'bigint' ? String(v) : v)]);
}
function validateRetired(retired, s) {
  intact(Array.isArray(retired));
  const seen = new Set(s.proof?.stages.map(x => x.txHash));
  if (s.pending) {
    conflict(!seen.has(s.pending.txHash));
    seen.add(s.pending.txHash);
  }
  let previous = null;
  for (const r of retired) {
    const p = r?.original;
    intact(p && Number.isInteger(p.ordinal) && p.ordinal >= 0 && p.ordinal <= s.completed &&
      (!previous || (p.ordinal >= previous.original.ordinal && p.ledger >= previous.verifiedLedger)));
    checkMarker(p, s.plan, p.ordinal);
    const {verifiedLedger, verifiedHash, verifiedClosedAtMs} = r;
    intact(!p.sent && ledger(verifiedLedger) && verifiedLedger > p.maxLedger && hex(verifiedHash) &&
      timestamp(verifiedClosedAtMs) && verifiedClosedAtMs > p.expiresAtMs &&
      J(r) === J({original:p, verifiedLedger, verifiedHash, verifiedClosedAtMs}));
    conflict(!seen.has(p.txHash));
    if (p.ordinal < s.completed) {
      const confirmed = s.proof.stages[p.ordinal];
      conflict(confirmed.ledger > verifiedLedger && Date.parse(confirmed.closedAtUtc) > verifiedClosedAtMs);
    } else if (s.pending) {
      conflict(s.pending.ledger > verifiedLedger ||
        (s.pending.ledger === verifiedLedger && s.pending.ledgerHash === verifiedHash));
    }
    seen.add(p.txHash);
    previous = r;
  }
}

function createRecovery({deriveRound, storage, isObservation = () => false, isQuote = () => false}) {
  need([deriveRound,isObservation,isQuote].every(f => typeof f === 'function'),
    'DEPENDENCIES', 'The round verifier is unavailable.');
  const sessions = new WeakMap();
  const dispatchOnce = new WeakSet();

  function meta(s) {
    const m = sessions.get(s);
    current(m);
    return m;
  }
  function make(base, rawReceipts, pending, retired = [], local = false, stored = null) {
    const {inputs, plan, saltHex, round} = base;
    // Only the same immutable session can reuse its already verified prefix.
    const proof = sessions.has(base) && rawReceipts === base.rawReceipts
      ? base.proof : prefix(plan, round, rawReceipts);
    const completed = rawReceipts.length;
    if (pending !== null) {
      intact(proof?.stages.at(-1)?.method !== 'close');
      checkMarker(pending, plan, completed);
      intact(!proof || pending.ledger >= proof.stages.at(-1).ledger);
    }
    const s = {inputs, plan, saltHex, round, rawReceipts, completed, pending, proof, retired,
      ...(plan.path ? {routeSha256:routeId(base)} : {}),
      ...(pending?.deadlineClose && base.deadlineClose ? {deadlineClose:base.deadlineClose} : {}),
      locallyReserved:local && pending !== null, ...flags};
    validateRetired(retired,s);
    deepFreeze(s);
    sessions.set(s, {local,stored});
    return s;
  }
  function start(inputs, saltHex) {
    const plan = reviewPlan(inputs);
    intact(hex(saltHex));
    const round = deriveRound(plan, saltHex);
    intact(contract(round));
    const clean = {manifestRaw:inputs.manifestRaw,artifactRaw:inputs.artifactRaw,claimModes:plan.claimModes,
      ...(plan.path ? {path:plan.path} : {})};
    return make({inputs:clean,plan,saltHex,round}, [], null);
  }
  function serialize(s) {
    meta(s);
    return encode(handoff(s));
  }
  function unpack(packet) {
    let base;
    try {
      intact([SCHEMA,REJECTION].includes(packet?.schema) && packet.network === 'Stellar Testnet' && contract(packet.round));
      base = start(publicInputs(packet), packet.saltHex);
      intact(base.round === packet.round && base.plan.policyDigest === packet.policyDigest);
      if (packet.schema === REJECTION) intact(base.routeSha256 === packet.routeSha256 && hex(packet.routeSha256));
    } catch { intact(false); }
    const s = make(base, packet.rawReceipts, packet.pending);
    intact(J(packet) === J(handoff(s)));
    return s;
  }
  function reopen(raw) { return unpack(parse(raw)); }

  function get(round) {
    intact(contract(round));
    let raw, independent;
    try {
      independent = storage.getItem(INDEPENDENT_LOCAL + '/' + round);
      raw = storage.getItem(LOCAL + '/' + round);
    } catch { /* fail closed, including disabled storage */ }
    if (raw === null || typeof raw === 'string') {
      conflict(independent === null);
      return raw;
    }
    storageError();
  }
  function assertCurrent(s) {
    const m = meta(s);
    current(m.stored !== null && get(s.round) === m.stored);
    return s;
  }
  function localRecord(s, local) {
    const core = {schema:LOCAL, packet:handoff(s), localOriginal:local ? s.pending.txHash : null, retired:s.retired};
    return encode({...core, journalSha256:digest(core)});
  }
  function load(round) {
    const raw = get(round);
    if (raw === null) return null;
    const doc = parse(raw);
    intact(doc?.schema === LOCAL);
    const s = unpack(doc.packet);
    const local = doc.localOriginal !== null;
    intact(round === s.round && (!local || s.pending?.txHash === doc.localOriginal));
    const saved = make(s,s.rawReceipts,s.pending,doc.retired,local,raw);
    intact(raw === localRecord(saved, local));
    return saved;
  }
  function persist(s, expected, local) {
    const raw = localRecord(s, local);
    current(get(s.round) === expected);
    try { storage.setItem(LOCAL + '/' + s.round, raw); } catch { storageError(); }
    if (get(s.round) !== raw) storageError();
    sessions.set(s, {local, stored:raw});
    return s;
  }

  // Only explicit save opts a new plan or incoming package into storage.
  // Accept a verified extension of this browser's prefix, never a rollback.
  function save(s) {
    const m = meta(s);
    if (m.stored !== null) return assertCurrent(s);
    const old = load(s.round);
    if (!old) return persist(s,null,false);
    conflict(samePolicy(s,old) && s.completed >= old.completed);
    const merged = mergePrefix(old.rawReceipts,s.rawReceipts);
    const previous = meta(old);
    if (s.completed === old.completed && J(s.pending) === J(old.pending)) {
      return make(s,merged,s.pending,old.retired,previous.local,previous.stored);
    }
    if (old.pending) {
      conflict(s.completed > old.completed);
      matchReceipt(old.pending,s.proof,s.plan);
    }
    return persist(make(s,merged,s.pending,old.retired),previous.stored,false);
  }

  function checked(s,o,actor) {
    observation(isObservation(o) === true && o.round === s.round && o.completed === s.completed &&
      o.reviewSha256 === s.plan.reviewSha256 && o.policyDigest === s.plan.policyDigest &&
      ledger(o.ledger) && hex(o.hash) && timestamp(o.closedAtMs) && timestamp(o.checkedAtMs) &&
      o.checkedAtMs - o.closedAtMs >= -2000 && o.checkedAtMs - o.closedAtMs <= 35000 &&
      o.ledger >= s.plan.planningLedger && Array.isArray(o.accounts));
    const last = s.proof?.stages.at(-1);
    observation(!last || (o.ledger >= last.ledger && (o.ledger === last.ledger ?
      o.closedAtMs === Date.parse(last.closedAtUtc) : o.closedAtMs > Date.parse(last.closedAtUtc))));
    const matches = o.accounts.filter(a => a.id === actor);
    observation(matches.length === 1 && u64(matches[0].sequence));
    return matches[0].sequence;
  }
  // Local choice only. Keep the public handoff unchanged until an exact
  // original is reserved. Another tab or a reload must select again.
  function reviewClose(s,o,nowMs) {
    const m = meta(assertCurrent(s));
    hold(!s.pending && currentStep(s) && canEnd(s.plan,s.completed));
    if (o === null) {
      current(m.previous && deadlineReviews.delete(s));
      return m.previous;
    }
    hold(!s.deadlineClose);
    compare(s,o,nowMs,isObservation);
    const session = Object.freeze({...s,deadlineClose:closeAt(s.plan,s.completed)});
    available(session,o);
    sessions.set(session,{...m,previous:s});
    deadlineReviews.add(session);
    return session;
  }
  function original(s,q,o) {
    const m = meta(assertCurrent(s));
    const step = currentStep(s);
    hold(!s.pending && step);
    const sequence = checked(s,o,step.actor);
    if (s.deadlineClose) {
      hold(deadlineReviews.has(s) && q?.deadlineClose === true && isQuote(q,s) === true &&
        q.method === 'close' && q.role === step.role && q.index === null && q.amountStroops === step.amountStroops &&
        q.destination === step.destination && q.instanceHash === o.instanceHash &&
        q.ledgerHash === o.hash && q.entrySetSha256 === o.entrySetSha256);
      compare(s,o,o.checkedAtMs,isObservation);
      available(s,o,q.feeStroops);
    } else hold(!q?.deadlineClose);
    need(q && isQuote(q) === true && Object.isFrozen(q) && q.round === s.round && Object.is(q.ordinal,s.completed) &&
      q.actor === step.actor && q.policyDigest === s.plan.policyDigest && q.reviewSha256 === s.plan.reviewSha256 &&
      q.saltHex === s.saltHex && q.ledger === o.ledger && q.sequence === sequence &&
      q.txSequence === String(BigInt(sequence)+1n) && q.expiresAtMs > o.checkedAtMs,
      'QUOTE', 'Check the selected round, step, original hash and fee payer against a new review.');
    const pending = {ordinal:s.completed, actor:step.actor, txHash:q.txHash, feeStroops:q.feeStroops,
      sequence, ledger:o.ledger, ledgerHash:o.hash, maxLedger:q.maxLedger, expiresAtMs:q.expiresAtMs,
      stateSha256:stateIdentity(o), sent:false,...(s.deadlineClose ? {deadlineClose:true} : {})};
    const saved = persist(make(s,s.rawReceipts,pending,s.retired,true),m.stored,true);
    deadlineReviews.delete(s);
    dispatchOnce.add(saved);
    return saved;
  }
  // Write before handing a payload to transport. A missing response, exception
  // or reload cannot be interpreted as permission to attempt a second dispatch.
  function markSent(s) {
    const m = meta(assertCurrent(s));
    hold(s.pending && !s.pending.sent && m.local && dispatchOnce.delete(s));
    return persist(make(s,s.rawReceipts,{...s.pending,sent:true},s.retired,true),m.stored,true);
  }
  function append(s,rawReceipt) {
    const m = meta(assertCurrent(s));
    hold(s.pending);
    const next = make(s,[...s.rawReceipts,rawReceipt],null,s.retired);
    matchReceipt(s.pending,next.proof,s.plan);
    return persist(next,m.stored,false);
  }
  function expireNeverSent(s,o,nowMs) {
    const m = meta(assertCurrent(s)), p = s.pending;
    hold(p && !p.sent && m.local);
    const sequence = checked(s,o,p.actor);
    observation(timestamp(nowMs) && nowMs >= o.checkedAtMs && nowMs-o.closedAtMs >= -2000 &&
      nowMs-o.closedAtMs <= 35000 && o.hash !== p.ledgerHash && sequence === p.sequence &&
      stateIdentity(o) === p.stateSha256);
    bounds(o.ledger > p.maxLedger && o.closedAtMs > p.expiresAtMs && nowMs > p.expiresAtMs);
    const record = {original:p, verifiedLedger:o.ledger, verifiedHash:o.hash, verifiedClosedAtMs:o.closedAtMs};
    return persist(make(s,s.rawReceipts,null,[...s.retired,record]),m.stored,false);
  }
  function guidance(s) {
    const m = meta(s);
    if (shortened(s.plan,s.proof?.stages))
      return s.completed + ' receipts replayed through the close after the claim cutoff. Check the final state separately.';
    if (!s.pending) return s.completed === s.plan.stages.length ?
      (s.plan.path ? s.completed : 'Seven') + ' receipts replayed. Check the final state separately.' :
      'Check the current round and fee payer before reviewing another step.';
    if (!m.local || s.pending.sent)
      return 'Check the original transaction hash. Keep this step locked until its exact successful receipt can be reconciled.';
    return 'Check the original hash first. Only a locally recorded, never-dispatched operation can be retired. Verify a fresh ledger and close time strictly past both limits, with unchanged fee payer sequence and round state.';
  }
  return Object.freeze({start, reopen, serialize, save, load, assertCurrent, reviewClose, original, markSent,
    append, expireNeverSent, guidance});
}
// Only pure data helpers and namespace constants are shared across versions.
const recoveryData = Object.freeze({LOCAL, INDEPENDENT_LOCAL, flags, mergePrefix, publicInputs, stateIdentity,
  digest, deepFreeze, parse, encode, hex, contract, timestamp, ledger, u64});
module.exports = Object.freeze({createRecovery, LIMIT, recoveryData,isDeadlineReview:s=>deadlineReviews.has(s)});
