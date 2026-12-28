'use strict';
// Offline organizer handoff. An artifact describes intended policy; never proves when it was created or who approved it.
const {createHash}=require('node:crypto'),{Asset,Networks,StrKey}=require('@stellar/stellar-sdk');
const {deterministicRejectedBonus}=require('./operator-model.cjs');
const {importPracticeManifest}=require('./product-model.cjs');
const {verifyReport}=require('./operator-state-reconciliation.cjs');
const NATIVE=Asset.native().contractId(Networks.TESTNET),SCHEMA='roundclose/organizer-policy/v1',SCOPE='INTENDED POLICY ONLY - NOT FUNDED, SIGNED OR APPROVED';
const FIELDS=['asset','sponsor','reviewers','recipients','baseline','dispute','recipient_cap','decision_end','claim_end'];
const HEX=/^[a-f0-9]{64}$/, H=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),total=a=>a.reduce((s,v)=>s+BigInt(v),0n);
const U64=(1n<<64n)-1n,amount=v=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v)&&BigInt(v)<=U64,ledger=v=>Number.isInteger(v)&&v>0&&v<=4294967295;
function canonicalPolicy(p){
 check(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===FIELDS.length&&FIELDS.every(k=>Object.hasOwn(p,k)),'Use the exact immutable policy fields.');
 check(StrKey.isValidContract(p.asset)&&Array.isArray(p.reviewers)&&p.reviewers.length===3&&Array.isArray(p.recipients)&&p.recipients.length>=2&&p.recipients.length<=16&&Array.isArray(p.baseline)&&p.baseline.length===p.recipients.length,'Policy roster is invalid.');
 const actors=[p.sponsor,...p.reviewers,...p.recipients];
 check(actors.every(a=>typeof a==='string'&&StrKey.isValidEd25519PublicKey(a))&&new Set(actors).size===actors.length,'Policy role addresses must be valid and distinct.');
 check(p.baseline.every(amount)&&amount(p.recipient_cap)&&total(p.baseline)<=U64&&p.baseline.every(v=>BigInt(v)<=BigInt(p.recipient_cap))&&Number.isInteger(p.dispute)&&p.dispute>=0&&p.dispute<p.recipients.length&&ledger(p.decision_end)&&ledger(p.claim_end)&&p.decision_end<p.claim_end,'Policy amounts, hold or cutoffs are invalid.');
 check(deterministicRejectedBonus(p.baseline.map(BigInt),p.dispute,BigInt(p.recipient_cap))!==null,'Rejection cannot fit within cap.');
 return Object.fromEntries(FIELDS.map(k=>[k,Array.isArray(p[k])?[...p[k]]:p[k]]));
}
function branches(policy){
 const p=canonicalPolicy(policy),b=deterministicRejectedBonus(p.baseline.map(BigInt),p.dispute,BigInt(p.recipient_cap));
 const rows=p.recipients.map((address,index)=>{const base=BigInt(p.baseline[index]),held=index===p.dispute,clear=held?0n:base,reject=clear+b[index];return {index,address,lane:held?'held':'clear',base:String(base),beforeDecision:String(clear),approval:String(base),rejection:String(reject),timeout:String(clear),rejectionBonus:String(b[index]),rejectionHeadroom:String(BigInt(p.recipient_cap)-reject)};});
 return {pool:String(total(p.baseline)),clearBeforeDecision:String(total(rows.map(r=>r.beforeDecision))),timeoutSponsorReturn:p.baseline[p.dispute],rows};
}
function createArtifact(policy,origin){
 check(['practice-manifest','fictional-example','retrospective-example'].includes(origin),'Unknown origin.');
 const canonical=canonicalPolicy(policy),body={schema:SCHEMA,scope:SCOPE,origin,network:'Stellar Testnet',policy:canonical,branches:branches(canonical)};
 return {...body,artifactSha256:H(body)};
}
function fromManifest(raw){const m=importPracticeManifest(raw);return createArtifact(m.policy,'practice-manifest');}
function compact(raw){let out='',quoted=false,escape=false;for(const ch of raw){if(quoted){out+=ch;if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')quoted=false;}else if(ch==='"'){quoted=true;out+=ch;}else if(!/[ \t\r\n]/.test(ch))out+=ch;}return out;}
function parseArtifact(raw){
 check(typeof raw==='string'&&Buffer.byteLength(raw,'utf8')<=32768,'Policy file too large or not text.');
 let payload;try{payload=JSON.parse(raw);}catch{throw Error('Invalid policy JSON.');}
 check(payload&&HEX.test(payload.artifactSha256),'Missing policy digest.');
 const expected=createArtifact(payload.policy,payload.origin);
 check(eq(payload,expected)&&compact(raw)===JSON.stringify(expected),'Policy contents or digest do not match the canonical format.');
 // The digest authenticates neither author nor creation time.
 return expected;
}
// A lookup in one validated intended policy only. Nothing from a state
// observation, saved register or prior lookup contributes to this result.
function checkRole(raw,address){
 const a=parseArtifact(raw),p=a.policy;
 check(typeof address==='string'&&address.length===56&&/^G[A-Z2-7]{55}$/.test(address)&&
   StrKey.isValidEd25519PublicKey(address)&&StrKey.encodeEd25519PublicKey(StrKey.decodeEd25519PublicKey(address))===address,
   'Enter one valid 56-character public G address.');
 const reviewer=p.reviewers.indexOf(address),recipient=p.recipients.indexOf(address);
 const role=p.sponsor===address?'sponsor':reviewer>=0?'reviewer':recipient>=0?'recipient':'outsider';
 const index=reviewer>=0?reviewer:recipient>=0?recipient:null;
 const award=recipient>=0?Object.freeze({...a.branches.rows[recipient]}):null;
 return Object.freeze({role,index,award,artifactSha256:a.artifactSha256,
   scope:'address-match-only',ownershipVerified:false,currentEligibilityVerified:false,
   receiptProvenanceVerified:false,paymentAuthority:false,maySign:false,maySend:false,mayAdvance:false});
}
function compareArtifact(artifact,view,observationSource){
 const a=parseArtifact(JSON.stringify(artifact)),p=a.policy;
 check(['retained-provider-observation','browser-local-saved-observation','user-supplied-state-report'].includes(observationSource),'Select an observed round explicitly.');
 const r=verifyReport(view.reconciliation,view),actual=canonicalPolicy(r.policy);
 const diffs=[];function add(field,intended,observed){if(!eq(intended,observed))diffs.push({field,intended,observed});}
 for(const k of ['asset','sponsor','reviewers','recipient_cap','decision_end','claim_end'])add(k,p[k],actual[k]);
 add('recipient order',p.recipients,actual.recipients);
 add('held recipient',p.recipients[p.dispute],actual.recipients[actual.dispute]);
 const actualMap=new Map(actual.recipients.map((address,i)=>[address,i]));
 const rows=[...new Set([...p.recipients,...actual.recipients])].map(address=>{
  const i=p.recipients.indexOf(address),j=actualMap.has(address)?actualMap.get(address):-1;
  const expected=i<0?null:{index:i,lane:i===p.dispute?'held':'clear',base:p.baseline[i]},observed=j<0?null:{index:j,lane:j===actual.dispute?'held':'clear',base:actual.baseline[j]};
  const match=eq(expected,observed);if(!match)diffs.push({field:'Recipient '+address,intended:expected,observed});
  return {address,intended:expected,observed,match};
 });
 const matching=diffs.length===0;
 const status=!matching?'POLICY_MISMATCH':!r.state.funded?'POLICY_MATCH_UNFUNDED':'POLICY_MATCH_FUNDED_OBSERVED';
 const out={schema:'roundclose/policy-comparison/v1',artifactSha256:a.artifactSha256,status,observationSource,round:r.round,ledger:r.ledger,headerHash:r.headerHash,closedAt:r.closedAt,reportSha256:r.reportSha256,asset:r.policy.asset,nativeAssetOnly:r.policy.asset===NATIVE,policyDiffs:diffs,rows,observedState:{funded:r.state.funded,closed:r.state.closed,decision:r.state.decision[0],totals:r.totals},matchedAccounting:matching?r.rows.map(row=>({address:row.recipient,paid:row.paidStroops,sponsorRefundAttribution:row.sponsorRefundAttributionStroops,remaining:row.remainingCommittedStroops,status:row.status})):null,receiptProvenanceVerified:false,ledgerEntryInclusionProven:false,paymentAuthority:false,caveat:'Policy equality is not proof of advance commitment, author approval, current state or unique contract identity. Historical state accounting only; refund attribution is derived, not individual transfers.'};
 if(observationSource==='user-supplied-state-report'){
  out.caveat='This file reports a historical state. A matching policy cannot establish the author, contract identity, funding, payment or current eligibility. Check the contract and receipts separately.';
 }
 return {...out,comparisonSha256:H(out)};
}
function exportComparison(artifact,view,observationSource){
 const intent=parseArtifact(JSON.stringify(artifact)),comparison=compareArtifact(intent,view,observationSource);
 const observed={...require('./operator-state-register.cjs').viewOnly(view),reconciliation:view.reconciliation};
 const body={schema:'roundclose/portable-policy-comparison/v1',intent,observed,comparison};
 return {...body,packetSha256:H(body)};
}
function verifyComparison(packet,independentView,source){
 check(packet?.schema==='roundclose/portable-policy-comparison/v1'&&HEX.test(packet.packetSha256),'Missing comparison packet digest.');
 const expected=exportComparison(packet.intent,independentView,source);
 check(eq(expected,packet),'Comparison does not match this independently selected observation.');
 return expected;
}
module.exports={SCHEMA,SCOPE,NATIVE,canonicalPolicy,branches,createArtifact,fromManifest,parseArtifact,checkRole,compareArtifact,exportComparison,verifyComparison};
