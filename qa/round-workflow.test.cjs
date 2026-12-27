'use strict';
// Everything below replays archived observations. No public network or wallet.
const test=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const H=require('../app/inspection-history.cjs');
const evidence=require('../app/product-evidence.cjs').readEvidence();
const [earlier,approved,timeout]=require('../app/recipient-award-build.cjs').records().map(x=>x.view);
const {startFixture}=require('../app/product-readonly-release.cjs');
const records={approved,timeout},other=evidence.recent.round;

test('chronology uses the seven matching raw receipt hashes and actual UTC close times',()=>{
 const t=evidence.timing,r=evidence.sbr7q.receipts;
 a.deepEqual(r.map(x=>x.stage),['deploy','fund','clear','reviewer-a','reviewer-b','held','close']);
 for(const row of r){
  const b=fs.readFileSync(path.join(__dirname,'..','evidence','sbr7q',row.stage+'.json'));
  a.equal(createHash('sha256').update(b).digest('hex'),row.receiptSha256);
  const raw=JSON.parse(b).result;
  a.deepEqual([raw.status,raw.ledger,raw.txHash],['SUCCESS',row.ledger,row.hash]);
  a.equal(Date.parse(t.times[row.stage])/1000,Number(raw.createdAt));
 }
 const [,,c,first,second]=r;
 a.deepEqual([c,first,second].map(x=>[x.ledger,x.amountStroops,t.times[x.stage]]),[
  [6440013,'6000000','2026-12-25T18:35:24.000Z'],
  [6440138,'0','2026-12-25T18:45:49.000Z'],
  [6440744,'0','2026-12-25T19:36:19.000Z']
 ]);
 a.equal(t.ledgerGap,second.ledger-c.ledger);
 a.equal(t.seconds,(Date.parse(t.times[second.stage])-Date.parse(t.times[c.stage]))/1000);
 a.deepEqual([t.ledgerGap,t.seconds,t.elapsed],[731,3655,'1h 00m 55s']);
 a.ok(Object.isFrozen(t)&&Object.isFrozen(t.times));
});

test('default and timeout cards require their exact closed reports and correct sponsor attribution',()=>{
 for(const [v,ledger,decision,paid,returned,refunds]of [
  [approved,6450534,'Approved','8000000','1000000',['0','0','1000000']],
  [timeout,6458528,'Expired','6000000','3000000',['0','2000000','1000000']]
 ]){
  a.equal(H.selectRecording(records,v.round),v);
  a.deepEqual([v.ledger,v.state,v.closed,v.paid,v.refunded,v.remaining],[ledger,decision,true,paid,returned,'0']);
  a.deepEqual(v.reconciliation.rows.map(row=>row.sponsorRefundAttributionStroops),refunds);
  a.equal(v.reconciliation.rows[2].paidStroops,'0');
  const card=H.history(records,v.round,{staticPages:true});
  a.ok(card.includes(v.round)&&card.includes(v.hash)&&card.includes(v.closedAt));
  a.match(card,/Recorded example · Historical state/);
  a.match(card,/Archived Gateway state with a matching Horizon ledger header/);
  a.match(card,/View recipient notices/);
  a.doesNotMatch(card,/Reading|Read matched|current balance/);
 }
});

test('other contracts, prefixes and stale or switched archives never fall back to the default',()=>{
 for(const address of [other,approved.round.slice(0,-1),approved.round+' ',null,undefined,'']){
  a.equal(H.selectRecording(records,address),null);
  a.equal(H.history(records,address),'');
 }
 for(const substitute of [earlier,timeout,undefined,{...approved,paid:'1'}, {...approved,reconciliation:null}]){
  a.throws(()=>H.history({approved:substitute},approved.round));
 }
 const wrong=structuredClone(approved);
 wrong.reconciliation.rows[2].paidStroops='1000000';
 a.throws(()=>H.selectRecording({approved:wrong},approved.round));
});

test('manual observations are address-bound and must be reconciled within the reader clock bounds',()=>{
 for(const view of [earlier,approved,timeout]){
  const stamp=Date.parse(view.closedAt);
  for(const delta of [-2000,0,35000])a.equal(H.currentObservation(view,view.round,stamp+delta),view.reconciliation);
  for(const delta of [-2001,35001,NaN,Infinity])a.throws(()=>H.currentObservation(view,view.round,stamp+delta),/STALE/);
  a.throws(()=>H.currentObservation(view,other,stamp));
  for(const [key,value]of Object.entries({network:'Mainnet',maySign:true,maySend:true,mayAdvance:true,
    receiptProvenanceVerified:true,reconciliation:null,closedAt:'2026-12-25',hash:'f'.repeat(64),refunded:'17'})){
   a.throws(()=>H.currentObservation({...view,[key]:value},view.round,stamp));
  }
 }
});

test('provider errors distinguish time, access, and accounting without echoing untrusted messages',()=>{
 for(const [err,expected]of [[new TypeError('blocked'),/could not be reached/],
   [Error('HTTP'),/could not be reached/],[Error('STALE'),/too old/],
   [Object.assign(Error('internal'),{name:'TimeoutError'}),/could not be reached/],
   [Error('untrusted provider text'),/could not be verified/]]){
  for(const hasArchive of [true,false]){
   const msg=H.messageFor(err,hasArchive);
   a.match(msg,/No current result/);a.match(msg,expected);
   a.match(msg,hasArchive?/dated example is still available/:/No recorded result is substituted/);
   a.doesNotMatch(msg,/untrusted provider text/);
  }
 }
});

test('local inspector presents archived evidence on GET and guards all three address outcomes on failure',async()=>{
 const calls=[];let time=100000;
 const desk=await startFixture({clock:()=>time,read:async address=>{calls.push(address);throw Error('provider unavailable');}});
 try{
  const url=desk.origin+'/inspect',get=await fetch(url);
  let page=await get.text();
  const cookie=get.headers.get('set-cookie').split(';')[0];
  a.deepEqual(calls,[]);a.match(page,/6,450,534/);a.match(page,/09:12:10 UTC/);
  a.doesNotMatch(page,/id="read-result"/);
  for(const address of [approved.round,other,timeout.round]){
   time+=30001;
   const csrf=page.match(/name="csrf" value="([a-f0-9]{48})"/)[1];
   const response=await fetch(url,{method:'POST',headers:{cookie,origin:desk.origin,
     'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf,round:address}).toString()});
   page=await response.text();a.equal(response.status,503);a.match(page,/No current result/);
   a.doesNotMatch(page,/id="read-result"|provider unavailable/);
   a.ok(page.includes('value="'+address+'"'));
   if(address===other)a.doesNotMatch(page,/SBR7Q|6450534|data-archived-round|dated example remains/);
   else{
    a.ok(page.includes('data-archived-round="'+address+'"'));
    a.match(page,/dated example remains/);
    if(address===timeout.round)a.doesNotMatch(page,/SBR7Q|6,450,534/);
   }
  }
  a.deepEqual(calls,[approved.round,other,timeout.round]);
 }finally{await desk.close();}
});
