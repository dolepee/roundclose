'use strict';

// Counterfactual cap-only planning. No wallet, transaction, stored user data,
// or changes to the original validated practice policy. Both allocations go
// through the existing planner and its deterministic contract-mirroring math.
const {inspectDraft,units}=require('./operator-model.cjs');
const {accounting,exportPracticeManifest}=require('./product-model.cjs');
const {Asset,Networks}=require('@stellar/stellar-sdk');
const nativeAsset=Asset.native().contractId(Networks.TESTNET);
const SCALE=10000000n;
const sum=values=>values.reduce((a,b)=>a+b,0n);

function formatComparisonPracticeUnits(value){
 const n=BigInt(value),abs=n<0n?-n:n;
 const fraction=(abs%SCALE).toString().padStart(7,'0').replace(/0+$/,'');
 return (n<0n?'-':'')+(abs/SCALE).toString()+(fraction?'.'+fraction:'');
}
function formatComparisonAmount(value,asset){
 const n=BigInt(value);
 return asset===nativeAsset
  ? formatComparisonPracticeUnits(n)+' test XLM'
  : n.toString()+' base units (precision unverified)';
}
function comparePolicyCaps(m,alternativeCap){
 const invalidPlan=()=>new Error('Compare only a current, validated, unfunded practice plan.');
 // Revalidate the canonical fields, check the plan commitment and its model
 // accounting. Never compare imported state reports or already funded rounds.
 let first;
 try{
  if(!m||m.state?.funded!==false||m.state.closed||m.events?.length!==0)throw invalidPlan();
  exportPracticeManifest(m);
  first=inspectDraft(m.fields).preview;
  if(!first||m.ledger!==Number(m.fields.now)||m.title!==first.title||
     m.grants.length!==first.grants.length||!m.grants.every((g,i)=>g.name===first.grants[i].name&&g.address===first.grants[i].address)||
     !m.bonuses.every((v,i)=>v===first.grants[i].bonus))throw invalidPlan();
  accounting(m);
 }catch{throw invalidPlan();}
 // Strict decimal grammar, as in the existing planner: no scientific notation,
 // nonfinite number, extra decimal precision or implicit Number conversion.
 if(typeof alternativeCap!=='string'||alternativeCap.length>21||units(alternativeCap)===null)
  throw Error('Enter a positive alternative cap with at most seven decimal places.');
 const originalCap=BigInt(first.policy.recipient_cap),cap=units(alternativeCap);
 const pool=first.total,held=first.held,clearAvailable=first.queued;
 const recipients=BigInt(first.grants.length-1);
 const largest=first.grants.reduce((a,g)=>a>g.amount?a:g.amount,0n);
 const poolMinimum=(pool+recipients-1n)/recipients;
 const minimumCap=largest>poolMinimum?largest:poolMinimum;
 // All terms, including held row/order, roles, asset and ledger cutoffs, are
 // identical. Only the comparison cap is substituted into the validated inputs.
 const checked=inspectDraft({...m.fields,cap:alternativeCap});
 if(!checked.preview)throw Error('Alternative cap cannot support this original roster and complete rejection allocation. Minimum cap: '+formatComparisonPracticeUnits(minimumCap)+' entered planning units.');
 const next=checked.preview;
 const {recipient_cap:_first,...firstTerms}=first.policy;
 const {recipient_cap:_next,...nextTerms}=next.policy;
 if(JSON.stringify(firstTerms)!==JSON.stringify(nextTerms))throw Error('Comparison terms could not be verified.');
 const rows=first.grants.map((g,index)=>{
  const isHeld=index===first.policy.dispute;
  const principal=g.amount;
  const originalBonus=g.bonus,alternativeBonus=next.grants[index].bonus;
  const originalEligible=isHeld?0n:principal+originalBonus;
  const alternativeEligible=isHeld?0n:principal+alternativeBonus;
  return {
   index,name:g.name,held:isHeld,principal,
   approvalEligible:principal,timeoutEligible:isHeld?0n:principal,
   originalBonus,alternativeBonus,originalEligible,alternativeEligible,
   delta:alternativeEligible-originalEligible,
   // Headroom after full rejection entitlement; the excluded held row has
   // no rejection eligibility or headroom. Pre-bonus room is separate.
   originalHeadroom:isHeld?0n:originalCap-originalEligible,
   alternativeHeadroom:isHeld?0n:cap-alternativeEligible,
   originalPreBonusHeadroom:isHeld?0n:originalCap-principal,
   alternativePreBonusHeadroom:isHeld?0n:cap-principal,
  };
 });
 const moved=sum(rows.filter(r=>r.delta>0n).map(r=>r.delta));
 if(sum(rows.map(r=>r.originalEligible))!==pool||sum(rows.map(r=>r.alternativeEligible))!==pool||
    sum(rows.map(r=>r.originalBonus))!==held||sum(rows.map(r=>r.alternativeBonus))!==held||
    sum(rows.map(r=>r.delta))!==0n||rows.some(r=>r.originalHeadroom<0n||r.alternativeHeadroom<0n))
  throw Error('Comparison accounting could not be verified.');
 // Exact integer rounding to hundredths of a percentage point; no Number
 // conversion of monetary amounts, and sum only gains to avoid double counting.
 const bp=(moved*10000n+held/2n)/held;
 const movedHeldPercent=(bp/100n).toString()+'.'+(bp%100n).toString().padStart(2,'0');
 return {
  originalCap,alternativeCap:cap,minimumCap,pool,held,clearAvailable,moved,movedHeldPercent,rows,
  gainers:rows.filter(r=>r.delta>0n).length,losers:rows.filter(r=>r.delta<0n).length,
  // Potential eligibility if all valid claims are made, never observed payments.
  // Rejection allocates the entire pool and neither vote transfers funds.
  // Timeout returns the held amount ONLY on a later expire/close call. Other
  // unclaimed eligible amounts return separately at a later close.
  voteTransfer:0n,
  approval:{totalEligible:pool,heldEligible:held,sponsorHeldRefund:0n},
  rejection:{totalEligible:pool,heldEligible:0n,sponsorHeldRefund:0n},
  timeout:{totalEligible:clearAvailable,heldEligible:0n,sponsorHeldRefund:held},
 };
}
module.exports={comparePolicyCaps,formatComparisonAmount,formatComparisonPracticeUnits};
