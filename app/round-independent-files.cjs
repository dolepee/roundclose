'use strict';

// Public handoffs contain a redacted policy and a confirmed receipt prefix.
// Browser-local reservations and post-receipt state checks never travel in
// a file. The caller holds the same exclusive round lock as the legacy flow.
const {recoveryData, LIMIT} = require('./round-recovery.cjs');
const {LOCAL:LEGACY, INDEPENDENT_LOCAL:LOCAL, flags, mergePrefix, publicInputs, stateIdentity,
  digest, deepFreeze, parse, encode, hex, contract, timestamp, ledger} = recoveryData;
const {reviewIndependent, isCommittee, roundIdentitySha256, historySha256} = require('./round-independent.cjs');
const {canonicalChoice, marker, matchReceipt, verifyLocal} = require('./independent-files-markers.cjs');
const {verifyReceiptPrefix} = require('./organizer-round-receipts.cjs');
const match = require('./round-match.cjs');
const SCHEMA = 'roundclose/round-handoff/v3';
const COMMITTEE = 'roundclose/round-handoff/v4';
const LAST = 'roundclose/last-round/v3';
const J = JSON.stringify;

function need(ok, code, hint) {
  if (!ok) throw Object.assign(Error(hint), {code:'RECOVERY_' + code});
}
const intact = ok => need(ok, 'PACKET', 'Choose a complete independent review round file.');
const conflict = ok => need(ok, 'CONFLICT', 'This browser has another record. Reopen the latest file for this round.');
const current = ok => need(ok, 'STALE', 'This record changed. Reopen the latest saved round before continuing.');
const hold = ok => need(ok, 'UNRESOLVED', 'Keep the original hash and check its receipt before continuing.');
const observed = ok => need(ok, 'OBSERVATION', 'Check the current state against the latest verified receipts.');
const storageError = () => need(false, 'STORAGE', 'This browser could not confirm the saved record. Stop and keep the original hash.');

function packet(s) {
  const {plan,saltHex,round,roundIdentitySha256,historySha256,rawReceipts} = s;
  const body = {schema:isCommittee(plan)?COMMITTEE:SCHEMA,network:plan.network,path:plan.path,policy:plan.policy,
    policyDigest:plan.policyDigest,planningLedger:plan.planningLedger,claimModes:plan.claimModes,
    saltHex,round,roundIdentitySha256,historySha256,rawReceipts};
  return {...body,packageSha256:digest(body)};
}
function replay(plan,round,rawReceipts) {
  intact(Array.isArray(rawReceipts) && rawReceipts.length <= 10);
  if (!rawReceipts.length) return null;
  try { return verifyReceiptPrefix({plan,round,rawReceipts}); }
  catch { need(false, 'RECEIPT', 'Check the complete ordered receipts, signers and round.'); }
}
function checkAnchor(s, a) {
  if (a === null) return;
  const last = s.proof?.stages.at(-1);
  const {historySha256,ledger:l,hash,closedAtMs} = a;
  intact(historySha256 === s.historySha256 && ledger(l) && l >= s.plan.planningLedger && hex(hash) &&
    timestamp(closedAtMs) && (!last || (l === last.ledger ? closedAtMs === Date.parse(last.closedAtUtc) :
      l > last.ledger && closedAtMs > Date.parse(last.closedAtUtc))) &&
    J(a) === J({historySha256,ledger:l,hash,closedAtMs}));
}
function observationAnchor(s,o) {
  return {historySha256:s.historySha256,ledger:o.ledger,hash:o.hash,closedAtMs:o.closedAtMs};
}
function extendsAnchor(anchor,receipt) {
  // A checked, closed ledger cannot later acquire another write. Ordering
  // within one ledger still works when replaying a complete supplied prefix.
  conflict(!anchor || (receipt.ledger > anchor.ledger && Date.parse(receipt.closedAtUtc) > anchor.closedAtMs));
}

function createIndependentRecovery({deriveRound, storage, isObservation = () => false, isQuote = () => false}) {
  need([deriveRound,isObservation,isQuote].every(f => typeof f === 'function'),
    'DEPENDENCIES', 'The round verifier is unavailable.');
  const sessions = new WeakMap(), dispatchOnce = new WeakSet();
  // A different choice can share the same ordinal, contract and actor.
  // Only the most recent selected session in this tab can reserve an original.
  let activeSelection = null;
  function assertSession(s) {
    current(sessions.has(s));
    return s;
  }
  function issue(base, {rawReceipts = base.rawReceipts, selection = null, pending = null,
    retired = [], anchor = null, stored = null} = {}) {
    const {inputs,plan,saltHex,round} = base;
    const proof = sessions.has(base) && rawReceipts === base.rawReceipts
      ? base.proof : replay(plan,round,rawReceipts);
    const s = {inputs,plan,saltHex,round,rawReceipts,completed:rawReceipts.length,proof,
      roundIdentitySha256:roundIdentitySha256(plan,saltHex,round),
      historySha256:historySha256(plan,round,proof),pending,retired,
      selection:pending?.selection ?? selection,locallyReserved:pending !== null,
      reconciled:anchor !== null, ...flags};
    if (proof) intact(proof.historySha256 === s.historySha256 &&
      proof.roundIdentitySha256 === s.roundIdentitySha256);
    checkAnchor(s,anchor);
    verifyLocal(s);
    deepFreeze(s);
    sessions.set(s, {stored,anchor:deepFreeze(anchor)});
    return s;
  }
  function start(inputs,saltHex) {
    const plan = reviewIndependent(inputs);
    intact(hex(saltHex));
    const round = deriveRound(plan,saltHex);
    intact(contract(round));
    const clean = {manifestRaw:inputs.manifestRaw,artifactRaw:inputs.artifactRaw,
      claimModes:plan.claimModes,path:plan.path};
    return issue({inputs:clean,plan,saltHex,round}, {rawReceipts:[]});
  }
  function unpack(doc, local = false) {
    need([SCHEMA,COMMITTEE].includes(doc?.schema), 'SCHEMA', 'This file is not an independent review handoff. Open it in its original mode.');
    let base;
    try {
      intact(doc.network === 'Stellar Testnet' && doc.path === 'independent' && contract(doc.round));
      base = start({...publicInputs(doc),path:doc.path}, doc.saltHex);
      intact((doc.schema === COMMITTEE) === isCommittee(base.plan) &&
        doc.round === base.round && doc.policyDigest === base.plan.policyDigest &&
        doc.roundIdentitySha256 === base.roundIdentitySha256);
    } catch { intact(false); }
    const s = issue(base,{rawReceipts:doc.rawReceipts});
    intact((local || s.completed > 0) && J(doc) === J(packet(s)));
    return s;
  }
  function reopen(raw) { return unpack(parse(raw)); }

  function get(round) {
    intact(contract(round));
    let legacy, raw;
    try {
      legacy = storage.getItem(LEGACY + '/' + round);
      raw = storage.getItem(LOCAL + '/' + round);
    } catch { storageError(); }
    if (raw !== null && typeof raw !== 'string') storageError();
    conflict(legacy === null);
    return raw;
  }
  function assertCurrent(s) {
    const {stored} = sessions.get(assertSession(s));
    current(stored !== null && get(s.round) === stored);
    return s;
  }
  function serialize(s) {
    assertCurrent(s);
    hold(!s.pending);
    observed(s.completed > 0 && s.reconciled);
    return encode(packet(s));
  }
  function journal(s) {
    const {anchor} = sessions.get(assertSession(s));
    const body = {schema:LOCAL,packet:packet(s),pending:s.pending,retired:s.retired,anchor};
    return encode({...body,journalSha256:digest(body)});
  }
  function load(round) {
    const raw = get(round);
    if (raw === null) return null;
    const doc = parse(raw);
    intact(doc?.schema === LOCAL && doc.packet?.round === round);
    const base = unpack(doc.packet,true);
    const s = issue(base,{pending:doc.pending,retired:doc.retired,anchor:doc.anchor,stored:raw});
    intact(raw === journal(s));
    return s;
  }
  function persist(s,expected) {
    const raw = journal(s);
    current(get(s.round) === expected);
    try { storage.setItem(LOCAL + '/' + s.round,raw); } catch { storageError(); }
    if (get(s.round) !== raw) storageError();
    sessions.get(s).stored = raw;
    return s;
  }
  function save(s) {
    const {stored} = sessions.get(assertSession(s));
    if (stored !== null) return assertCurrent(s);
    const old = load(s.round);
    if (!old) return persist(s,null);
    conflict(old.roundIdentitySha256 === s.roundIdentitySha256 && old.completed <= s.completed);
    // A file must never replace a local, unresolved original. Look it up
    // first, even if a later file purports to contain that receipt.
    hold(!old.pending);
    const rawReceipts = mergePrefix(old.rawReceipts,s.rawReceipts);
    if (old.completed === s.completed) {
      conflict(old.historySha256 === s.historySha256);
      return old;
    }
    extendsAnchor(sessions.get(old).anchor,s.proof.stages[old.completed]);
    const next = issue(s,{rawReceipts,retired:old.retired});
    conflict(next.historySha256 === s.historySha256);
    return persist(next,sessions.get(old).stored);
  }

  function select(s,choice,at) {
    const meta = sessions.get(assertCurrent(s));
    hold(!s.pending);
    activeSelection = null;
    const selection = choice === null ? null : canonicalChoice(s,choice,at);
    const next = issue(s,{...meta,selection,retired:s.retired});
    if (selection) activeSelection = next;
    return next;
  }
  function checked(s,o,nowMs) {
    observed(o && ledger(o.ledger) && hex(o.hash) && timestamp(o.closedAtMs) && timestamp(o.checkedAtMs) &&
      timestamp(nowMs) && o.ledger >= s.plan.planningLedger && o.roundIdentitySha256 === s.roundIdentitySha256 &&
      o.historySha256 === s.historySha256);
    match.compare(s,o,nowMs,isObservation);
    const anchor = sessions.get(s).anchor;
    observed(!anchor || (o.ledger === anchor.ledger ? o.hash === anchor.hash && o.closedAtMs === anchor.closedAtMs :
      o.ledger > anchor.ledger && o.closedAtMs > anchor.closedAtMs));
    return o;
  }
  function reconcile(s,o,nowMs) {
    const {stored,anchor:previous} = sessions.get(assertCurrent(s));
    hold(!s.pending);
    current(!s.selection || activeSelection === s);
    checked(s,o,nowMs);
    const anchor = observationAnchor(s,o);
    if (J(anchor) === J(previous)) return s;
    const checkedSession = persist(issue(s,{anchor,selection:s.selection,retired:s.retired}),stored);
    if (s.selection) activeSelection = checkedSession;
    return checkedSession;
  }

  // The estimate can be older than a fresh head at the wallet prompt. Check
  // the exact quote against its own ledger, then recheck current terms and
  // margins against the separately issued, fresh observation before writing.
  function original(s,q,o,nowMs,head = o) {
    const {stored} = sessions.get(assertCurrent(s));
    hold(!s.pending && s.selection && !s.proof?.state.closed);
    current(activeSelection === s);
    observed(!s.completed || s.reconciled);
    checked(s,o,o?.checkedAtMs);
    checked(s,head,nowMs);
    const t = canonicalChoice(s,s.selection,o.ledger);
    need(isQuote(q,s) === true && q?.ledger === o.ledger && q.ledgerHash === o.hash &&
      q.entrySetSha256 === o.entrySetSha256 &&
      q.roundIdentitySha256 === s.roundIdentitySha256 && q.historySha256 === s.historySha256 &&
      q.actionSha256 === digest(t) && q.actionKey === t.actionKey,
      'QUOTE','Review a fresh estimate of the exact selected action.');
    match.recheck(o,head,t.actor);
    match.checkQuote(s,q,isQuote,nowMs,head);
    const pending = marker(s,q,o);
    activeSelection = null;
    const held = persist(issue(s,{pending,retired:s.retired,anchor:observationAnchor(s,head)}),stored);
    dispatchOnce.add(held);
    return held;
  }
  function markSent(s) {
    const {stored,anchor} = sessions.get(assertCurrent(s));
    hold(s.pending && !s.pending.sent && dispatchOnce.delete(s));
    return persist(issue(s,{pending:{...s.pending,sent:true},retired:s.retired,anchor}),stored);
  }
  function append(s,rawReceipt) {
    const {stored} = sessions.get(assertCurrent(s));
    hold(s.pending);
    const next = issue(s,{rawReceipts:[...s.rawReceipts,rawReceipt],retired:s.retired});
    matchReceipt(s.pending,next.proof);
    extendsAnchor(sessions.get(s).anchor,next.proof.stages[s.completed]);
    // Persist the receipt before making the separate, fallible state read.
    return persist(next,stored);
  }
  function expireNeverSent(s,o,nowMs) {
    const {stored} = sessions.get(assertCurrent(s)), p = s.pending;
    hold(p && !p.sent && s.locallyReserved);
    checked(s,o,nowMs);
    const accounts = o.accounts.filter(a => a.id === p.actor);
    observed(accounts.length === 1 && accounts[0].sequence === p.sequence &&
      stateIdentity(o) === p.stateSha256 && o.hash !== p.ledgerHash);
    need(o.ledger > p.maxLedger && o.closedAtMs > p.expiresAtMs && nowMs > p.expiresAtMs,
      'EXPIRY', 'Wait until the ledger and close time are both past the original limits.');
    const record = {original:p,verifiedLedger:o.ledger,verifiedHash:o.hash,verifiedClosedAtMs:o.closedAtMs};
    const anchor = observationAnchor(s,o);
    return persist(issue(s,{retired:[...s.retired,record],anchor}),stored);
  }
  function guidance(s) {
    assertSession(s);
    if (s.pending) return s.pending.sent ?
      'Check only the original hash. Keep this action locked until its exact receipt can be reconciled.' :
      'Look up the original hash. Only an unsent local reservation may be retired after both expiry limits and fresh state and account checks.';
    if (s.completed && !s.reconciled) return 'Check the current round against the saved receipts before sharing the file or continuing.';
    if (s.proof?.state.closed) return 'Closed round. Keep the confirmed round file and the final state report.';
    return 'Check the latest state and fee payer before choosing the next action.';
  }
  return Object.freeze({start,reopen,save,load,assertSession,assertCurrent,serialize,select,reconcile,
    original,markSent,append,expireNeverSent,guidance});
}
module.exports = Object.freeze({createIndependentRecovery,SCHEMA,COMMITTEE,LOCAL,LAST,LIMIT,roundIdentitySha256});
