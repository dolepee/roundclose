'use strict';
const {Buffer}=require('buffer');
const model=require('./product-model.cjs');
const {fromManifest,checkRole}=require('./organizer-policy-artifact.cjs');
const {reviewPlan}=require('./organizer-round-intake.cjs');
const {isIndependent,isCommittee,reviewIndependent}=require('./round-independent.cjs');
const {currentStep}=require('./round-deadline.cjs');
const {scope}=require('./role-address-proof.cjs');
const {randomBytes}=require('node:crypto');
const F=Object.freeze;
const requireThat=(ok,code)=>{if(!ok)throw Error(code)};
const pretty=v=>JSON.stringify(v,null,2)+'\n';
function review(manifestRaw,claimModes,path){
 requireThat(typeof manifestRaw==='string'&&Buffer.byteLength(manifestRaw,'utf8')<=32768&&
  Array.isArray(claimModes)&&claimModes.length===2,'PLAN_FILE');
 const inputs=F({manifestRaw,artifactRaw:pretty(fromManifest(manifestRaw)),claimModes:F([...claimModes]),
  ...(path===undefined?{}:{path})});
 return F({inputs,plan:path==='independent'?reviewIndependent(inputs):reviewPlan(inputs)});
}
// Offer a new pair of files. A date change is a different policy, even when
// the roster, order and payments are identical. A saved round is never rebased.
function proposeDates(draft,anchor){
 const base=review(draft.inputs.manifestRaw,draft.inputs.claimModes,draft.inputs.path);
 requireThat(base.plan.reviewSha256===draft.plan.reviewSha256&&base.plan.policyDigest===draft.plan.policyDigest,'PLAN_CHANGED');
 const l=anchor.ledger;
 requireThat(Number.isSafeInteger(l)&&l>0&&l<=0xffffffff-3600-120960&&
  /^[a-f0-9]{64}$/.test(anchor.hash)&&Number.isSafeInteger(anchor.closedAtMs)&&anchor.closedAtMs>0,'CLOCK');
 const old=model.importPracticeManifest(base.inputs.manifestRaw);
 const entered=model.buildCustomDraft({...old.fields,now:String(l),decision:String(l+2400),claim:String(l+3600)});
 const updated=review(pretty(model.exportPracticeManifest(entered)),base.inputs.claimModes,base.inputs.path);
 const p=updated.plan.policy,was=base.plan.policy;
 requireThat(updated.plan.planningLedger===l&&p.decision_end===l+2400&&p.claim_end===l+3600&&
  JSON.stringify({...p,decision_end:was.decision_end,claim_end:was.claim_end})===JSON.stringify(was),'PLAN_CHANGED');
 return F({previous:base,next:updated,ledger:l,hash:anchor.hash,closedAtMs:anchor.closedAtMs});
}
function salt(){return randomBytes(32).toString('hex')}
function expectedRole(session){
 const s=isIndependent(session.plan)?session.selection:currentStep(session);
 requireThat(s&&s.feePayer===s.actor,'STEP');
 const raw=session.inputs.artifactRaw;
 const r=checkRole(raw,s.actor);
 const actor=scope(raw,{address:s.actor,role:r.role,index:r.index,artifactSha256:r.artifactSha256});
 const expected=s.ordinal<=1?['sponsor',null]:s.role==='recipient'?['recipient',s.index]:
  ['reviewer',s.role==='reviewer'?s.index:isCommittee(session.plan)?s.relayIndex:0];
 requireThat(actor.policy===session.plan.artifactBodySha256&&actor.account===s.actor&&
  actor.role===expected[0]&&Object.is(actor.index,expected[1]),'ACTOR_ROLE');
 return actor;
}
function ceiling(session,text){
 requireThat(typeof text==='string'&&/^(?:0|1)(?:\.[0-9]{1,7})?$/.test(text),'FEE_LIMIT');
 const [whole,part='']=text.split('.');
 const n=BigInt(whole)*10000000n+BigInt(part.padEnd(7,'0'));
 requireThat(n>0n&&n<=(session.completed===0?15000000n:1000000n),'FEE_LIMIT');
 const feeCapStroops=String(n);
 return F({feeCapStroops,creationReview:n>1000000n?
  F({round:session.round,policyDigest:session.plan.policyDigest,feeCapStroops}):null});
}
module.exports=F({review,proposeDates,salt,expectedRole,ceiling});
