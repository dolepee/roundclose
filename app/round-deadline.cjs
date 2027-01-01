'use strict';
// A fixed guide can end with the contract's existing close call in place
// of a missed vote or claim. The approved plan and its original order never
// change. Only the successful prefix counts towards the amount already paid.
const {isReviewedPlan}=require('./organizer-round-intake.cjs');
function canEnd(plan,n){
 return isReviewedPlan(plan)&&Number.isSafeInteger(n)&&n>=2&&n<plan.stages.length-1;
}
function closeAt(plan,n){
 if(!canEnd(plan,n))throw Error('INELIGIBLE_ACTION');
 const paid=plan.stages.slice(2,n).reduce((sum,step)=>sum+BigInt(step.amountStroops),0n);
 const remaining=BigInt(plan.poolStroops)-paid;
 if(remaining<0n)throw Error('REFUND_CHANGED');
 return Object.freeze({...plan.stages.at(-1),ordinal:n,amountStroops:String(remaining),
  destination:remaining?plan.policy.sponsor:null,destinationKind:remaining?'sponsor':'none',
  condition:remaining?'Close after the claim cutoff and return the remaining pool to the fixed sponsor.':
    'Close after the claim cutoff. No funds move.'});
}
function shortened(plan,receipts){
 return receipts?.at(-1)?.method==='close'&&receipts.length<plan.stages.length;
}
function recordedSteps(plan,receipts){
 if(!shortened(plan,receipts))return plan.stages;
 const n=receipts.length-1;
 return [...plan.stages.slice(0,n),closeAt(plan,n)];
}
function currentStep(s){
 if(s.proof?.stages.at(-1)?.method==='close')return null;
 return s.deadlineClose||s.pending?.deadlineClose?closeAt(s.plan,s.completed):s.plan.stages[s.completed];
}
module.exports=Object.freeze({canEnd,closeAt,shortened,recordedSteps,currentStep});
