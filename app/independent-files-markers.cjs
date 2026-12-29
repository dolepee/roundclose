'use strict';

// Pending originals and retirement evidence are local to the originating
// browser. Neither the marker nor its checksum is a permission or a receipt.
const {recoveryData} = require('./round-recovery.cjs');
const {choices, initialState, transition, historySha256} = require('./round-independent.cjs');
const {verifyReceiptPrefix} = require('./organizer-round-receipts.cjs');
const {hex, ledger, timestamp, u64, digest, stateIdentity} = recoveryData;
const J = JSON.stringify;
function requireRecord(ok, code = 'PACKET') {
  if (!ok) throw Object.assign(Error('Check the original transaction hash, chosen action and saved round history.'),
    {code:'RECOVERY_' + code});
}
function canonicalChoice(s, choice, at) {
  const previous = s.proof?.stages.at(-1);
  requireRecord(ledger(at) && at >= s.plan.planningLedger && (!previous || at >= previous.ledger) &&
    s.completed < 10 && !s.proof?.state.closed && choice, 'SELECTION');
  const state = s.proof?.state ?? initialState();
  // Use the rule engine's exact field check (including typed indices), then
  // retain a canonical action rather than any caller-owned object.
  try { transition(s.plan, state, s.completed, choice, at); }
  catch { requireRecord(false, 'SELECTION'); }
  const candidates = choices(s.plan, state, s.completed, at);
  const match = candidates.find(t => t.actionKey === choice.actionKey);
  requireRecord(match, 'SELECTION');
  return match;
}
function marker(s, q, o) {
  const body = {roundIdentitySha256:s.roundIdentitySha256, historySha256:s.historySha256,
    ordinal:s.completed, selection:s.selection, actionSha256:digest(s.selection), actor:s.selection.actor,
    txHash:q.txHash, feeStroops:q.feeStroops, feeCapStroops:q.feeCapStroops, sequence:q.sequence,
    ledger:q.ledger, ledgerHash:o.hash, maxLedger:q.maxLedger, createdAtMs:q.createdAtMs,
    expiresAtMs:q.expiresAtMs, stateSha256:stateIdentity(o)};
  return {...body, bindingSha256:digest(body), sent:false};
}
function verifyMarker(s, p) {
  const {roundIdentitySha256,historySha256,ordinal,selection,actionSha256,actor,txHash,
    feeStroops,feeCapStroops,sequence,ledger:at,ledgerHash,maxLedger,createdAtMs,expiresAtMs,
    stateSha256,bindingSha256,sent} = p;
  const choice = canonicalChoice(s, selection, at), through = choice.allowed.through;
  requireRecord(roundIdentitySha256 === s.roundIdentitySha256 && historySha256 === s.historySha256 &&
    Object.is(ordinal,s.completed) && actor === choice.actor && actionSha256 === digest(choice) &&
    hex(txHash) && hex(ledgerHash) && hex(stateSha256) && typeof sent === 'boolean' &&
    u64(feeStroops) && u64(feeCapStroops) && BigInt(feeStroops) > 0n && BigInt(feeStroops) <= BigInt(feeCapStroops) &&
    BigInt(feeCapStroops) <= (ordinal === 0 ? 15000000n : 1000000n) &&
    u64(sequence) && BigInt(sequence) < (1n << 63n) - 1n &&
    ledger(maxLedger) && maxLedger - at > 36 && maxLedger <= at + 120 &&
    (through === null || maxLedger <= through + 1) && timestamp(createdAtMs) && timestamp(expiresAtMs) &&
    expiresAtMs === (Math.floor(createdAtMs/1000) + 600) * 1000);
  const body = {roundIdentitySha256,historySha256,ordinal,selection:choice,actionSha256,actor,txHash,
    feeStroops,feeCapStroops,sequence,ledger:at,ledgerHash,maxLedger,createdAtMs,expiresAtMs,stateSha256};
  requireRecord(bindingSha256 === digest(body) && J(p) === J({...body,bindingSha256,sent}));
}

function matchReceipt(p, proof) {
  const r = proof?.stages[p.ordinal];
  requireRecord(r && r.txHash === p.txHash && r.source === p.actor &&
    digest(proof.history[p.ordinal]) === p.actionSha256 && r.sequence === String(BigInt(p.sequence)+1n) &&
    r.feeBidStroops === p.feeStroops && BigInt(r.feeChargedStroops) <= BigInt(p.feeStroops) &&
    r.minLedger === p.ledger && r.ledger >= p.ledger && r.ledger < p.maxLedger && r.maxLedger === p.maxLedger &&
    r.expiresAtMs === p.expiresAtMs && Date.parse(r.closedAtUtc) < p.expiresAtMs, 'ORIGINAL');
}

// Reconstruct the exact prefix that existed before an abandoned action.
// A later action at the same ordinal may legitimately be a different choice.
function verifyLocal(s) {
  const seen = new Set(s.proof?.stages.map(x => x.txHash));
  if (s.pending) {
    verifyMarker(s, s.pending);
    requireRecord(!seen.has(s.pending.txHash), 'CONFLICT');
    seen.add(s.pending.txHash);
  }
  requireRecord(Array.isArray(s.retired));
  const prior = new Map([[s.completed, s]]);
  let previous = null;
  for (const r of s.retired) {
    const p = r?.original, i = p?.ordinal;
    requireRecord(Number.isInteger(i) && i >= 0 && i <= s.completed && p.sent === false &&
      (!previous || (i >= previous.original.ordinal && p.ledger >= previous.verifiedLedger)));
    if (!prior.has(i)) {
      const {plan, round, roundIdentitySha256} = s;
      const proof = i ? verifyReceiptPrefix({plan,round,rawReceipts:s.rawReceipts.slice(0,i)}) : null;
      prior.set(i, {plan,round,roundIdentitySha256,proof,completed:i,historySha256:historySha256(plan,round,proof)});
    }
    verifyMarker(prior.get(i),p);
    const {verifiedLedger, verifiedHash, verifiedClosedAtMs} = r;
    requireRecord(ledger(verifiedLedger) && verifiedLedger > p.maxLedger && hex(verifiedHash) &&
      verifiedHash !== p.ledgerHash && timestamp(verifiedClosedAtMs) && verifiedClosedAtMs > p.expiresAtMs &&
      J(r) === J({original:p,verifiedLedger,verifiedHash,verifiedClosedAtMs}));
    requireRecord(!seen.has(p.txHash), 'CONFLICT');
    if (i < s.completed) {
      const confirmed = s.proof.stages[i];
      requireRecord(confirmed.ledger > verifiedLedger && Date.parse(confirmed.closedAtUtc) > verifiedClosedAtMs, 'CONFLICT');
    } else if (s.pending) {
      requireRecord(s.pending.ledger > verifiedLedger ||
        (s.pending.ledger === verifiedLedger && s.pending.ledgerHash === verifiedHash), 'CONFLICT');
    }
    seen.add(p.txHash);
    previous = r;
  }
}
module.exports = Object.freeze({canonicalChoice, marker, matchReceipt, verifyLocal});
