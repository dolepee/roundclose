'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Account,Address,Asset,Contract,Networks,StrKey,TransactionBuilder,scValToNative,xdr}=require('@stellar/stellar-sdk');
const {inspectDraft,sample}=require('./operator-model.cjs');
const {createOperatorServer}=require('./operator-server.cjs');
const {organizerRound}=require('./organizer-round.cjs');
const {TESTED_WASM}=require('./organizer-testnet-plan.cjs');
const g=n=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,n));
const sponsor=g(31),issuer=g(32),reviewers=[g(33),g(34),g(35)],recipients=[g(36),g(37),g(38)],saltHex='19'.repeat(32);
const asset=new Asset('RCUSD',issuer).contractId(Networks.TESTNET);
const csv='name,address,amount,lane\n"Fictional, river group",'+recipients[0]+',2.5000001,clear\nPark repair,'+recipients[1]+',1.2500002,hold\nTest library,'+recipients[2]+',3.1250003,clear';
const fields={title:'Custom three civic grants',asset,sponsor,cap:'8',now:'100',decision:'158',claim:'194',reviewer1:reviewers[0],reviewer2:reviewers[1],reviewer3:reviewers[2],csv};
const policy=inspectDraft(fields).preview.policy;
const pool='68750006',zero={funded:false,closed:false,pending:true,approvals:0,rejections:0,basePaid:0,tranchePaid:0,totalPaid:'0',totalRefunded:'0'};
const snapshots=(params,extras={})=>({network:Networks.TESTNET,ledger:112,maxTtl:130000,
 asset:{contract:asset,issuer,decimals:7,canonical:true},code:{hash:TESTED_WASM,available:true},
 accounts:Object.fromEntries([sponsor,...reviewers,...recipients].map(a=>[a,{active:true,assetAuthorized:true,feeReady:true,assetBalance:'90000000',receiveHeadroom:'90000000'}])),
 deploymentSlot:{salt:saltHex,source:sponsor,contract:params.round,available:true},...extras});
function envelope(op,{source=sponsor,network=Networks.TESTNET,sequence='10',batch=false,ledger=110,status='SUCCESS'}={}){
 const builder=new TransactionBuilder(new Account(source,sequence),{fee:'100',networkPassphrase:network}).setTimeout(60).addOperation(op);
 if(batch)builder.addOperation(op);
 const tx=builder.build();
 // Intentionally no private keys or signatures. Simulated RPC SUCCESS values are not live receipts.
 return {hash:Buffer.from(tx.hash()).toString('hex'),envelopeXdr:tx.toXDR(),ledger,status};
}
const op=packet=>xdr.Operation.fromXDR(packet.operationXdr,'base64');
async function worksheet(t){
 const s=createOperatorServer();
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
 t.after(()=>s.close());
 const url='http://127.0.0.1:'+s.address().port+'/organizer/preview';
 const r=await fetch(url,{method:'POST',body:new URLSearchParams(fields)});
 assert.equal(r.status,200);
 const html=await r.text();
 assert.match(html,/No payment evidence in a draft/);
 const extract=html.match(/<textarea id="planner-input"[^>]*>([^]*?)<\/textarea>/)[1];
 const input=JSON.parse(extract.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
 assert.equal(input.fields.csv,fields.csv);
 assert.equal(input.provenance,'entered-draft');
 return input;
}
test('custom worksheet enters exact CSV, plans unsigned deploy and fund, then attaches only the reconciled funded round',async t=>{
 const input=await worksheet(t), options={input,assetIssuer:issuer,saltHex};
 const deploy=await organizerRound({...options,phase:'deploy'},{readSnapshot:async p=>snapshots(p)});
 assert.equal(deploy.poolBaseUnits,pool);
 const create=op(deploy).body.invokeHostFunctionOp.hostFunction.createContractV2;
 const exact=scValToNative(create.constructorArgs[0]);
 assert.deepEqual(exact.recipients,recipients);
 assert.deepEqual(exact.baseline,[25000001n,12500002n,31250003n]);
 assert.equal(exact.dispute,1);
 const receipt1=envelope(op(deploy));
 const snapshot=p=>snapshots(p,{round:{id:deploy.round,wasmHash:TESTED_WASM,
   deployReceipt:{status:'SUCCESS',hash:receipt1.hash,ledger:receipt1.ledger,contract:deploy.round,source:sponsor},
   policy,pool,state:zero}});
 let reader=async h=>h===receipt1.hash?receipt1:undefined;
 const ready={...options,phase:'fund',deployHash:receipt1.hash};
 const fund=await organizerRound(ready,{readSnapshot:async p=>snapshot(p),readReceipt:reader});
 assert.equal(deploy.policyDigest,fund.policyDigest);
 const invoke=op(fund).body.invokeHostFunctionOp.hostFunction.invokeContract;
 assert.equal(Address.fromScAddress(invoke.contractAddress).toString(),deploy.round);
 assert.equal(Buffer.from(invoke.functionName.bytes).toString(),'fund');
 assert.deepEqual(invoke.args,[]);
 const receipt2=envelope(op(fund),{sequence:'11',ledger:111});
 reader=async h=>h===receipt1.hash?receipt1:h===receipt2.hash?receipt2:undefined;
 const evidence={id:deploy.round,network:Networks.TESTNET,ledger:112,wasmHash:TESTED_WASM,policy,pool,
  state:{...zero,funded:true},asset:{sac:asset,issuer,code:'RCUSD'},
  bonuses:inspectDraft(fields).preview.grants.map(x=>x.bonus)};
 const submit={...options,phase:'attach',deployHash:receipt1.hash,fundHash:receipt2.hash};
 const attached=await organizerRound(submit,{readReceipt:reader,readFundedRound:async()=>structuredClone(evidence)});
 assert.equal(attached.id,deploy.round);
 assert.equal(attached.receipts.length,1);
 assert.equal(attached.receipts[0].hash,receipt2.hash);
 // No arbitrary incoming proof URLs or paid labels are copied.
 assert.equal(JSON.stringify(attached,(_,v)=>typeof v==='bigint'?String(v):v).includes('Fictional, river group'),false);
 for(const [forged,pattern] of [
  [envelope(new Contract(deploy.round).call('inspect'),{ledger:111}),/exact action/],
  [envelope(op(fund),{source:g(88),ledger:111}),/exact action/],
  [envelope(op(fund),{network:Networks.PUBLIC,ledger:111}),/exact action/],
  [envelope(op(fund),{batch:true,ledger:111}),/one-operation/],
  [{...receipt2,status:'NOT_FOUND'},/not confirmed/],
 ]){
  await assert.rejects(()=>organizerRound({...submit,fundHash:forged.hash},{readReceipt:async h=>h===receipt1.hash?receipt1:forged,
   readFundedRound:async()=>evidence}),pattern);
 }
 for(const corrupt of [v=>v.ledger=110,v=>v.state.funded=false,v=>v.bonuses[0]='0',v=>v.wasmHash='ff'.repeat(32),v=>v.policy.recipients=[...v.policy.recipients].reverse(),v=>v.pool='68750005']){
  const wrong=structuredClone(evidence);corrupt(wrong);
  await assert.rejects(()=>organizerRound(submit,{readReceipt:reader,readFundedRound:async()=>wrong}),/No funded board attached/);
 }
 // Exact deploy receipt remains independently required for the fund plan.
 await assert.rejects(()=>organizerRound({...ready,saltHex:'ab'.repeat(32)},{readSnapshot:async p=>snapshot(p),readReceipt:reader}),/exact action/);
 await assert.rejects(()=>organizerRound(ready,{readSnapshot:async p=>snapshot(p),readReceipt:async()=>({...receipt1,ledger:109})}),/disagree/);
 await assert.rejects(()=>organizerRound({...ready,input:{...input,fields:{...fields,sponsor:sample.sponsor}}},{readSnapshot:async p=>snapshot(p),readReceipt:reader}),/invalid or fictional/);
});
test('integrated organizer keeps handoff opt-in and refuses a draft-only or unverified funded board',async t=>{
 const {createApp}=require('./server.cjs');
 const start=async s=>{
  await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));t.after(()=>s.close());
  return 'http://127.0.0.1:'+s.address().port;
 };
 const post=(url,body)=>fetch(url,{method:'POST',body:new URLSearchParams(body)});
 const off=await start(createApp({localOnly:true}));
 assert.equal((await post(off+'/organizer/chain',{})).status,403);
 let calls=0;
 const on=await start(createApp({localOnly:true,organizerChain:async o=>{
  calls++;
  if(o.phase==='deploy')return organizerRound(o,{readSnapshot:async p=>snapshots(p,{feePolicy:{estimateStroops:'32857938',capStroops:'40000000',estimateXlm:'3.2857938',capXlm:'4'}})});
  throw new Error('Test fixture has no live receipt');
 }}));
 const r=await post(on+'/organizer/preview',fields);
 assert.equal(r.status,200);
 const html=await r.text();
 assert.match(html,/Testnet organizer handoff/);
 const input=JSON.parse(html.match(/<textarea id="planner-input"[^>]*>([^]*?)<\/textarea>/)[1]
  .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
 const body={savedDraft:JSON.stringify(input),assetIssuer:issuer,saltHex,phase:'deploy'};
 const d=await post(on+'/organizer/chain',body);
 assert.equal(d.status,200);const draftPage=await d.text();assert.match(draftPage,/Unsigned deploy operation checked/);
 assert.match(draftPage,/Projected network fee: 3\.2857938 test XLM.*caps the estimate at 4 test XLM.*not payment approval/);
 assert.equal((await post(on+'/organizer/chain',{...body,deployFeeCap:'5'})).status,400);
 const a=await post(on+'/organizer/chain',{...body,phase:'attach',deployHash:'88'.repeat(32),fundHash:'99'.repeat(32)});
 assert.equal(a.status,422);
 const fail=await a.text();
 assert.match(fail,/exact Testnet evidence could not be verified/);
 assert.doesNotMatch(fail,/Verified funding receipt|was paid/);
 assert.equal(calls,2);
});
