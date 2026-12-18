'use strict';

const {once}=require('node:events');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createApp}=require('./server.cjs');
const {practice}=require('./reviewer-practice.cjs');
const {sample}=require('./operator-model.cjs');

test('one normal local entry links board, organizer worksheet and reviewer practice without any RPC, wallet or writes', async t=>{
 let reads=0,prepares=0,receipts=0;
 const app=createApp({localOnly:true,readModel:async()=>{reads++;throw Error('not allowed');},
   prepare:async()=>{prepares++;throw Error('not allowed');},
   receipt:async()=>{receipts++;throw Error('not allowed');}});
 app.listen(0,'127.0.0.1');
 await once(app,'listening');t.after(()=>new Promise(done=>app.close(done)));
 const base='http://127.0.0.1:'+app.address().port;
 const view=path=>fetch(base+path);
 const send=(path,data)=>fetch(base+path,{method:'POST',body:new URLSearchParams(data)});
 const landing=await view('/');
 assert.equal(landing.status,200);
 const b=await landing.text();
 assert.match(b,/Fictional practice board/); assert.match(b,/href="\/organizer">Organizer worksheet/);
 assert.match(b,/href="\/review">Reviewer desk/);
 assert.doesNotMatch(b,/https:\/\/stellar\.expert|horizon-testnet/);
 const draft=await view('/organizer');
 assert.equal(draft.status,200);assert.match(await draft.text(),/aria-current="page">Organizer worksheet/);
 assert.equal((await view('/operator.css')).status,200);
 const preview=await send('/organizer/preview',sample);
 assert.equal(preview.status,200);
 assert.match(await preview.text(),/Paid<\/dt><dd>0<small>No payment evidence in a draft/);
 assert.equal(preview.headers.get('referrer-policy'),'same-origin');
 for(const headers of [{Origin:'https://external.invalid'},{Origin:'null'},{'Sec-Fetch-Site':'cross-site'}]) {
  assert.equal((await fetch(base+'/organizer/preview',{method:'POST',headers,body:new URLSearchParams(sample)})).status,403);
 }
 const blocked=await send('/organizer/preview',{...sample,csv:sample.csv.replace(',hold',',paid')});
 assert.equal(blocked.status,422);
 const reviewer=await view('/review');
 assert.equal(reviewer.url,base+'/review/practice');
 const practiceHtml=await reviewer.text();assert.match(practiceHtml,/aria-current="page">Reviewer desk/);
 assert.match(practiceHtml,/Open the sample dispute/);assert.doesNotMatch(practiceHtml,/Albedo|unsigned transaction/);
 const f=practice('start',true);
 const vote=await send('/review/practice/prepare',{reviewer:f.address,round:f.model.id,vote:'reject'});
 assert.equal(vote.status,200); assert.match(await vote.text(),/This creates no wallet request/);
 for(const route of ['/review/assignment','/review/prepare','/review/receipt']) {
  assert.equal((await send(route,{reviewer:f.address,round:f.model.id,vote:'reject'})).status,403);
 }
 assert.deepEqual([reads,prepares,receipts],[0,0,0]);
});
