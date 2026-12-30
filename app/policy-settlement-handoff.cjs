'use strict';
// Pure boundary for an already selected role and a previously exported R3.1
// comparison. No role search, current-state read, credentials or action route.
const Policy = require('./organizer-policy-artifact.cjs');
const Register = require('./operator-state-register.cjs');
const {verifyReport} = require('./operator-state-reconciliation.cjs');
const Notice = require('./recipient-award-notice.cjs');
const Change = require('./operator-state-change.cjs');
const J = JSON.stringify;
const LIMIT = 262144;
const pinned = Object.freeze({
  approved: '6adf809c27f7034400bc2f76e4346eaef29edad8ac33b6c5e7da0e2bde4e67ba',
  timeout: 'ae01c5de174ca349da8da22070a109f62a79ca619b0a478b97137679c7341382',
  '3gry': 'dbed9cdbe932a6d68e1dfa18591cbc667f2053e9fb90c61326f26478d6cd8a21',
  o3e3: '5885c9898ef84b99dd0f1489530e43ac63523946b25746fc7c14f78e9c15bd83',
  jdbs: '9ec8be179ae5fa41c545212ff2f5121787e7a6eec6c23b35be6011e68cb8c869',
  sbwd: 'fd0af71981c92f2b6f37de311f7144550ab74f81cf2820c56e6c89a5ad17130d'
});
const limits = Object.freeze({
  ownershipVerified:false, liveStateVerified:false, receiptProvenanceVerified:false,
  ledgerEntryInclusionProven:false, paymentAuthority:false, mayPrepare:false,
  maySign:false, maySend:false, mayAdvance:false
});
function requireTrue(value, code) { if (!value) throw Error(code); }
function objectWith(value, keys, code) {
  requireTrue(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d && d.enumerable && Object.hasOwn(d, 'value');
    }), code);
}
function freezeTree(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freezeTree(item);
    Object.freeze(value);
  }
  return value;
}
function parsePacket(text) {
  requireTrue(typeof text === 'string' && text.length > 0 && text.length <= LIMIT &&
    Buffer.byteLength(text,'utf8') <= LIMIT, 'COMPARISON_SIZE');
  const raw = text.replace(/\r\n?/g,'\n').trim();
  let packet;
  try { packet = JSON.parse(raw); } catch { throw Error('COMPARISON_ENCODING'); }
  requireTrue(packet && packet.schema === 'roundclose/portable-policy-comparison/v1' &&
    (raw === J(packet) || raw === J(packet,null,2)),
    'COMPARISON_ENCODING');
  return packet;
}
// A supplied file is always untrusted, even if its bytes match a retained
// record. Keep its report digest separate from the selected policy digest.
function importedReport(raw) {
  requireTrue(typeof raw === 'string' && raw.length <= Change.LIMIT &&
    Buffer.byteLength(raw,'utf8') <= Change.LIMIT, 'REPORT_SIZE');
  const view = Change.viewFromReport(Change.parseReport(raw));
  return freezeTree({key:'file:'+view.reconciliation.reportSha256,view,
    source:'user-supplied-state-report',recorded:false});
}
// Never let the comparison packet provide its own observation, source or link.
function pick(recorded, storage, key, readReport) {
  requireTrue(typeof key === 'string', 'CHOOSE_OBSERVATION');
  if (key.startsWith('file:')) {
    requireTrue(typeof readReport === 'function', 'CHOOSE_REPORT_FILE');
    const selected = importedReport(readReport());
    requireTrue(selected.key === key, 'REPORT_FILE_CHANGED');
    return selected;
  }
  if (Object.hasOwn(pinned,key)) {
    const v = recorded[key];
    requireTrue(v && v.reconciliation.reportSha256 === pinned[key], 'RECORDED_INPUT_CHANGED');
    // Only SBR7Q and ITOT have individually published /award/<round>/ pages.
    return {view:v,source:'retained-provider-observation',recorded:key==='approved'||key==='timeout'};
  }
  requireTrue(/^saved:C[A-Z2-7]{55}$/.test(key) && storage, 'CHOOSE_OBSERVATION');
  let local;
  try { local = Register.load(storage); }
  catch { throw Error('SAVED_OBSERVATION_INVALID'); }
  const entry = local.find(x => 'saved:'+x.view.round === key);
  requireTrue(entry, 'SAVED_OBSERVATION_MISSING');
  return {view:{...entry.view,reconciliation:entry.report},source:'browser-local-saved-observation',recorded:false};
}
// A cross-check by fixed position. No search, fallback role or address inference.
// These are policy positions. A reviewer index is never an award index.
function bindSelection(artifact, selection) {
  objectWith(selection,['artifactSha256','role','index','address'],'SELECTION_SHAPE');
  const {role,index,address,artifactSha256} = selection;
  requireTrue(artifactSha256 === artifact.artifactSha256, 'SELECTION_CHANGED');
  const p = artifact.policy;
  if (role === 'sponsor') {
    requireTrue(index === null && address === p.sponsor, 'SPONSOR_POSITION');
  } else {
    requireTrue(role === 'reviewer' || role === 'recipient', 'UNSUPPORTED_ROLE');
    const roster = role === 'reviewer' ? p.reviewers : p.recipients;
    requireTrue(Number.isSafeInteger(index) && !Object.is(index,-0) && index >= 0 &&
      index < roster.length && roster[index] === address, 'ROLE_POSITION');
  }
  return {role,index,address,artifactSha256};
}
function projection(q, view, selected, recorded) {
  const {role,index,address} = selected;
  if (role === 'sponsor') {
    const t = q.totals;
    return {type:'sponsor-accounting',sponsor:address,committedStroops:t.committedPoolStroops,
      paidToRecipientsStroops:t.paidStroops,returnedToSponsorStroops:t.sponsorRefundStroops,
      remainingStroops:t.remainingCommittedStroops};
  }
  if (role === 'reviewer') {
    const bit = 1 << index;
    return {type:'reviewer-state',reviewerIndex:index,reviewer:address,
      vote:(q.state.approvals & bit) ? 'approved' : (q.state.rejections & bit) ? 'rejected' : 'none-observed',
      decision:q.state.decision[0],decisionCutoffLedger:q.policy.decision_end};
  }
  const row = q.rows[index];
  requireTrue(row.index === index && row.recipient === address, 'RECIPIENT_POSITION');
  const notice = Notice.buildNotice(view,index);
  Notice.verifyNotice(notice,view);
  requireTrue(notice.provenance.receiptLinks.length === 0 && notice.paymentAuthority === false,
    'STATE_ONLY');
  // Links refer only to the separately built, exact retained notice, never
  // any URL from the incoming packet. Local register entries have no links.
  const link = recorded ? '/award/'+q.round+'/'+q.ledger+'/'+(index+1)+'/' : null;
  return {type:'recipient-state',recipientIndex:index,beneficiary:address,notice,recordedNoticePath:link};
}
function createSettlementHandoff(recorded, storage = null, readReport = null) {
  // The host supplies its build-time records and optional local register.
  // The selected policy, observer and role must all be supplied again per call.
  function review(input) {
    objectWith(input,['artifactRaw','packetRaw','observationKey','selection'],'HANDOFF_SHAPE');
    const a = Policy.parseArtifact(input.artifactRaw);
    const selected = bindSelection(a,input.selection);
    const packet = parsePacket(input.packetRaw);
    requireTrue(J(packet.intent) === J(a),'INTENT_CHANGED');
    const chosen = pick(recorded,storage,input.observationKey,readReport);
    const verified = Policy.verifyComparison(packet,chosen.view,chosen.source);
    // The v1 portable projection omits the v2 reader label. Keep using
    // the independently selected view that verified the entire packet.
    const v = chosen.view;
    const q = verifyReport(v.reconciliation,v);
    const c = verified.comparison;
    const linked = c.status === 'POLICY_MATCH_FUNDED_OBSERVED';
    requireTrue(c.receiptProvenanceVerified === false && c.paymentAuthority === false &&
      c.ledgerEntryInclusionProven === false && c.nativeAssetOnly === true,'EVIDENCE_SCOPE');
    if (linked) requireTrue(c.policyDiffs.length === 0 && q.state.funded, 'OBSERVATION_INCONSISTENT');
    // No packet, roster, other address list, title or private labels are forwarded.
    // A mismatch or an unfunded observation never gets role settlement amounts.
    return freezeTree({
      status:c.status, selection:selected, intentOrigin:a.origin,
      packetSha256:verified.packetSha256, comparisonSha256:c.comparisonSha256,
      observation:{source:chosen.source,network:q.network,asset:q.policy.asset,wasmHash:q.wasmHash,
        round:q.round,ledger:q.ledger,closedAt:q.closedAt,headerHash:q.headerHash,reportSha256:q.reportSha256,
        funded:q.state.funded,closed:q.state.closed,decision:q.state.decision[0]},
      differenceCount:c.policyDiffs.length, settlement:linked ? projection(q,v,selected,chosen.recorded) : null,
      limits
    });
  }
  return Object.freeze({review});
}
module.exports = Object.freeze({createSettlementHandoff,importedReport});
