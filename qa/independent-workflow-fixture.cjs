'use strict';

// Time-frozen SDK fixtures. None of the callbacks below can reach a wallet
// or an endpoint. Even the envelope returned by the test signer is expired.
const assert=require('node:assert/strict');
const {Networks}=require('@stellar/stellar-sdk');
const {createWallet}=require('../app/round-wallet.cjs');
const {createRecords}=require('../app/round-records.cjs');
const {createWorkflow}=require('../app/round-workflow.cjs');
const {createStatements}=require('../app/round-statement.cjs');
const {createTransport}=require('../app/round-rpc.cjs');
const tx=require('../app/round-tx.cjs');
const observation=require('../app/round-observe.cjs');
const {observationInput,sessionAt,wireInput}=require('./independent-observe-fixture.cjs');
const {memory,supplied}=require('./independent-handoff-fixture.cjs');

function frames(f){
 const n=f.rawReceipts.length,full=sessionAt(f,n);
 return full.proof.history.map((step,i)=>{
  const session=sessionAt(f,i,step),raw=f.rawReceipts[i],r=JSON.parse(raw).result;
  const w=wireInput(session,raw);
  const capture=(s,l)=>{
   const {networkRaw:getNetwork,batchRaw:getLedgerEntries,checkpointRaw:getLedgers,horizonRaw:horizon,nowMs}=observationInput(s,l);
   return {getNetwork,getLedgerEntries,getLedgers,horizon,nowMs};
  };
  const before=capture(session,w.ledger),after=capture(sessionAt(f,i+1),r.ledger);
  return {step,before,after,nowMs:w.nowMs,estimate:w.simulationRaw,
   receipt:JSON.stringify({jsonrpc:'2.0',id:6,result:r}),hash:r.txHash,envelope:r.envelopeXdr};
 });
}

function profile(f,frame,{storage=memory(),mode='enabled',lock,enabled=()=>true}={}){
 const {step,before,after}=frame;
 const test={now:frame.nowMs,data:before,address:step.actor,allowed:true,network:'TESTNET',
  prompt:null,receipt:'SUCCESS',lookupHash:frame.hash,log:[],interrupt:false};
 const now=()=>test.now, monotonic=()=>test.now-frame.nowMs;
 const records=createRecords({storage,deriveRound:tx.deriveRound,isQuote:tx.isQuote,
  isObservation:observation.isObservation},mode);
 const statements=createStatements();
 const sdk={
  isConnected:async()=>({isConnected:true}),
  isAllowed:async()=>({isAllowed:test.allowed}),
  getNetwork:async()=>({network:test.network,networkPassphrase:Networks.TESTNET}),
  getAddress:async()=>({address:test.address}),
  async requestAccess(){test.allowed=true;return {address:test.address};},
  async signTransaction(unsigned,opts){
   test.log.push('prompt');
   assert.equal(opts.address,step.actor);
   if(test.prompt)await test.prompt(unsigned,opts);
   return {signerAddress:step.actor,signedTxXdr:frame.envelope};
  }
 };
 const wallet=createWallet({provider:()=>sdk});
 const request=async ({body,url})=>{
  const {method,params,id}=body?JSON.parse(body):{method:'horizon'};
  test.log.push(method);
  if(test.readFailure&&method==='getNetwork')throw Error('TEST_READ');
  if(method==='getLedgerEntries')assert.equal(params.keys.length,12);
  if(method==='horizon')assert.ok(url.endsWith('/'+JSON.parse(test.data.horizon).sequence));
  if(method==='simulateTransaction')return test.estimate??frame.estimate;
  if(method==='sendTransaction'){
   assert.equal(params.transaction,frame.envelope);
   assert.equal(workflow.snapshot().session.pending.sent,true);
   assert.equal(records.load(f.round).pending.sent,true);
   if(test.interrupt)throw Error('RESPONSE_LOST');
   return JSON.stringify({jsonrpc:'2.0',id,result:{hash:frame.hash,status:'PENDING'}});
  }
  if(method==='getTransaction'){
   assert.equal(params.hash,test.lookupHash);
   if(test.receipt!=='SUCCESS')return JSON.stringify({jsonrpc:'2.0',id,result:{status:test.receipt,txHash:params.hash}});
   return frame.receipt;
  }
  assert.ok(['getNetwork','getLedgerEntries','getLedgers','horizon'].includes(method));
  return test.data[method];
 };
 const transport=createTransport({request,observation,now,monotonic,statements});
 const workflow=createWorkflow({tx,observation,records,transport,wallet,now,monotonic,mode,enabled,
  lock:lock||((id,action)=>{assert.equal(id,f.round);return action()})});
 async function open(raw){
  const s=raw?records.reopen(raw):step.ordinal?records.reopen(supplied(f,step.ordinal)):records.start(f.inputs,f.saltHex);
  workflow.select(s);
  await workflow.persist();
  records.remember(s.round,workflow.snapshot().session);
  return workflow.checkState();
 }
 async function estimate(){
  workflow.choose(step.actionKey);
  assert.equal(await workflow.access(),'match');
  const q=await workflow.estimate('0.1');
  assert.equal(q.txHash,frame.hash);
  return q;
 }
 function included(){test.data=after;test.now=after.nowMs;test.readFailure=false;}
 return {test,storage,records,statements,workflow,open,estimate,included};
}
module.exports={frames,profile};
