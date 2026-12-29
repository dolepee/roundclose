'use strict';

// Offline practice inputs only. The adapter starts from an already deployed,
// unfunded instance and consumes the actions as hypothetical confirmations.
const {inspectDraft} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const {fromManifest} = require('../app/organizer-policy-artifact.cjs');
const {reviewIndependent, initialState, choices, transition} = require('../app/round-independent.cjs');

function decimal(stroops) {
  const n = BigInt(stroops);
  return String(n / 10000000n) + '.' + String(n % 10000000n).padStart(7, '0');
}
function inputsFor(policy, planningLedger, label = 'Offline review') {
  const p = policy;
  const fields = {
    title:label, asset:p.asset, sponsor:p.sponsor, cap:decimal(p.recipient_cap),
    reviewer1:p.reviewers[0], reviewer2:p.reviewers[1], reviewer3:p.reviewers[2],
    now:String(planningLedger), decision:String(p.decision_end), claim:String(p.claim_end),
    csv:['name,address,amount,lane', ...p.recipients.map((account,i) => [
      label+' '+(i+1),account,decimal(p.baseline[i]),i===p.dispute?'hold':'clear'
    ].join(','))].join('\n')
  };
  const draft = inspectDraft(fields);
  if (!draft.preview) throw Error('Invalid offline test policy');
  const manifestRaw = JSON.stringify(exportPracticeManifest({fields,policy:draft.preview.policy}));
  return {manifestRaw, artifactRaw:JSON.stringify(fromManifest(manifestRaw))};
}
function replay({policy,planningLedger,events}) {
  const plan = reviewIndependent(inputsFor(policy,planningLedger));
  let state = initialState(), latest = planningLedger;
  return events.map(({method,index,actor,ledger},i) => {
    if (ledger < latest) throw Error('Out of order test events');
    latest = ledger;
    const ordinal = i + 1;
    const action = choices(plan,state,ordinal,ledger).find(s =>
      s.method === method && Object.is(s.index,index) && s.actor === actor);
    if (!action) throw Error('Ineligible independent review action '+ordinal);
    state = transition(plan,state,ordinal,action,ledger);
    const remaining = BigInt(plan.poolStroops) - BigInt(state.total_paid) - BigInt(state.total_refunded);
    const {funded,decision,...rest} = state;
    return {decision:decision[0],...rest,remaining:String(funded ? remaining : 0n)};
  });
}
module.exports = {replay,inputsFor};
