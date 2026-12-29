'use strict';
// Model-only browser boundaries. No actual wallet, RPC, fee or network use.
const test=require('node:test'),a=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {Networks,StrKey,xdr}=require('@stellar/stellar-sdk');
const {NATIVE}=require('../app/organizer-policy-artifact.cjs');
const {buildCustomDraft,exportPracticeManifest}=require('../app/product-model.cjs');
const Start=require('../app/round-start.cjs');
const {createTransport,browserRequest}=require('../app/round-rpc.cjs');
const {createWallet}=require('../app/round-wallet.cjs');
const {createWorkflow}=require('../app/round-workflow.cjs');
const tx=require('../app/round-tx.cjs');
const obs=require('../app/round-observe.cjs');
const {createRecovery}=require('../app/round-recovery.cjs');
const {compare,available,recheck}=require('../app/round-match.cjs');
const {TESTED_WASM}=require('../app/organizer-testnet-identity.cjs');
const header=require('../evidence/sbr7q/final-state-derived.json');
const J=JSON.stringify,network=Networks.TESTNET;
const id=i=>StrKey.encodeEd25519PublicKey(createHash('sha256').update('plan '+i).digest());
const fields={title:'Small garden',asset:NATIVE,sponsor:id(0),cap:'0.65',reviewer1:id(1),reviewer2:id(2),reviewer3:id(3),
 now:'6400000',decision:'6402400',claim:'6403600',csv:'name,address,amount,lane\n'+[0,1,2].map(i=>
  ['Row '+i,id(i+4),['0.4100001','0.2399999','0.35'][i],i===1?'hold':'clear'].join(',')).join('\n')};
const manifest=J(exportPracticeManifest(buildCustomDraft(fields)));
const draft=Start.review(manifest,['reviewer-a-relay','recipient']);
const {plan}=draft;
function example(){
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const records=createRecovery({deriveRound:tx.deriveRound,storage,isQuote:tx.isQuote,isObservation:obs.isObservation});
 const s=records.start(draft.inputs,'1'.repeat(64));
 return {records,s,storage};
}
function provider(payer){
 const calls=[];let account=payer,granted=false,passphrase=network;
 const methods={
  isConnected:async()=>({isConnected:true}),isAllowed:async()=>({isAllowed:granted}),
  getNetwork:async()=>({network:'TESTNET',networkPassphrase:passphrase}),getAddress:async()=>({address:account}),
  requestAccess:async()=>{calls.push('permission');granted=true;return {address:account}},
  signTransaction:async()=>{calls.push('unexpected');throw Error('NO_SIGN')}
 };
 return {wallet:createWallet({provider:()=>methods}),calls,methods,choose:v=>{account=v},change:v=>{passphrase=v}};
}
const control=({records,wallet,enabled=()=>true,transport={},clock=()=>5000,elapsed=clock,lock=async(_id,go)=>go()})=>
 createWorkflow({tx,observation:obs,records,transport,wallet,enabled,lock,now:clock,monotonic:elapsed});
test('entered plan keeps integer amounts, typed role and destination separate when re-anchoring dates',()=>{
 const proposed=Start.proposeDates(draft,{ledger:7200000,closedAtMs:10000,hash:'1'.repeat(64)});
 const m=proposed.next.plan;
 a.equal(m.decisionThrough,7202400);a.equal(m.claimThrough,7203600);a.equal(m.requiredLiveUntil,7324560);
 a.deepEqual(m.policy.baseline,['4100001','2399999','3500000']);
 a.equal(m.poolStroops,'10000000');a.notEqual(m.policyDigest,plan.policyDigest);
 a.equal(plan.claimThrough,6403600);a.equal(m.currentAuthority,false);
 a.deepEqual(m.stages.map(t=>t.actor),[0,0,1,1,2,5,1].map(id));
 a.deepEqual(m.stages.map(t=>t.destination),[null,null,id(4),null,null,id(5),id(0)]);
 const s=example().s;
 for(const t of m.stages)a.equal(Start.expectedRole({...s,completed:t.ordinal}).account,t.actor);
 a.throws(()=>Start.proposeDates(draft,{ledger:4294967294,closedAtMs:10000,hash:'1'.repeat(64)}));
 a.throws(()=>Start.review(manifest,['reviewer-a-relay','sponsor']));
});
test('every exception is opt-in for one creation and one immutable round only',()=>{
 const {s}=example(),other={...s,completed:1};
 a.equal(Start.ceiling(s,'0.1000000').creationReview,null);
 const q=Start.ceiling(s,'1.5000000');a.ok(Object.isFrozen(q.creationReview));
 a.deepEqual(q.creationReview,{round:s.round,policyDigest:plan.policyDigest,feeCapStroops:'15000000'});
 for(const v of [1,'','0',' 1','1e-1','1.5000001','.01','00.1','-1','0.12345678'])a.throws(()=>Start.ceiling(s,v));
 a.throws(()=>Start.ceiling(other,'0.1000001'));a.equal(Start.ceiling(other,'0.0000001').feeCapStroops,'1');
});
test('address check is passive until explicit permission, requires exact Testnet and fee payer on every recheck',async()=>{
 const {s}=example(),p=provider(s.plan.policy.sponsor),guard=()=>{};
 a.equal(await p.wallet.access(s,guard),'permission');a.deepEqual(p.calls,[]);
 a.equal(await p.wallet.access(s,guard,true),'match');a.deepEqual(p.calls,['permission']);
 await a.rejects(p.wallet.access(s,guard,true),/PERMISSION_CHANGED/);
 p.choose(id(4));await a.rejects(p.wallet.verify(s,guard),/WALLET_ACCOUNT/);
 p.choose(id(0));p.change('other');await a.rejects(p.wallet.verify(s,guard),/WALLET_NETWORK/);
 a.deepEqual(p.calls,['permission']);
});
test('a stale extension or a declined request cannot continue',async()=>{
 const {s}=example(),p=provider(id(0));const guard=()=>{};
 p.methods.requestAccess=async()=>({error:{message:'declined'}});
 await a.rejects(p.wallet.access(s,guard,true),/WALLET_CANCELLED/);
 p.methods.isAllowed=async()=>{p.methods.getAddress=async()=>({address:id(0)});return {isAllowed:true}};
 await a.rejects(p.wallet.access(s,guard),/PROVIDER_CHANGED/);a.deepEqual(p.calls,[]);
});
test('a stale address check cannot hold a Web Lock or restore a cancelled action',async()=>{
 const {s,records}=example(),p=provider(id(0));let locked=false,reply,entered;
 const began=new Promise(ok=>{entered=ok});
 p.methods.isAllowed=()=>new Promise(ok=>{reply=ok;entered()});
 const lock=async(_,go)=>{a.ok(!locked);locked=true;try{return await go()}finally{locked=false}};
 const w=control({records,wallet:p.wallet,lock});
 w.select(s);await w.persist();const pending=w.access();await began;
 a.equal(locked,true);await a.rejects(w.access(),/BUSY/);w.invalidate();
 await a.rejects(pending,/CANCELLED/);a.equal(locked,false);a.equal(w.snapshot().busy,false);
 reply({isAllowed:true});await new Promise(ok=>setImmediate(ok));
 a.equal(w.snapshot().identity,null);a.equal(w.snapshot().signed,false);
});
test('a wallet prompt with no answer releases its lock after the review window',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {s,records}=example(),p=provider(id(0));let begin;
 const started=new Promise(ok=>{begin=ok});
 p.methods.isAllowed=()=>new Promise(()=>begin());
 const w=control({records,wallet:p.wallet});w.select(s);await w.persist();
 const attempt=w.access();await started;t.mock.timers.tick(120000);
 await a.rejects(attempt,/CLOCK/);a.equal(w.snapshot().busy,false);a.equal(w.snapshot().identity,null);
});
test('files remain available offline with no access to a wallet or public reader',async()=>{
 const {s,records}=example(),p=provider(id(0));let count=0;
 const w=control({records,wallet:p.wallet,enabled:()=>false,transport:{read(){count++}}});
 w.select(s);await w.persist();await a.rejects(w.checkState(),/UNAVAILABLE/);
 await a.rejects(w.access(),/UNAVAILABLE/);await a.rejects(w.estimate('0.1'),/UNAVAILABLE/);
 await a.rejects(w.sign({}),/UNAVAILABLE/);await a.rejects(w.send({}),/UNAVAILABLE/);
 a.equal(records.load(s.round).round,s.round);a.deepEqual(p.calls,[]);a.equal(count,0);
});
test('clock checks exact network, sequence, ledger close time and two canonical header encodings',async()=>{
 const calls=[],l=header.batch.result.latestLedger;
 const values=[{jsonrpc:'2.0',id:1,result:{protocolVersion:30,passphrase:network}},
  {jsonrpc:'2.0',id:2,result:{id:header.horizon.hash,sequence:l,protocolVersion:30,closeTime:String(Date.parse(header.horizon.closed_at)/1000),
   headerXdr:header.horizon.header_xdr,metadataXdr:header.checkpoint.result.ledgers[0].metadataXdr}},
  {...header.checkpoint,id:3},header.horizon];
 const clock=()=>createTransport({observation:obs,now:()=>header.clock,monotonic:()=>0,
  request:async r=>{calls.push(r);return J(values[(calls.length-1)%4])}}).clock(()=>{});
 const anchor=await clock();a.equal(anchor.ledger,l);a.equal(anchor.hash,header.horizon.hash);
 a.deepEqual(calls.map(e=>e.body&&JSON.parse(e.body).method),['getNetwork','getLatestLedger','getLedgers',null]);
 a.deepEqual(calls.map(c=>c.cap),[8192,1500000,1500000,100000]);a.ok(calls.every(c=>c.timeout<=5000));
 a.ok(Buffer.byteLength(J(values[1]))>8192&&Buffer.byteLength(J(values[1]))<calls[1].cap);
 const full=values[1].result;
 full.headerXdr=header.checkpoint.result.ledgers[0].headerXdr;
 a.equal((await clock()).hash,anchor.hash);
 for(const key of ['id','closeTime','headerXdr','metadataXdr']){
  const saved=full[key];full[key]=key==='id'?'0'.repeat(64):saved+'A';
  await a.rejects(clock(),/CLOCK_MISMATCH/);full[key]=saved;
 }
 a.equal(calls.length,24);
 values[0].result.passphrase='unknown';await a.rejects(clock());a.equal(calls.length,25);
 values[0].result.passphrase=network;calls.length=0;full.metadataXdr='A'.repeat(1500000);
 await a.rejects(clock(),/JSON_LIMIT/);a.equal(calls.length,2);
});

test('clock accepts reordered unrelated account changes only with the same header, transactions and results',async()=>{
 const point=header.checkpoint.result.ledgers[0],L=point.sequence;
 const latest={id:point.hash,sequence:L,protocolVersion:30,closeTime:point.ledgerCloseTime,
  headerXdr:header.horizon.header_xdr,metadataXdr:point.metadataXdr};
 const sample=()=>xdr.LedgerCloseMeta.fromXDR(point.metadataXdr,'base64');
 const clock=async()=>{
  const items=[{jsonrpc:'2.0',id:1,result:{protocolVersion:30,passphrase:network}},
   {jsonrpc:'2.0',id:2,result:latest},{...header.checkpoint,id:3},header.horizon];
  const result=await createTransport({observation:obs,now:()=>header.clock,monotonic:()=>0,
   request:async()=>J(items.shift())}).clock(()=>{});
  a.equal(items.length,0);return result;
 };
 const baseline=await clock(),m=sample();
 const changes=m.v2.txProcessing.flatMap(t=>t.txApplyProcessing.v4?.operations||[]).map(o=>o.changes)
  .find(rows=>rows.length===4&&rows[0].state?.data.account&&rows[1].updated?.data.account&&
   rows[2].state?.data.account&&rows[3].updated?.data.account);
 const accounts=changes.map(c=>(c.state||c.updated).data.account.accountId.toXDR('base64'));
 a.equal(accounts[0],accounts[1]);a.equal(accounts[2],accounts[3]);a.notEqual(accounts[0],accounts[2]);
 // Preserve the state/update pairs and all transaction application order.
 changes.push(...changes.splice(0,2));
 latest.metadataXdr=m.toXDR('base64');a.notEqual(latest.metadataXdr,point.metadataXdr);
 a.deepEqual(await clock(),baseline);
 for(const mutate of [
  v=>v.ledgerHeader.header.ledgerSeq++,
  v=>v.ledgerHeader.hash.value[0]^=1,
  v=>v.txSet.v1TxSet.previousLedgerHash.value[0]^=1,
  v=>v.txProcessing[0].result.transactionHash.value[0]^=1,
  v=>v.txProcessing.reverse(),
  v=>v.txProcessing.pop()
 ]){
  const replaced=sample();mutate(replaced.v2);latest.metadataXdr=replaced.toXDR('base64');
  a.notEqual(latest.metadataXdr,point.metadataXdr);
  await a.rejects(clock(),/CLOCK_MISMATCH/);
 }
 latest.metadataXdr=point.metadataXdr+'\n';await a.rejects(clock(),/CLOCK_MISMATCH/);
});
test('a failed first call or expired aggregate request never leads to fallback, polling or settlement',async()=>{
 for(const flavor of ['refused','timeout','duplicate','id']){
  let n=0,t=0;
  const transport=createTransport({observation:obs,now:()=>2000,monotonic:()=>t,
   request:async()=>{n++;if(flavor==='refused')throw Error('refused');
    if(flavor==='timeout')t+=15001;
    if(flavor==='duplicate')return '{"id":1,"id":1,"jsonrpc":"2.0","result":{}}';
    return J({jsonrpc:'2.0',id:flavor==='id'?2:1,result:{protocolVersion:30,passphrase:network}})}});
  await a.rejects(transport.clock(()=>{}));a.equal(n,1);
 }
});
test('request confinement, cancellation and response limits on model streams',async()=>{
 const signal=new AbortController();let calls=0,body='{}',where='',mime='application/json';
 const request=browserRequest({active:()=>signal.signal,fetcher:async(url,options)=>{
  calls++;a.equal(options.credentials,'omit');a.equal(options.redirect,'error');a.equal(options.mode,'cors');
  a.equal(options.referrerPolicy,'no-referrer');a.equal(options.cache,'no-store');
  return {ok:true,status:200,url:where||url,redirected:false,headers:new Headers({'Content-Type':mime}),body:new Response(body).body};
 }});
 const arg={url:'https://soroban-testnet.stellar.org/',body:'{}',cap:4,timeout:10};
 a.equal(await request(arg),'{}');
 await a.rejects(request({...arg,url:'https://example.invalid/'}),/ORIGIN/);
 body='12345';await a.rejects(request(arg),/PUBLIC_READ_UNAVAILABLE/);body='{}';
 mime='text/html';await a.rejects(request(arg),/PUBLIC_READ_UNAVAILABLE/);mime='application/json';
 where='https://example.invalid/';await a.rejects(request(arg),/PUBLIC_READ_UNAVAILABLE/);
 signal.abort();await a.rejects(request(arg),/CANCELLED/);a.equal(calls,4);
});
test('a lost delivery response is never sent twice, a receipt lookup cannot silently change hashes',async()=>{
 const h='a'.repeat(64);let calls=0;
 const rpc=createTransport({now:()=>100,monotonic:()=>200,observation:obs,request:async request=>{
  const payload=JSON.parse(request.body);calls++;
  if(payload.method==='sendTransaction')throw Error('unknown');
  return J({jsonrpc:'2.0',id:6,result:{status:'SUCCESS',txHash:'b'.repeat(64)}});
 }});
 await a.rejects(rpc.send({txHash:h},'YQ==',()=>{}),/unknown/);
 await a.rejects(rpc.send({txHash:h},'YQ==',()=>{}),/ORIGINAL_ONLY/);
 await a.rejects(rpc.receipt(h,()=>{}),/RECEIPT_MISMATCH/);a.equal(calls,2);
});
test('both storage lifetimes, receipt write ledgers, strict close and exact fee payer capacity are independently enforced',()=>{
 const {s}=example();
 const fake={...s,completed:6,proof:{count:6,stages:[{},{},{},{},{},{ledger:6400500,closedAtUtc:'2026-01-01T00:00:00.000Z'}],
  round:s.round,policyDigest:plan.policyDigest,reviewSha256:plan.reviewSha256}};
 const t=Date.parse('2026-01-02T00:00:00.000Z');
 const account={id:id(1),sequence:'11',spendableStroops:'10000',masterMeetsThreshold:true};
 const sample={round:s.round,completed:6,policyDigest:plan.policyDigest,reviewSha256:plan.reviewSha256,
  network,asset:NATIVE,protocolVersion:30,wasmHash:TESTED_WASM,ledger:6403601,checkpointLedger:6403601,
  closedAtMs:t,checkedAtMs:t,requiredUntil:plan.requiredLiveUntil,codeUntil:plan.requiredLiveUntil,
  instanceUntil:plan.requiredLiveUntil,instanceHash:'a'.repeat(64),instanceModifiedLedger:6400500,
  balanceModifiedLedger:6400500,storageCoverageAtCapture:true,nativeBalanceStroops:'3500000',
  remainingStroops:'3500000',accounts:[account],state:{total_paid:'6500000',total_refunded:'0',
   closed:false,funded:true,base_paid:1,tranche_paid:2}};
 const check=change=>compare(fake,Object.freeze({...sample,...change}),t,()=>true);
 a.equal(available(fake,check({}),'10000').id,id(1));
 a.throws(()=>available(fake,check({}),'10001'),/LOW_BALANCE/);
 a.throws(()=>available(fake,{...sample,ledger:plan.claimThrough},'9999'),/WAIT_FOR_CLAIM_END/);
 for(const field of ['instanceUntil','codeUntil','instanceModifiedLedger','balanceModifiedLedger'])a.throws(()=>check({[field]:sample[field]-1}));
 a.throws(()=>recheck(sample,{...sample,accounts:[{...account,sequence:'12'}]},account.id),/STATE_CHANGED/);
 a.throws(()=>check({closedAtMs:t-35001}),/STALE_LEDGER/);
});

const {readDelay,pauseBeforeRead}=require('../app/round-workflow.cjs');
test('read scheduling uses the observed close as a timing hint and cannot extend a quote',()=>{
 const c=Date.parse('2026-01-01T00:00:01Z'),end=c+600000;
 for(let i=0;i<5000;i++){
  const delay=readDelay(c+i,c,end);
  a.ok(Number.isInteger(delay)&&delay>=0&&delay<4000);
  a.equal(delay,i<=1250?0:5250-i);
  a.equal(readDelay(c+i,c,c+i+195000+delay),0);
 }
 for(const offset of [-100,420001,421999])a.equal(readDelay(c+offset,c,c+900000),0);
 a.equal(readDelay(c+2450,undefined,end),0);
});
test('cancelled timing hints never resume a read or trigger a retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const c=new AbortController();
 const wait=pauseBeforeRead(3000,c.signal);
 c.abort();await a.rejects(wait,/CANCELLED/);
 await a.rejects(pauseBeforeRead(0,c.signal),/CANCELLED/);
 t.mock.timers.tick(6000);
});
// Model-only. Use the actual workflow guard, plan, review, fee and sequence
// checks. All I/O is inert, and no XDR, signature, dispatch or RPC is created.
async function timedWorkflow(){
 const {s}=example(),{plan:p}=s,stage=p.stages[0],t0=Date.parse('2026-01-01T00:00:01Z');
 const m={now:t0+250,enabled:true,fail:false,sequence:'10',reads:0,signs:0,sends:0,reserves:0,marks:0,simulations:0};
 const observe=()=>{
  const ticks=Math.floor((m.now-t0)/5000),ledger=p.planningLedger+ticks;
  m.reads++;if(m.fail)throw Error('CHECKPOINT_LEDGER');
  return Object.freeze({round:s.round,completed:0,policyDigest:p.policyDigest,reviewSha256:p.reviewSha256,
    network,asset:NATIVE,protocolVersion:30,wasmHash:TESTED_WASM,ledger,checkpointLedger:ledger,
    closedAtMs:t0+ticks*5000,checkedAtMs:m.now,state:null,instanceHash:null,instanceModifiedLedger:null,
    balanceModifiedLedger:null,nativeBalanceStroops:null,remainingStroops:'0',entrySetSha256:'sample',hash:'fixture',
    accounts:[{id:stage.actor,sequence:m.sequence,masterMeetsThreshold:true,spendableStroops:'80000000',thresholds:[1,1,1,1]}]});
 };
 const q=Object.freeze({...stage,networkPassphrase:network,wasmHash:TESTED_WASM,round:s.round,
  saltHex:s.saltHex,reviewSha256:p.reviewSha256,policyDigest:p.policyDigest,transferSource:null,
  sequence:'10',ledger:p.planningLedger,maxLedger:p.planningLedger+120,createdAtMs:m.now,expiresAtMs:t0+600000,
  txHash:'e'.repeat(64),feeStroops:'1000',feeCapStroops:'1000000'});
 const w=createWorkflow({now:()=>m.now,monotonic:()=>m.now-t0,lock:(_id,go)=>go(),enabled:()=>m.enabled,
  tx:{prepare:()=>null,assemble:()=>q,isQuote:v=>v===q,checkSigned:(_q,w)=>w==='inert'},
  observation:{isObservation:()=>true},
  records:{serialize(){},assertCurrent(){},original(current){m.reserves++;return {...current,pending:{txHash:q.txHash,sent:false}};},
   markSent(current){m.marks++;return {...current,pending:{txHash:q.txHash,sent:true}};}},
  wallet:{access:async()=>'match',verify:async()=>{},sign:async(_s,_q,_g,before)=>{before();m.signs++;return 'inert'}},
  transport:{read:observe,simulate:()=>{m.simulations++;return null;},send:()=>{m.sends++;return 'PENDING';}}});
 w.select(s,true);await w.access();a.equal(await w.estimate('0.1'),q);m.now=t0+4000;
 return {w,q,m};
}
test('each explicit action makes exactly one bounded recheck and a sign gesture cannot dispatch',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {w,q,m}=await timedWorkflow();
 const p=w.sign(q);a.equal(m.reads,1);m.now+=1249;t.mock.timers.tick(1249);
 await Promise.resolve();a.equal(m.reads,1);a.equal(m.signs,0);
 m.now++;t.mock.timers.tick(1);a.equal(await p,q.txHash);
 a.deepEqual([m.simulations,m.reads,m.reserves,m.signs,m.marks,m.sends],[1,2,1,1,0,0]);
 m.now+=3750;const out=w.send(q);a.equal(m.sends,0);
 m.now+=1250;t.mock.timers.tick(1250);a.equal(await out,'PENDING');
 a.deepEqual([m.simulations,m.reads,m.reserves,m.signs,m.marks,m.sends],[1,3,1,1,1,1]);
 await a.rejects(w.send(q),/ORIGINAL_ONLY/);a.equal(m.sends,1);
});
test('tab changes, an expired review and a changed payer all stop before the prompt',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 for(const scenario of ['hidden','cancelled','elapsed','expired','sequence','checkpoint']){
  const {w,q,m}=await timedWorkflow();
  // Start this model 20 seconds before the safety boundary. A suspended
  // timer wakes just beyond it, still within the 120-second action limit.
  if(scenario==='expired')m.now=q.expiresAtMs-201000;
  const pending=w.sign(q);
  if(scenario==='cancelled')w.invalidate();
  if(scenario==='hidden')m.enabled=false;
  if(scenario==='expired')m.now=q.expiresAtMs-180000;
  if(scenario==='elapsed')m.now+=120001;
  if(scenario==='sequence')m.sequence='11';
  if(scenario==='checkpoint')m.fail=true;
  m.now+=1250;t.mock.timers.tick(1250);
  await a.rejects(pending,new RegExp(({hidden:'UNAVAILABLE',cancelled:'CANCELLED',elapsed:'CLOCK',expired:'QUOTE_EXPIRED',sequence:'STATE_CHANGED',checkpoint:'CHECKPOINT_LEDGER'})[scenario]));
  a.equal(m.reads,['sequence','checkpoint'].includes(scenario)?2:1);
  a.deepEqual([m.reserves,m.signs,m.sends,m.marks],[0,0,0,0]);
  a.equal(w.snapshot().quote,null);
 }
});
test('even after a signature the original stays locked on a checkpoint failure and is never dispatched',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {w,q,m}=await timedWorkflow();
 const sign=w.sign(q);m.now+=1250;t.mock.timers.tick(1250);await sign;
 m.fail=true;m.now+=3750;
 const send=w.send(q);m.now+=1250;t.mock.timers.tick(1250);
 await a.rejects(send,/CHECKPOINT_LEDGER/);
 a.deepEqual(w.snapshot().session.pending,{txHash:q.txHash,sent:false});
 a.equal(w.snapshot().signed,false);a.equal(m.reads,3);
 await a.rejects(w.send(q),/ORIGINAL_ONLY/);
 a.deepEqual([m.reserves,m.signs,m.sends,m.marks,m.simulations],[1,1,0,0,1]);
});
