'use strict';

// The guided order is A, B, then C only if A and B disagree. Neither vote
// nor claim order is encoded in the policy. This module never reads a wallet,
// a provider, a file or storage. A candidate action is not authority to sign.
const {createHash} = require('node:crypto');
const {reviewPlan} = require('./organizer-round-intake.cjs');
const {branches,NATIVE} = require('./organizer-policy-artifact.cjs');
const {TESTED_WASM,deploymentId} = require('./organizer-testnet-identity.cjs');
const {accounting} = require('./round-accounting.cjs');
const schema = 'roundclose/organizer-round-intake/v3';
const issued = new WeakSet();
const relay = 'reviewer-a-relay';
const modes = Object.freeze([relay,relay]);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isIndependent = plan => issued.has(plan);
const requireThat = (ok,code) => {
  if (!ok) throw Object.assign(Error('Independent review stopped ('+code+').'),{code});
};
function freeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.values(obj).forEach(freeze);
    Object.freeze(obj);
  }
  return obj;
}
function plain(obj,fields) {
  return obj && Object.getPrototypeOf(obj) === Object.prototype &&
    Reflect.ownKeys(obj).length === fields.length && fields.every(k => {
      const d = Object.getOwnPropertyDescriptor(obj,k);
      return d?.enumerable && Object.hasOwn(d,'value');
    });
}
// Canonical shapes reject coercions, ignored fields, hidden accessors and -0.
function same(actual,expected) {
  if (!expected || typeof expected !== 'object') return Object.is(actual,expected);
  if (!actual || typeof actual !== 'object' || Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return false;
  const fields = Reflect.ownKeys(expected);
  return fields.length === Reflect.ownKeys(actual).length && fields.every(k => {
    const d = Object.getOwnPropertyDescriptor(actual,k);
    return d && d.enumerable === Object.getOwnPropertyDescriptor(expected,k).enumerable &&
      Object.hasOwn(d,'value') && same(d.value,expected[k]);
  });
}

function reviewIndependent(inputs) {
  const files = ['manifestRaw','artifactRaw'];
  requireThat(plain(inputs,files) || (plain(inputs,[...files,'path','claimModes']) &&
    inputs.path === 'independent' && same(inputs.claimModes,modes)), 'INDEPENDENT_INPUTS');
  // Reuse the stronger existing intake (two strictly positive bonuses). Discard
  // its proposed sequence entirely. No legacy plan is issued as an independent one.
  const source = reviewPlan({manifestRaw:inputs.manifestRaw,artifactRaw:inputs.artifactRaw,
    path:'reject-all',claimModes:modes});
  const p = source.policy;
  const bonusStroops = branches(p).rows.map(r => r.rejectionBonus);
  const binding = {schema,path:'independent',networkPassphrase:source.networkPassphrase,
    wasmHash:TESTED_WASM,policyDigest:source.policyDigest,planningLedger:source.planningLedger,
    voterOrder:p.reviewers,claimModes:modes,claimPayer:p.reviewers[0],closePayer:p.reviewers[0]};
  // A handoff replaces display names. Bind the checked contract fields and
  // role rules, never display text, its hash or the formatting of the files.
  const body = {...binding,inputSha256:hash(binding),artifactBodySha256:source.artifactBodySha256,
    scope:'Independent Testnet review. Votes and award collection are undecided.',
    network:source.network,policy:p,bonusStroops,decisionThrough:p.decision_end,
    claimThrough:p.claim_end,requiredLiveUntil:source.requiredLiveUntil,
    poolStroops:source.poolStroops,capStroops:p.recipient_cap,round:null,receiptCount:0,
    offlineOnly:true,ACTUAL_ENABLED:false,transportEnabled:false,currentAuthority:false,
    ownershipVerified:false,currentEligibilityVerified:false,liveStateVerified:false,
    receiptProvenanceVerified:false,ledgerEntryInclusionProven:false,paymentAuthority:false,
    mayAdvance:false,mayQuote:false,mayPrepare:false,maySimulate:false,maySign:false,maySend:false,
    mayDeploy:false,mayFund:false};
  const plan = freeze({...body,title:source.title,reviewSha256:hash(body)});
  issued.add(plan);
  return plan;
}
function roundIdentitySha256(plan,saltHex,round) {
  requireThat(isIndependent(plan) && typeof saltHex === 'string' && /^[0-9a-f]{64}$/.test(saltHex) &&
    !/^0+$/.test(saltHex) && round !== NATIVE && deploymentId(plan.policy.sponsor,saltHex) === round,'ROUND_IDENTITY');
  return hash(['roundclose/round-identity/v3',plan.reviewSha256,saltHex,round]);
}
function historySha256(plan,round,proof=null) {
  requireThat(isIndependent(plan) && typeof round === 'string' && /^C[A-Z2-7]{55}$/.test(round) && round !== NATIVE &&
    (proof === null || (proof.round === round && proof.reviewSha256 === plan.reviewSha256 &&
    proof.policyDigest === plan.policyDigest && proof.count === proof.stages.length)), 'HISTORY_IDENTITY');
  // Exclude RPC request IDs and moving server retention bounds. The signing
  // and recovery boundaries separately require an issued, verified proof.
  return hash(['roundclose/round-history/v3',plan.reviewSha256,round,
    proof ? proof.stages.map(s => [s.txHash,s.ledger,s.applicationOrder,s.closedAtUtc,s.receiptSha256,
      s.instanceHash,s.balanceModifiedLedger]) : []]);
}
const actionKey = s => s.method + ':' + (s.index ?? '-');
const empty = freeze({approvals:0,base_paid:0,closed:false,decision:['Pending'],funded:false,
  rejections:0,total_paid:'0',total_refunded:'0',tranche_expired:false,tranche_paid:0});
const initialState = () => empty;
const bits = n => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1);
const canonicalAmount = s => typeof s === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(s);

function validate(plan,s,ordinal,ledger) {
  requireThat(isIndependent(plan) && Number.isSafeInteger(ledger) && ledger >= plan.planningLedger &&
    ledger <= 0xffffffff && Number.isInteger(ordinal) && !Object.is(ordinal,-0) &&
    ordinal >= 0 && ordinal <= 10,'PLAN_OR_LEDGER');
  requireThat(plain(s,Object.keys(empty)) && Array.isArray(s.decision) &&
    ['Pending','Approved','Rejected','Expired'].some(name => same(s.decision,[name])) &&
    canonicalAmount(s.total_paid) && canonicalAmount(s.total_refunded) &&
    [s.base_paid,s.tranche_paid,s.approvals,s.rejections].every(n => Number.isInteger(n) &&
      n >= 0 && n <= 7 && !Object.is(n,-0)), 'REVIEW_STATE');
  const a = accounting({policy:plan.policy,state:s,bonuses:plan.bonusStroops,pool:plan.poolStroops,ledger});
  const voted = s.approvals | s.rejections;
  requireThat(s.tranche_expired === a.expired && (!a.expired || s.closed) &&
    [0,1,3,7].includes(voted) && (voted !== 7 || ((s.approvals & 3) !== 3 && (s.rejections & 3) !== 3)) &&
    (s.funded ? ordinal === 2 + bits(voted) + bits(s.base_paid) + bits(s.tranche_paid) + Number(s.closed) :
      (ordinal <= 1 && same(s,empty))), 'REVIEW_PREFIX');
  return a;
}

// Cutoffs here are contract boundaries. Earlier quoting and signing margins
// belong at the wire / observation boundary, not in historical receipt replay.
function choices(plan,state,ordinal,ledger) {
  const a = validate(plan,state,ordinal,ledger);
  const p = plan.policy, out = [];
  function stage(name,method,index,role,actor,destination,destinationKind,amountStroops,authorization,argumentList,through,condition) {
    out.push({ordinal,stage:name,method,index,actionKey:actionKey({method,index}),role,actor,feePayer:actor,
      destination,destinationKind,amountStroops,asset:p.asset,authorization,argumentList,
      allowed:{after:method === 'close' ? p.claim_end : null,through},condition});
  }
  if (state.closed) return freeze(out);
  if (ordinal === 0) {
    if (ledger < p.decision_end) stage('deploy','deploy',null,'sponsor',p.sponsor,null,'none','0','source-create-v2',
      [{type:'policy',value:plan.policyDigest}],p.decision_end-1,'Create the round with the reviewed policy and fixed roles.');
  } else if (!state.funded) {
    if (ledger <= p.decision_end) stage('fund','fund',null,'sponsor',p.sponsor,null,'future-round',plan.poolStroops,
      'sponsor-and-native-transfer',[],p.decision_end,'Fund the verified round with the full committed pool.');
  } else if (ledger > p.claim_end) {
    const residual = a.remaining > 0n;
    stage('close-after-claim-cutoff','close',null,'reviewer-a-close',p.reviewers[0],residual ? p.sponsor : null,
      residual ? 'sponsor' : 'none',String(a.remaining),'none',[],null,residual ?
        'Return all unclaimed principal to the fixed sponsor and close.' : 'Close the fully paid round with no transfer.');
  } else {
    if (a.pending && ledger <= p.decision_end) {
      const index = bits(state.approvals | state.rejections);
      const actor = p.reviewers[index];
      for (const method of ['approve','reject']) {
        stage('reviewer-'+'abc'[index],method,index,'reviewer',actor,null,'none','0','reviewer-only',
          [{type:'address',value:actor}],p.decision_end,
          method === 'approve' ? 'Vote to approve the held award. Voting moves no funds.' :
            'Vote to reject the held award. Voting moves no funds.');
      }
    }
    function claim(index,method,name,amount,condition) {
      stage(name,method,index,relay,p.reviewers[0],p.recipients[index],'recipient',amount,
        'none',[{type:'u32',value:index}],p.claim_end,condition);
    }
    for (const i of [0,2]) if (!(state.base_paid & (1 << i))) {
      claim(i,'claim_base',i ? 'clear-3' : 'clear',p.baseline[i],'Relay the unpaid clear award to its fixed recipient.');
    }
    if (a.approved && !(state.tranche_paid & 2)) {
      claim(1,'claim_tranche','held',p.baseline[1],'Relay the approved award to its fixed recipient.');
    }
    if (a.rejected) for (const i of [0,2]) if (!(state.tranche_paid & (1 << i))) {
      claim(i,'claim_tranche',i ? 'bonus-3' : 'bonus-1',plan.bonusStroops[i],'Relay the fixed rejection bonus separately from the clear award.');
    }
  }
  return freeze(out);
}
function transition(plan,state,ordinal,stage,ledger) {
  const selected = choices(plan,state,ordinal,ledger).find(candidate => same(stage,candidate));
  requireThat(selected,'INELIGIBLE_ACTION');
  const next = {...state};
  const method = selected.method;
  if (method === 'fund') next.funded = true;
  if (method === 'approve' || method === 'reject') {
    const approval = method === 'approve';
    const mask = approval ? 'approvals' : 'rejections';
    next[mask] |= 1 << selected.index;
    if (bits(next[mask]) === 2) next.decision = [approval ? 'Approved' : 'Rejected'];
  }
  if (method === 'claim_base' || method === 'claim_tranche') {
    next[method === 'claim_base' ? 'base_paid' : 'tranche_paid'] |= 1 << selected.index;
    next.total_paid = String(BigInt(state.total_paid) + BigInt(selected.amountStroops));
  }
  if (method === 'close') {
    if (next.decision[0] === 'Pending') {
      next.decision = ['Expired'];
      next.tranche_expired = true;
    }
    next.closed = true;
    next.total_refunded = String(BigInt(state.total_refunded) + BigInt(selected.amountStroops));
  }
  validate(plan,next,ordinal+1,ledger);
  return freeze(next);
}
module.exports = Object.freeze({reviewIndependent,isIndependent,initialState,choices,transition,
  actionKey,roundIdentitySha256,historySha256});
