'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {Asset,Networks,StrKey}=require('@stellar/stellar-sdk');
const {sample}=require('../app/operator-model.cjs');
const {buildCustomDraft,exportPracticeManifest,importPracticeManifest,reduce,accounting}=require('../app/product-model.cjs');
const {comparePolicyCaps,formatComparisonAmount,formatComparisonPracticeUnits}=require('../app/policy-comparison.cjs');

const native=Asset.native().contractId(Networks.TESTNET);
const addr=n=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,n));
const plan=(amounts,held,cap,asset=native)=>buildCustomDraft({
 ...sample,title:'Independent practice plan',asset,cap,
 sponsor:addr(151),reviewer1:addr(152),reviewer2:addr(153),reviewer3:addr(154),
 csv:['name,address,amount,lane',...amounts.map((amount,i)=>['Award '+(i+1),addr(i+1),amount,i===held?'hold':'clear'].join(','))].join('\n'),
});
const sum=x=>x.reduce((i,j)=>i+j,0n);
const exact=(c,cap,payouts)=>{
 a.equal(c.alternativeCap,cap);
 a.deepEqual(c.rows.map(r=>r.alternativeEligible),payouts);
 a.equal(sum(c.rows.map(r=>r.originalEligible)),c.pool);
 a.equal(sum(c.rows.map(r=>r.alternativeEligible)),c.pool);
 a.equal(sum(c.rows.map(r=>r.delta)),0n);
 a.equal(sum(c.rows.filter(r=>r.delta>0n).map(r=>r.delta)),c.moved);
 a.equal(sum(c.rows.map(r=>r.alternativeBonus)),c.held);
};
test('Exact three-person cap boundary, same-cap and reversible counterfactual',()=>{
 const m=plan(['0.4','0.3','0.2'],1,'0.5'),before=structuredClone(m),manifest=exportPracticeManifest(m);
 for(const bad of ['0.4','0.4499999','0','-1','1e1','NaN','0.45000001','1844674407370.9551616','', '   ',undefined,0.6])
  a.throws(()=>comparePolicyCaps(m,bad),/cap/i);
 const min=comparePolicyCaps(m,'0.45');
 a.equal(min.minimumCap,4500000n);
 exact(min,4500000n,[4500000n,0n,4500000n]);
 a.deepEqual(min.rows.map(r=>r.delta),[-500000n,0n,500000n]);
 const higher=comparePolicyCaps(m,'0.6');
 exact(higher,6000000n,[6000000n,0n,3000000n]);
 a.deepEqual(higher.rows.map(r=>r.delta),[1000000n,0n,-1000000n]);
 a.equal(higher.moved,1000000n);
 a.equal(higher.rows[0].originalHeadroom,0n);
 a.equal(higher.rows[0].alternativeHeadroom,0n);
 a.equal(higher.rows[2].originalHeadroom,1000000n);
 a.equal(higher.rows[2].alternativeHeadroom,3000000n);
 a.equal(higher.rows[1].principal,3000000n);
 a.equal(higher.rows[1].alternativeEligible,0n);
 const same=comparePolicyCaps(m,'0.5000000');
 a.equal(same.moved,0n);
 a.equal(same.movedHeldPercent,'0.00');
 a.deepEqual(m,before);
 a.deepEqual(exportPracticeManifest(m),manifest);
});
test('16 fictional labels over publication-derived award amounts, 10% and 11% caps',()=>{
 // Derive amount-only fixture from the existing public evidence, never copy
 // participant identities. The 11% policy is purely counterfactual.
 const proof=require('../evidence/rcusd-dec18/proof.json');
 let m=plan(proof.baseUnits.map(formatComparisonPracticeUnits),proof.disputedSlot-1,'5',sample.asset);
 const saved=JSON.stringify(exportPracticeManifest(m));
 m=importPracticeManifest(saved);
 const c=comparePolicyCaps(m,'5.5');
 a.equal(c.pool,500000000n);
 a.equal(c.clearAvailable,485853100n);
 a.equal(c.held,14146900n);
 a.equal(c.moved,5699314n);
 a.equal(c.movedHeldPercent,'40.29');
 a.equal(c.gainers,4);a.equal(c.losers,11);
 a.equal(sum(c.rows.slice(0,4).map(r=>r.originalBonus)),120700n);
 a.equal(sum(c.rows.slice(0,4).map(r=>r.alternativeBonus)),5820014n);
 a.equal(c.rows[3].originalEligible,50000000n);
 a.equal(c.rows[3].alternativeEligible,51331668n);
 a.equal(c.rows[12].held,true);
 a.equal(c.rows[12].alternativeEligible,0n);
 a.equal(sum(c.rows.map(r=>r.originalEligible)),500000000n);
 a.equal(sum(c.rows.map(r=>r.alternativeEligible)),500000000n);
 a.equal(c.rows.some(r=>Object.hasOwn(r,'address')),false);
 a.equal(JSON.stringify(exportPracticeManifest(m)),saved);
});
test('Compare scenarios are potential eligibility only, not actual payment/refund',()=>{
 const m=plan(['0.4','0.3','0.2'],1,'0.5');
 const c=comparePolicyCaps(m,'0.6');
 a.deepEqual(c.approval,{totalEligible:9000000n,heldEligible:3000000n,sponsorHeldRefund:0n});
 a.deepEqual(c.rejection,{totalEligible:9000000n,heldEligible:0n,sponsorHeldRefund:0n});
 a.deepEqual(c.timeout,{totalEligible:6000000n,heldEligible:0n,sponsorHeldRefund:3000000n});
 a.equal(c.voteTransfer,0n);
 let r=reduce(m,'fund');r=reduce(r,'claim-base',0);r=reduce(r,'claim-base',2);
 r=reduce(r,'reject',0);r=reduce(r,'reject',1);
 a.equal(accounting(r).paid,c.clearAvailable);
 a.equal(accounting(r).refunded,0n);
 r=reduce(r,'claim-tranche',2);r=reduce(r,'claim-passed');r=reduce(r,'close');
 a.equal(accounting(r).refunded,1000000n); // Only unclaimed valid bonus.
 let t=reduce(m,'fund');t=reduce(t,'decision-passed');
 a.equal(accounting(t).refunded,0n);
 t=reduce(t,'expire');a.equal(accounting(t).refunded,c.held);
 for(const i of [0,2])t=reduce(t,'claim-base',i);
 t=reduce(t,'claim-passed');t=reduce(t,'close');
 a.equal(accounting(t).paid,c.clearAvailable);
 a.equal(accounting(t).refunded,c.held);
});
test('Reject funded or stale model and use exact units, including signed single base unit',()=>{
 const m=plan(['1','1'],1,'2');
 a.throws(()=>comparePolicyCaps(reduce(m,'fund'),'3'),/unfunded/);
 const stale=structuredClone(m);stale.fields.csv=stale.fields.csv.replace('Award 1','Changed name');
 a.throws(()=>comparePolicyCaps(stale,'3'),/validated/);
 const changed=structuredClone(m);changed.fields.cap='3';
 a.throws(()=>comparePolicyCaps(changed,'3'),/validated/);
 const c=comparePolicyCaps(m,'3');
 a.equal(c.minimumCap,20000000n);
 exact(c,30000000n,[20000000n,0n]);
 a.equal(formatComparisonAmount(-1n,native),'-0.0000001 test XLM');
 a.equal(formatComparisonAmount(1n,sample.asset),'1 base units (precision unverified)');
 a.equal(formatComparisonPracticeUnits(-1n),'-0.0000001');
 a.equal(formatComparisonPracticeUnits(18446744073709551615n),'1844674407370.9551615');
});
