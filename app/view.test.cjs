'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render}=require('./view.cjs');
const base=[500000,500000,500000,498793,454800,449183,428566,406386,246461,185016,164525,149264,141469,131288,128684,115565].map(x=>BigInt(x)*100n);
function fixture(){
 return {id:'TEST-ONLY',ledger:72,pool:500000000n,bonuses:base.map(()=>0n),asset:{issuer:'TEST-ISSUER'},
  receipts:[],policy:{decision_end:80,claim_end:100,dispute:12,baseline:base,recipients:base.map((_,i)=>'TEST-RECIPIENT-'+i)},
  state:{funded:true,decision:['Pending'],approvals:0,rejections:0,total_refunded:0n,total_paid:485853100n,
   base_paid:61439,tranche_paid:0,closed:false}};
}
test('read-only dashboard renders all 15 fixed rows, facing one disputed grant',()=>{
 const x=render(fixture());
 assert.match(x, /15 cleared teams paid\./);
 assert.match(x, /48\.58531 <small>RCUSD/);
 assert.match(x, /1\.41469 <small>RCUSD/);
 assert.equal((x.match(/scope="row"/g)||[]).length,15);
 assert.match(x, /test-only RCUSD|Test-only RCUSD/);
 assert.match(x, /not USDC/);
 assert.doesNotMatch(x, /<script|<form/);
});
test('rejected tranche does not report completed payment while funds remain',()=>{
 const v=fixture();v.state.decision=['Rejected'];v.state.rejections=3;
 assert.match(render(v),/Only this amount can be redistributed/);
 v.state.total_paid=500000000n;
 assert.match(render(v),/Only this amount was redistributed/);
});
test('future addresses are display text not markup',()=>{
 const v=fixture();v.policy.recipients[0]='ABCD" onmouseover="<HIDDEN>';
 const x=render(v);
 assert.match(x,/ABCD&quot; onmouseover=&quot;&lt;HIDDEN&gt;/);
 assert.doesNotMatch(x,/onmouseover="/);
});
