'use strict';
const a=require('node:assert/strict');
const {test}=require('node:test');
const {Address,Keypair,Networks,StrKey,TransactionBuilder,hash,nativeToScVal,xdr}=require('@stellar/stellar-sdk');
const {fixture}=require('./organizer-envelope-fixture.cjs');
const {recoverNativeOrganizerReceipt}=require('./native-organizer-receipt-recovery.cjs');
const {NATIVE_TESTNET_SAC}=require('./organizer-asset.cjs');
const outer=xdr.ExtensionPoint.v0;
const address=v=>new Address(v).toScVal();
function metadata(e,{failed=false,fee='700',wrongEffect=false}={}){
 const returned=e.phase==='deploy'?address(wrongEffect?NATIVE_TESTNET_SAC:e.round):nativeToScVal(BigInt(e.poolBaseUnits),{type:'u64'});
 const events=e.phase==='deploy'?[]:[new xdr.ContractEvent({ext:outer(),
  contractId:new xdr.ContractId(StrKey.decodeContract(NATIVE_TESTNET_SAC)),type:xdr.ContractEventType.contract,
  body:xdr.ContractEventBody.v0(new xdr.ContractEventV0({
   topics:[xdr.ScVal.scvSymbol('transfer'),address(e.source),address(e.round),xdr.ScVal.scvString('native')],
   data:nativeToScVal(BigInt(e.poolBaseUnits)-(wrongEffect?1n:0n),{type:'i128'}),
  })),
 })];
 const op=xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(failed?
  xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped():xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(
   hash(new xdr.InvokeHostFunctionSuccessPreImage({returnValue:returned,events}).toXDR()))));
 return {
  resultXdr:new xdr.TransactionResult({feeCharged:xdr.Int64.fromString(fee),ext:xdr.TransactionResultExt.v0(),
   result:failed?xdr.TransactionResultResult.txFailed([op]):xdr.TransactionResultResult.txSuccess([op]),
  }).toXDR('base64'),
  resultMetaXdr:xdr.TransactionMeta.v4(new xdr.TransactionMetaV4({
   ext:outer(),txChangesBefore:[],txChangesAfter:[],events:[],diagnosticEvents:[],
   operations:[new xdr.OperationMetaV2({ext:outer(),changes:[],events})],
   sorobanMeta:new xdr.SorobanTransactionMetaV2({ext:xdr.SorobanTransactionMetaExt.v0(),returnValue:returned}),
  })).toXDR('base64'),
 };
}
async function scenario(phase='deploy'){
 const key=Keypair.random(), f=fixture('',{native:true,sponsor:key.publicKey()}),p=await f.run(phase),e=p.unsignedEnvelope;
 const t=TransactionBuilder.fromXDR(e.xdr,Networks.TESTNET);t.sign(key);
 const valid={txHash:e.hash,status:'SUCCESS',feeBump:false,oldestLedger:e.ledger-5,latestLedger:e.ledger+4,
  ledger:e.ledger+1,applicationOrder:1,createdAt:String(Date.parse(e.expires)/1000-2),
  oldestLedgerCloseTime:String(Date.parse(e.expires)/1000-30),latestLedgerCloseTime:String(Date.parse(e.expires)/1000+15),
  envelopeXdr:t.toXDR(),...metadata(e)};
 const calls=[];
 let receipt=valid,network=Networks.TESTNET;
 const reader={getNetwork:async()=>{calls.push('network');return {passphrase:network};},
  getTransaction:async h=>{calls.push(h);if(receipt instanceof Error)throw receipt;return receipt;},
  sendTransaction:()=>a.fail('This read-only verifier must not have or use a send path.')};
 return {e,valid,calls,change:r=>{receipt=r;},network:n=>{network=n;},
  check:opts=>recoverNativeOrganizerReceipt({envelope:e,feeCapStroops:BigInt(p.feePolicy.capStroops),
   expectedHash:e.hash,reader,...opts})};
}
test('exact synthetic deployment and funding approvals recover the matching result but never current funded state or signed bytes',async()=>{
 for(const phase of ['deploy','fund']){
  const s=await scenario(phase), r=await s.check();
  a.deepEqual(s.calls,['network',s.e.hash]);
  a.deepEqual(r,{hash:s.e.hash,phase,round:s.e.round,organizer:s.e.source,network:'Stellar Testnet',
   status:'receipt-confirmed',ledger:s.e.ledger+1,feeChargedStroops:'700',
   recheckSameHash:false,replacementAllowed:false,currentRoundVerified:false});
  a.doesNotMatch(JSON.stringify(r),/Xdr|xdr|signed|funded/);
 }
});
test('unknown, no longer retained, and an exact failed receipt are separate; none authorize a replacement',async()=>{
 const s=await scenario('fund'), r={txHash:s.e.hash,status:'NOT_FOUND',oldestLedger:s.e.ledger-4,latestLedger:s.e.ledger+1,
  oldestLedgerCloseTime:s.valid.oldestLedgerCloseTime,latestLedgerCloseTime:s.valid.latestLedgerCloseTime};
 s.change(r);
 a.deepEqual(pick(await s.check()),['receipt-not-found',true,false]);
 s.change({...r,ledger:0,createdAt:'0',applicationOrder:0,feeBump:false});
 a.deepEqual(pick(await s.check()),['receipt-not-found',true,false]);
 for(const patch of [{ledger:1},{createdAt:0},{createdAt:null},{createdAt:'1'},{applicationOrder:1},{feeBump:true},{resultXdr:null}]){
  s.change({...r,...patch});await a.rejects(s.check(),/No exact/);
 }
 for(const oldest of [s.e.ledger+1,s.e.expiresBeforeLedger]){
  s.change({...r,oldestLedger:oldest,latestLedger:s.e.expiresBeforeLedger+3});
  a.deepEqual(pick(await s.check()),['receipt-retention-incomplete',false,false]);
 }
 s.change({...s.valid,status:'FAILED',...metadata(s.e,{failed:true})});
 a.deepEqual(pick(await s.check()),['receipt-failed',false,false]);
 function pick(v){return [v.status,v.recheckSameHash,v.replacementAllowed];}
});
test('changed inspected hash and wrong network make zero transaction lookups; outages are not missing receipts',async()=>{
 const s=await scenario();
 await a.rejects(s.check({expectedHash:'67'.repeat(32)}),/No exact/);
 a.deepEqual(s.calls,[]);
 s.network(Networks.PUBLIC);await a.rejects(s.check(),/did not verify Stellar Testnet/);
 a.deepEqual(s.calls,['network']);
 s.network(Networks.TESTNET);s.change(Error('opaque infrastructure message'));
 await a.rejects(s.check(),/read was unavailable/);
 a.deepEqual(s.calls,['network','network',s.e.hash]);
});
test('unsigned, unrelated, stale, out-of-window and inconsistent ordinary receipts cannot report confirmation',async()=>{
 for(const phase of ['deploy','fund']){
  const s=await scenario(phase);
  const other=await scenario(phase);
  const edits=[{envelopeXdr:s.e.xdr},{envelopeXdr:other.valid.envelopeXdr},{txHash:other.e.hash},
   {feeBump:true},{status:'FAILED'},{latestLedger:s.e.ledger-1},{oldestLedger:s.e.ledger+3},
   {createdAt:String(Date.parse(s.e.expires)/1000+1)},{createdAt:null},{applicationOrder:0},
   {ledger:s.e.expiresBeforeLedger,latestLedger:s.e.expiresBeforeLedger+1},
   {resultXdr:'not-xdr'},{...metadata(s.e,{wrongEffect:true})},{...metadata(s.e,{fee:String(BigInt(s.e.feeStroops)+1n)})},
   {status:'NOT_FOUND',ledger:undefined}];
  for(const edit of edits){s.change({...s.valid,...edit});await a.rejects(s.check(),/No exact/);}
 }
});

test('official SUCCESS and FAILED timestamps must be canonical raw decimal strings within the exact time bound',async()=>{
 const s=await scenario('deploy'), deadline=Date.parse(s.e.expires)/1000;
 for(const status of ['SUCCESS','FAILED']){
  const receipt={...s.valid,status,...metadata(s.e,{failed:status==='FAILED'})};
  const expected=status==='SUCCESS'?'receipt-confirmed':'receipt-failed';
  for(const clock of [deadline-1,deadline]){
   s.change({...receipt,createdAt:String(clock)});a.equal((await s.check()).status,expected);
  }
  for(const raw of [undefined,null,deadline,1.1,'0','00',' '+deadline,deadline+' ','0'+deadline,
   '+'+deadline,'-'+deadline,'1.7e9','1.7','9007199254740992','999999999999999999999',String(deadline+1)]){
   s.change({...receipt,createdAt:raw});await a.rejects(s.check(),/No exact/);
  }
 }
});
