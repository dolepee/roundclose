'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {start}=require('../app/native-public-release-fixture.cjs');
const {startHeldOfficialDesk}=require('../baseline/app/native-generic-server.cjs');
test('combined native wallet mount is explicit, same-origin-only, not default/public or recorded evidence',async()=>{
 a.throws(()=>startHeldOfficialDesk('/tmp/never-opened'));
 for(const opts of [{},{productFixture:true},{walletFixture:true}]){
  const s=await start(opts);try{a.equal((await fetch(s.origin+'/native-action')).status,404);}finally{await s.close();}
 }
 const s=await start({productFixture:true,walletFixture:true});
 try{
  const home=await(await fetch(s.origin)).text();a.match(home,/Open native wallet QA/);
  const r=await fetch(s.origin+'/native-action'),text=await r.text();a.equal(r.status,200);a.match(text,/Offline fixture only/);
  a.equal((await fetch(s.origin+'/api/send',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403);
  a.equal((await fetch(s.origin+'/api/send',{method:'POST',headers:{origin:s.origin,'content-type':'application/json'},body:'{}'})).status,403);
  a.equal((await fetch(s.origin+'/api/send')).status,404);
  const evidence=await(await fetch(s.origin+'/evidence')).text();
  const endpoints=[...evidence.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([^"]+)"/g)].map(x=>x[1]);
  const {old,recent,sbr7q}=require('../app/product-evidence.cjs').readEvidence();
  const native=[...old.recordedReceipts,recent.deploy,recent.fund,...sbr7q.receipts].map(x=>x.hash);
  a.equal(new Set(native).size,13);
  const effects=['4336d2b04ee54632abf362e23fd0d5189adc016d86e7afdac966fbf3a96d0b22/effects',
   'bee3382c0bc9e3fedf1b53636a78d8f9932e481e01fc65405eddcc8c7e06a8fa/effects'];
  a.deepEqual(endpoints.sort(),[...native,...effects].sort());
  a.doesNotMatch(evidence,/Synthetic QA only/);
 }finally{await s.close();}
});
