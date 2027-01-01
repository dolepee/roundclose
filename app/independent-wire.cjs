'use strict';

// Only a replayed, immutable prefix can drive the independent transaction
// codec. There is no stage counter shortcut for a decision or for closing.
const {createHash} = require('node:crypto');
const {isIndependent:issuedPlan, isCommittee, initialState, choices, transition, roundIdentitySha256, historySha256} =
  require('./round-independent.cjs');
const {isIndependentProof} = require('./organizer-round-receipts.cjs');
const {NATIVE, branches} = require('./organizer-policy-artifact.cjs');
const {TESTED_WASM} = require('./organizer-testnet-identity.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const requireThat = (ok,code) => {
  if (!ok) throw Object.assign(Error('Independent round check stopped (' + code + ').'),{code});
};
const checked = new WeakMap();

// A copied or unverified independent plan must never enter a legacy branch merely
// because it lost the constructor's in-memory identity.
function isIndependent(plan) {
  const issued = issuedPlan(plan);
  if (plan?.path === 'independent' || ['roundclose/organizer-round-intake/v3',
      'roundclose/organizer-round-intake/v4'].includes(plan?.schema)) {
    requireThat(issued, 'REVIEW_REQUIRED');
  }
  return issued;
}

function prefix(session) {
  if (checked.has(session)) return checked.get(session);
  requireThat(session && Object.isFrozen(session) &&
    ['plan','round','saltHex','completed','rawReceipts','proof','selection','roundIdentitySha256','historySha256']
      .every(k => Object.hasOwn(Object.getOwnPropertyDescriptor(session,k) ?? {},'value')), 'REVIEW_REQUIRED');
  const {plan,round,saltHex,completed:n,rawReceipts,proof} = session;
  requireThat(isIndependent(plan) && plan.wasmHash === TESTED_WASM &&
    session.roundIdentitySha256 === roundIdentitySha256(plan,saltHex,round), 'OTHER_ROUND');
  requireThat(Number.isSafeInteger(n) && n >= 0 && !Object.is(n,-0) &&
    Array.isArray(rawReceipts) && Object.isFrozen(rawReceipts) && rawReceipts.length === n &&
    (n === 0 ? proof === null : isIndependentProof(proof) && proof.count === n &&
      proof.history.length === n && proof.stages.length === n && proof.round === round &&
      proof.policyDigest === plan.policyDigest && proof.reviewSha256 === plan.reviewSha256 &&
      proof.roundIdentitySha256 === session.roundIdentitySha256 &&
      proof.historySha256 === session.historySha256) &&
    historySha256(plan,round,proof) === session.historySha256, 'RECEIPTS');
  // Hash each immutable raw file once per session. Recovery may have reissued
  // an equivalent plan with redacted display names, but never different terms.
  for (let i = 0; i < n; i++) {
    const raw = Object.getOwnPropertyDescriptor(rawReceipts,String(i))?.value;
    requireThat(typeof raw === 'string' && sha(raw) === proof.stages[i].rawSha256, 'RECEIPTS');
  }
  const value = Object.freeze({state:proof?.state ?? initialState(), history:proof?.history ?? Object.freeze([]),
    historySha256:session.historySha256, roundIdentitySha256:session.roundIdentitySha256});
  checked.set(session,value);
  return value;
}

// A choice may be old, absent or ineligible. Re-derive it at the actual
// checked ledger, then independently derive every wire-facing term. Never
// construct a transaction directly from a file label or a selected object.
function selected(session,ledger) {
  const {state} = prefix(session);
  const {plan,completed:n,selection,proof} = session;
  requireThat(!state.closed, 'CLOSED');
  requireThat(selection && Object.isFrozen(selection), 'ACTION_REQUIRED');
  requireThat(!proof || ledger >= proof.stages.at(-1).ledger, 'STALE_LEDGER');
  const next = transition(plan,state,n,selection,ledger);
  const step = choices(plan,state,n,ledger).find(t => t.actionKey === selection.actionKey);
  requireThat(step, 'INELIGIBLE_ACTION');
  const {method,index} = step, p = plan.policy;
  const vote = method === 'approve' || method === 'reject', base = method === 'claim_base';
  const claim = base || method === 'claim_tranche', close = method === 'close';
  const deploy = method === 'deploy', fund = method === 'fund';
  requireThat(deploy === (n === 0) && fund === (n === 1) && (deploy || fund || vote || claim || close) &&
    (vote || claim ? Number.isInteger(index) && index >= 0 && index <= 2 : index === null), 'STEP');
  const flexible = isCommittee(plan) && (claim || close);
  const payer = flexible ? step.relayIndex : 0;
  requireThat([0,1,2].includes(payer) && !Object.is(payer,-0) &&
    (flexible || !Object.hasOwn(step,'relayIndex')), 'STEP_PAYER');
  const actor = vote ? p.reviewers[index] : deploy || fund ? p.sponsor : p.reviewers[payer];
  const role = vote ? 'reviewer' : claim || close ? 'reviewer-'+'abc'[payer]+(claim?'-relay':'-close') : 'sponsor';
  const authorization = vote ? 'reviewer-only' : deploy ? 'source-create-v2' :
    fund ? 'sponsor-and-native-transfer' : 'none';
  const amount = fund ? plan.poolStroops : close ?
    String(BigInt(plan.poolStroops) - BigInt(state.total_paid) - BigInt(state.total_refunded)) :
    !claim ? '0' : base || index === p.dispute ? p.baseline[index] : branches(p).rows[index].rejectionBonus;
  const destination = claim ? p.recipients[index] : close && amount !== '0' ? p.sponsor : null;
  const kind = claim ? 'recipient' : fund ? 'future-round' : destination ? 'sponsor' : 'none';
  const args = deploy ? [{type:'policy',value:plan.policyDigest}] : vote ? [{type:'address',value:actor}] :
    claim ? [{type:'u32',value:index}] : [];
  const through = close ? null : deploy ? p.decision_end - 1 : claim ? p.claim_end : p.decision_end;
  requireThat(step.ordinal === n && step.actor === actor && step.feePayer === actor && step.role === role &&
    step.asset === NATIVE && step.authorization === authorization && step.amountStroops === amount &&
    step.destination === destination && step.destinationKind === kind && step.allowed.through === through &&
    step.allowed.after === (close ? p.claim_end : null) &&
    JSON.stringify(step.argumentList) === JSON.stringify(args), 'STEP_TERMS');
  const binding = {roundIdentitySha256:session.roundIdentitySha256,historySha256:session.historySha256,
    actionKey:step.actionKey,actionSha256:sha(JSON.stringify(step))};
  if (vote) {
    const yes = method === 'approve', bit = 1 << index;
    const mask = (yes ? state.approvals : state.rejections) | bit;
    const expected = (mask & (mask-1)) ? (yes ? 'Approved' : 'Rejected') : 'Pending';
    requireThat(!((state.approvals | state.rejections) & bit) && next.decision[0] === expected &&
      next.total_paid === state.total_paid && next.total_refunded === state.total_refunded, 'VOTE_OUTCOME');
    binding.expectedDecision = expected;
  }
  return {step,binding};
}

module.exports = Object.freeze({isIndependent,prefix,selected});
