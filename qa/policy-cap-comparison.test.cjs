'use strict';
// Independent acceptance using native-allocator expected outputs, not recomputed
// through the browser model. All data are fictional practice rows or public award
// amounts scaled for practice. No wallet, network or ledger requests.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {StrKey}=require('@stellar/stellar-sdk');
const {sample}=require('../app/operator-model.cjs');
const M=require('../app/product-model.cjs');
const C=require('../app/policy-comparison.cjs');
const {NATIVE_TESTNET_SAC}=require('../app/organizer-asset.cjs');
const asBig=values=>values.map(BigInt), sum=values=>values.reduce((a,b)=>a+b,0n);
const scale=10_000_000n;
const amount=x=>{const n=BigInt(x), f=String(n%scale).padStart(7,'0').replace(/0+$/,'');return String(n/scale)+(f?'.'+f:'');};
const addr=i=>StrKey.encodeEd25519PublicKey(createHash('sha256').update('practice comparison row '+i).digest());
function fields(v,asset=sample.asset){return {...sample, title:'Practice comparison', asset, cap:amount(v.capA), csv:['name,address,amount,lane',...v.baseline.map((n,i)=>`Award ${i+1},${addr(i)},${amount(n)},${i===v.dispute?'hold':'clear'}`)].join('\n')};}
function compare(v,asset=sample.asset){const m=M.buildCustomDraft(fields(v,asset));const snapshot=structuredClone(m), manifest=M.exportPracticeManifest(m);const c=C.comparePolicyCaps(m,amount(v.capB));assert.deepEqual(m,snapshot,'comparison must not modify source');assert.deepEqual(M.exportPracticeManifest(m),manifest,'comparison must not modify saved draft');return {m,c};}
const giveth={id:'16 roster',baseline:['50000000','50000000','50000000','49879300','45480000','44918300','42856600','40638600','24646100','18501600','16452500','14926400','14146900','13128800','12868400','11556500'],dispute:12,capA:'50000000',capB:'55000000'};
const original=['50000000','50000000','50000000','50000000','47710665','47121415','44958594','42631808','25854921','19409051','17259448','15658497','0','13772730','13499558','12123313'];
const alternative=['51455882','51455882','51455882','51331668','46804271','46226215','44104483','41821901','25363737','19040323','16931558','15361022','0','13511080','13243098','11892998'];
const small={id:'three row',baseline:['4000000','3000000','2000000'],dispute:1,capA:'6000000',capB:'5000000'};
const expectedRows=(c,a,b)=>{assert.deepEqual(c.rows.map(r=>r.originalEligible),asBig(a));assert.deepEqual(c.rows.map(r=>r.alternativeEligible),asBig(b));};
function branchChecks(v,c){const base=asBig(v.baseline), total=sum(base), held=base[v.dispute], clear=total-held;
 assert.deepEqual([c.originalCap,c.alternativeCap,c.pool,c.held,c.clearAvailable,c.voteTransfer],[BigInt(v.capA),BigInt(v.capB),total,held,clear,0n]);
 assert.equal(c.rows.length,base.length);
 assert.equal(c.rows.filter(r=>r.held).length,1);
 for(const [i,r] of c.rows.entries()){
  assert.equal(r.index,i); assert.equal(r.name,'Award '+(i+1)); assert.equal(r.principal,base[i]);assert.equal(r.held,i===v.dispute);
  assert.equal(r.approvalEligible,base[i]);assert.equal(r.timeoutEligible,i===v.dispute?0n:base[i]);
  const principal=i===v.dispute?0n:base[i];
  assert.equal(r.originalEligible,principal+r.originalBonus);assert.equal(r.alternativeEligible,principal+r.alternativeBonus);
  assert.equal(r.delta,r.alternativeEligible-r.originalEligible);
  if(i===v.dispute)assert.deepEqual([r.originalEligible,r.alternativeEligible,r.originalBonus,r.alternativeBonus],[0n,0n,0n,0n]);
  else {assert.equal(r.originalHeadroom,c.originalCap-r.originalEligible);assert.equal(r.alternativeHeadroom,c.alternativeCap-r.alternativeEligible);assert.ok(r.originalHeadroom>=0n&&r.alternativeHeadroom>=0n);}
 }
 for(const k of ['originalEligible','alternativeEligible','approvalEligible'])assert.equal(sum(c.rows.map(r=>r[k])),total);
 for(const k of ['originalBonus','alternativeBonus'])assert.equal(sum(c.rows.map(r=>r[k])),held);
 assert.equal(sum(c.rows.map(r=>r.timeoutEligible)),clear);assert.equal(sum(c.rows.map(r=>r.delta)),0n);
 assert.equal(c.moved,sum(c.rows.map(r=>r.delta>0n?r.delta:0n)));
 assert.deepEqual([c.approval.totalEligible,c.approval.heldEligible,c.approval.sponsorHeldRefund],[total,held,0n]);
 assert.deepEqual([c.rejection.totalEligible,c.rejection.heldEligible,c.rejection.sponsorHeldRefund],[total,0n,0n]);
 assert.deepEqual([c.timeout.totalEligible,c.timeout.heldEligible,c.timeout.sponsorHeldRefund],[clear,0n,held]);
}
test('16-row fixed roster agrees with independent Rust results, including direction and exact redistribution',()=>{
 const {c}=compare(giveth);branchChecks(giveth,c);expectedRows(c,original,alternative);
 assert.equal(c.minimumCap,50000000n);assert.equal(c.moved,5699314n);assert.equal(c.movedHeldPercent,'40.29');assert.equal(c.clearAvailable,485853100n);assert.equal(c.gainers,4);assert.equal(c.losers,11);
 assert.equal(c.rows.filter(r=>r.delta>0n).length,4);assert.equal(c.rows.filter(r=>r.delta<0n).length,11);
 assert.equal(c.rows[3].originalEligible,50000000n);assert.equal(c.rows[3].alternativeEligible,51331668n);
 const rev={...giveth,capA:giveth.capB,capB:giveth.capA};const {c:back}=compare(rev);branchChecks(rev,back);expectedRows(back,alternative,original);
 assert.equal(back.moved,c.moved);assert.deepEqual(back.rows.map(r=>r.delta),c.rows.map(r=>-r.delta));
});
test('approval, rejection, timeout and minimum cap distinguish eligibility from actual payment',()=>{
 const {m,c}=compare(small,NATIVE_TESTNET_SAC);branchChecks(small,c);expectedRows(c,['6000000','0','3000000'],['5000000','0','4000000']);assert.equal(c.minimumCap,4500000n);
 for(const [branch,steps,expect] of [['approve',[['approve',0],['approve',1]],'Approved'],['reject',[['reject',0],['reject',1]],'Rejected'],['timeout',[['approve',0],['reject',1],['decision-passed'],['expire']],'Expired']]){
  let r=M.reduce(m,'fund');for(const [op,i] of steps)r=M.reduce(r,op,i);
  assert.equal(r.state.decision,expect);assert.equal(r.state.total_paid,0n);assert.equal(r.state.total_refunded,branch==='timeout'?3000000n:0n);
  if(branch==='reject'){r=M.reduce(r,'claim-base',0);r=M.reduce(r,'claim-tranche',0);assert.equal(r.state.total_paid,c.rows[0].originalEligible);}
 }
 assert.throws(()=>C.comparePolicyCaps(m,'0.4'));assert.throws(()=>C.comparePolicyCaps(m,'0.4499999'));
 const {c:minimum}=compare({...small,capB:'4500000'});expectedRows(minimum,['6000000','0','3000000'],['4500000','0','4500000']);
});
test('identical and nonbinding alternatives report zero movement, including smallest unit above a cap',()=>{
 for(const capB of ['6000000','9000000']){const v={...small,capB};const {c}=compare(v);branchChecks(v,c);assert.equal(c.moved,0n);assert.ok(c.rows.every(r=>r.delta===0n));}
 const {c}=compare({...giveth,capB:'50000001'});assert.equal(c.moved,4n);assert.equal(c.rows[0].delta,1n);
});
test('lowest-row deterministic integer ties, after cap saturation, and exact uint64 arithmetic',()=>{
 const cases=[
  {baseline:['1','1','1','1'],dispute:2,capA:'2',capB:'3',a:['2','1','0','1'],b:['2','1','0','1'],moved:'0'},
  {baseline:['1','1','1','1','1'],dispute:0,capA:'2',capB:'3',a:['0','2','1','1','1'],b:['0','2','1','1','1'],moved:'0'},
  {baseline:['3','1','1','1','2'],dispute:4,capA:'3',capB:'4',a:['3','2','2','1','0'],b:['4','2','1','1','0'],moved:'1'},
  {baseline:['11','10','9','6','3','2','10'],dispute:6,capA:'11',capB:'19',a:['11','11','11','10','5','3','0'],b:['14','12','11','7','4','3','0'],moved:'4'},
  {baseline:['9223372036854775807','4611686018427387904','4611686018427387904'],dispute:1,capA:'9223372036854775808',capB:'18446744073709551615',a:['9223372036854775808','0','9223372036854775807'],b:['12297829382473034410','0','6148914691236517205'],moved:'3074457345618258602'},
 ];
 for(const v of cases){const {c}=compare(v);branchChecks(v,c);expectedRows(c,v.a,v.b);assert.equal(c.moved,BigInt(v.moved));}
});
test('cap-only comparison rejects invalid decimal inputs and unsupported second policy, without changing current state',()=>{
 const m=M.buildCustomDraft(fields(giveth)), before=structuredClone(m);
 for(const bad of ['',null,undefined,'0','-5','5.00000001','5e0','1,000','1844674407370.9551616','4.9999999',5.5,{cap:'5.5',roster:m.grants.slice(1)}])assert.throws(()=>C.comparePolicyCaps(m,bad));
 assert.deepEqual(m,before);
 for(const edit of [x=>{x.title='Different';},x=>{x.grants[0].name='Different';},x=>{x.fields.cap='5.5';},x=>{x.ledger++;}]){
  const invalid=structuredClone(m);edit(invalid);assert.throws(()=>C.comparePolicyCaps(invalid,'5.5'));
 }
 const funded=M.reduce(m,'fund'), locked=structuredClone(funded);assert.throws(()=>C.comparePolicyCaps(funded,'5.5'));assert.deepEqual(funded,locked);
});
test('same plan and alternative are deterministic; a different validated roster must be a separate original plan',()=>{
 const m=M.buildCustomDraft(fields(giveth)),before=structuredClone(m),first=C.comparePolicyCaps(m,'5.5');
 assert.deepEqual(C.comparePolicyCaps(m,'5.5'),first);assert.deepEqual(C.comparePolicyCaps(M.importPracticeManifest(JSON.stringify(M.exportPracticeManifest(m))),'5.5'),first);
 const f=fields(giveth);f.csv=f.csv.replace('Award 4,','A different name,');const changed=M.buildCustomDraft(f),other=C.comparePolicyCaps(changed,'5.5');assert.equal(other.rows[3].name,'A different name');assert.equal(first.rows[3].name,'Award 4');assert.deepEqual(m,before);
});
test('exact amount formatting distinguishes confirmed native test XLM from unverified asset precision',()=>{
 assert.equal(C.formatComparisonAmount(1n,NATIVE_TESTNET_SAC),'0.0000001 test XLM');
 assert.equal(C.formatComparisonAmount(-1n,NATIVE_TESTNET_SAC),'-0.0000001 test XLM');
 assert.equal(C.formatComparisonAmount(18446744073709551615n,NATIVE_TESTNET_SAC),'1844674407370.9551615 test XLM');
 assert.equal(C.formatComparisonAmount(5699314n,sample.asset),'5699314 base units (precision unverified)');
 assert.equal(C.formatComparisonPracticeUnits(-5699314n),'-0.5699314');
});
// The private native fixture may be supplied explicitly for a broader 41-case
// independent acceptance pass, while the embedded regression above is standalone.
if(process.env.ROUND_POLICY_NATIVE_VECTORS){
 const vectors=fs.readFileSync(process.env.ROUND_POLICY_NATIVE_VECTORS,'utf8').trim().split('\n').map(JSON.parse);
 for(const v of vectors)test('native vector '+v.id,()=>{
  if(!v.a){assert.throws(()=>M.buildCustomDraft(fields(v)));return;}
  const m=M.buildCustomDraft(fields(v)),snapshot=structuredClone(m);
  if(!v.b){assert.throws(()=>C.comparePolicyCaps(m,amount(v.capB)));assert.deepEqual(m,snapshot);return;}
  const c=C.comparePolicyCaps(m,amount(v.capB));branchChecks(v,c);expectedRows(c,v.a.rejection,v.b.rejection);
  assert.deepEqual(c.rows.map(r=>r.approvalEligible),asBig(v.a.approval));assert.deepEqual(c.rows.map(r=>r.timeoutEligible),asBig(v.a.timeout));
  assert.deepEqual(c.rows.map(r=>r.originalBonus),asBig(v.a.rejectionBonus));assert.deepEqual(c.rows.map(r=>r.alternativeBonus),asBig(v.b.rejectionBonus));
  assert.deepEqual(c.rows.map(r=>r.delta),asBig(v.delta));assert.equal(c.moved,BigInt(v.moved));assert.equal(c.minimumCap,BigInt(v.minimumCap));assert.deepEqual(m,snapshot);
 });
}
