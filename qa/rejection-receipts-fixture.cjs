'use strict';

// Entirely fictional SDK records, for offline decoder tests only. Every actor
// is ephemeral and every envelope expires in the past. No retained receipt,
// remote service, operator account or wallet is used to produce this fixture.
const {Account,Address,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,
  hash,nativeToScVal,xdr:X}=require('@stellar/stellar-sdk');
const {inspectDraft}=require('../app/operator-model.cjs');
const {exportPracticeManifest}=require('../app/product-model.cjs');
const {fromManifest,NATIVE}=require('../app/organizer-policy-artifact.cjs');
const {reviewPlan}=require('../app/organizer-round-intake.cjs');
const {deploymentId,TESTED_WASM}=require('../app/organizer-testnet-identity.cjs');
const {keys}=require('../app/public-native-round-readonly.cjs');
const S=X.ScVal,E=X.LedgerEntryChange,ext=X.ExtensionPoint.v0;
const encode=x=>x.toXDR('base64'),addr=a=>new Address(a).toScVal();
const accountId=a=>new Address(a).toScAddress().accountId;
const u64=x=>S.scvU64(BigInt(x)),i128=x=>nativeToScVal(x,{type:'i128'});
const symbol=x=>S.scvSymbol(x),one=x=>S.scvVec([symbol(x)]);
const map=o=>S.scvMap(Object.entries(o).map(([k,val])=>new X.ScMapEntry({key:symbol(k),val})));
const wasm=Buffer.from(TESTED_WASM,'hex');
const salt=Buffer.alloc(32,37);
const fee=1000n;

function policy(p){
  return map({asset:addr(NATIVE),baseline:S.scvVec(p.baseline.map(u64)),
    claim_end:S.scvU32(p.claim_end),decision_end:S.scvU32(p.decision_end),dispute:S.scvU32(1),
    recipient_cap:u64(p.recipient_cap),recipients:S.scvVec(p.recipients.map(addr)),
    reviewers:S.scvVec(p.reviewers.map(addr)),sponsor:addr(p.sponsor)});
}
function contractEntry(id,key,val){
  return X.LedgerEntryData.contractData(new X.ContractDataEntry({ext:ext(),
    contract:new Address(id).toScAddress(),key,durability:X.ContractDataDurability.persistent,val}));
}
function instance(round,p,i,close,full){
  // Explicit test oracle for the 0.4 / 0.3 held / 0.2 policy under a 0.5 cap.
  const paid=[0,0,4,6,6,6,full?7:8,full?9:8,9][i]*1000000;
  const state=map({approvals:S.scvU32(0),base_paid:S.scvU32(i>=3?5:i>=2?1:0),
    closed:S.scvBool(close),decision:one(i>=5?'Rejected':'Pending'),funded:S.scvBool(i>=1),
    rejections:S.scvU32(i>=5?3:i===4?1:0),total_paid:u64(paid),
    total_refunded:u64(close&&!full?1000000:0),tranche_expired:S.scvBool(false),
    tranche_paid:S.scvU32(i<6?0:!full?4:i===6?1:5)});
  const data={Bonus:S.scvVec([1000000,0,2000000].map(u64)),Policy:policy(p),Pool:u64(9000000),State:state};
  const storage=Object.entries(data).map(([k,val])=>new X.ScMapEntry({key:one(k),val}));
  return contractEntry(round,S.scvLedgerKeyContractInstance(),S.scvContractInstance(new X.ScContractInstance({
    executable:X.ContractExecutable.contractExecutableWasm(wasm),storage})));
}
function account(id,{balance,sequence}){
  return X.LedgerEntryData.account(new X.AccountEntry({accountId:accountId(id),balance,seqNum:sequence,
    numSubEntries:0,inflationDest:null,flags:0,homeDomain:'',thresholds:new X.Thresholds(Buffer.from([1,0,0,0])),
    signers:[],ext:X.AccountEntryExt.v0()}));
}
const entry=(data,ledger)=>new X.LedgerEntry({lastModifiedLedgerSeq:ledger,data,ext:X.LedgerEntryExt.v0()});
const changes=(prev,next)=>prev?[E.ledgerEntryState(prev),E.ledgerEntryUpdated(next)]:[E.ledgerEntryCreated(next)];
function event(topics,value){
  return new X.ContractEvent({ext:ext(),contractId:new X.ContractId(StrKey.decodeContract(NATIVE)),
    type:X.ContractEventType.contract,body:X.ContractEventBody.v0(new X.ContractEventV0({topics,data:i128(value)}))});
}
function authorization(host,children=[]){
  const F=X.SorobanAuthorizedFunction;
  return new X.SorobanAuthorizedInvocation({function:host.createContractV2?
    F.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(host.createContractV2):
    F.sorobanAuthorizedFunctionTypeContractFn(host.invokeContract),subInvocations:children});
}
function wire({step:s,round,p,sourceKey,sequence,ledger,at,accountTarget,k,fault,exactWire}){
  const i=s.ordinal,amount=BigInt(s.amountStroops);
  const method=fault==='vote-method'&&i===4?'approve':s.method;
  const args=method==='reject'||method==='approve'?[addr(fault==='vote-arg'&&i===5?p.reviewers[0]:s.actor)]:
    s.index===null?[]:[S.scvU32(fault==='claim-index'&&i===6?1:s.index)];
  const op=i===0?Operation.createCustomContract({address:new Address(p.sponsor),salt:fault==='salt'?Buffer.alloc(32,39):salt,
    wasmHash:fault==='wasm'?Buffer.alloc(32,42):wasm,constructorArgs:[policy(p)]}):
    new Contract(round).call(method,...args);
  const call=op.body.invokeHostFunctionOp;
  if(s.authorization!=='none'||(fault==='claim-auth'&&i===6)){
    const children=[];
    if(i===1){
      const sub=new Contract(NATIVE).call('transfer',addr(s.actor),addr(round),i128(amount+(fault==='fund-auth'?1n:0n)));
      children.push(authorization(sub.body.invokeHostFunctionOp.hostFunction));
    }
    if(!(fault==='vote-auth'&&i===4))call.auth=[new X.SorobanAuthorizationEntry({
      credentials:X.SorobanCredentials.sorobanCredentialsSourceAccount(),rootInvocation:authorization(call.hostFunction,children)})];
  }
  const key=x=>X.LedgerKey.fromXDR(k[x],'base64');
  const readOnly=[key('code')],readWrite=[key('round')];
  if(accountTarget){
    readOnly.push(key('asset'));
    readWrite.push(key('balance'),X.LedgerKey.account(new X.LedgerKeyAccount({accountId:accountId(accountTarget)})));
  }
  if(fault==='zero-footprint'&&method==='close')readOnly.push(key('asset'));
  const data=new X.SorobanTransactionData({ext:X.SorobanTransactionDataExt.v0(),resourceFee:1000n,
    resources:new X.SorobanResources({footprint:new X.LedgerFootprint({readOnly,readWrite}),
      instructions:50000,diskReadBytes:5000,writeBytes:5000})});
  // Opt in to the application's 1000-stroop inclusion bid and exact 600s
  // quote window. The ordinary decoder fixture still tests cutoff ledgers.
  const maxLedger=exactWire?Math.min(ledger+110,s.allowed.through??0xffffffff):ledger+110;
  const tx=new TransactionBuilder(new Account(s.actor,String(sequence)),{networkPassphrase:Networks.TESTNET,fee:exactWire?'1000':'2000'})
    .setLedgerbounds(ledger-10,maxLedger).setTimebounds(0,at+(exactWire?550:500)).addOperation(op).setSorobanData(data).build();
  tx.sign(sourceKey);
  return {envelopeXdr:tx.toXdr(),txHash:Buffer.from(tx.hash()).toString('hex')};
}
function resultData(returnValue,events,sourceEdits,edits,actor){
  const commitment=hash(new X.InvokeHostFunctionSuccessPreImage({returnValue,events}).toXDR());
  const success=X.OperationResult.opInner(X.OperationResultTr.invokeHostFunction(
    X.InvokeHostFunctionResult.invokeHostFunctionSuccess(commitment)));
  const result=new X.TransactionResult({feeCharged:fee,result:X.TransactionResultResult.txSuccess([success]),
    ext:X.TransactionResultExt.v0()});
  const meta=X.TransactionMeta.v4(new X.TransactionMetaV4({ext:ext(),txChangesBefore:sourceEdits,
    operations:[new X.OperationMetaV2({ext:ext(),changes:edits,events})],txChangesAfter:[],
    sorobanMeta:new X.SorobanTransactionMetaV2({ext:X.SorobanTransactionMetaExt.v0(),returnValue}),
    events:[new X.TransactionEvent({stage:X.TransactionEventStage.transactionEventStageBeforeAllTxs,
      event:event([symbol('fee'),addr(actor)],fee)})],diagnosticEvents:[]}));
  return {resultXdr:encode(result),resultMetaXdr:encode(meta)};
}

function fixture(path='reject-all',claimModes=['reviewer-a-relay','recipient'],fault=null,{exactWire=false}={}){
  const actors=new Map(Array.from({length:7},()=>{
    const pair=Keypair.random();
    return [pair.publicKey(),{pair,balance:100000000n,sequence:100n}];
  }));
  const [sponsor,reviewer1,reviewer2,reviewer3,...recipients]=actors.keys();
  const fields={title:'Offline rejection decoder fixture',asset:NATIVE,sponsor,reviewer1,reviewer2,reviewer3,
    now:'1200',decision:'2200',claim:'3200',cap:'0.5',
    csv:['name,address,amount,lane',...recipients.map((a,i)=>
      ['Synthetic '+i,a,['0.4','0.3','0.2'][i],i===1?'hold':'clear'].join(','))].join('\n')};
  const manifestRaw=JSON.stringify(exportPracticeManifest({fields,policy:inspectDraft(fields).preview.policy}));
  const inputs={manifestRaw,artifactRaw:JSON.stringify(fromManifest(manifestRaw)),claimModes,path};
  const plan=reviewPlan(inputs),p=plan.policy,saltHex=salt.toString('hex'),round=deploymentId(sponsor,saltHex);
  const k=keys(round),full=path==='reject-all';
  let previous=null,balance=null,remaining=0n;
  const rawReceipts=plan.stages.map((step,i)=>{
    const close=step.method==='close';
    const ledger=exactWire?(close?3220:step.stage==='bonus-3'?3100:[1300,1400,1500,1600,1700,2100,2300][i]):
      close?3201:[1300,1400,1500,1600,1700,2200,full?2300:3200,3200][i];
    const at=1600000000+ledger*5,createdAt=String(at),amount=BigInt(step.amountStroops);
    const accountTarget=i===1?sponsor:step.destination,source=actors.get(step.actor);
    const envelope=wire({step,round,p,sourceKey:source.pair,sequence:source.sequence,ledger,at,accountTarget,k,fault,exactWire});
    source.balance-=fee;
    const start=entry(account(step.actor,source),ledger);
    source.sequence++;
    const sourceEdits=changes(start,entry(account(step.actor,source),ledger));
    const next=entry(instance(round,p,i,close,full),ledger);
    const edits=changes(previous,next),events=[];
    previous=next;
    if(accountTarget){
      const target=actors.get(accountTarget),before=entry(account(accountTarget,target),ledger);
      const delta=i===1?amount:-amount;
      remaining+=delta;
      target.balance-=delta;
      const updated=entry(contractEntry(NATIVE,k.balanceKey,
        map({amount:i128(remaining),authorized:S.scvBool(true),clawback:S.scvBool(false)})),ledger);
      edits.push(...changes(balance,updated),...changes(before,entry(account(accountTarget,target),ledger)));
      balance=updated;
      events.push(event([symbol('transfer'),addr(i===1?sponsor:round),addr(i===1?round:accountTarget),S.scvString('native')],amount));
    }
    const ret=i===0?addr(round):i===4?one('Pending'):i===5?one('Rejected'):u64(amount);
    return JSON.stringify({jsonrpc:'2.0',id:i+1,result:{status:'SUCCESS',feeBump:false,ledger,applicationOrder:1,
      latestLedger:ledger,oldestLedger:ledger,createdAt,oldestLedgerCloseTime:createdAt,latestLedgerCloseTime:createdAt,
      ...envelope,...resultData(ret,events,sourceEdits,edits,step.actor)}});
  });
  return {inputs,plan,saltHex,round,rawReceipts};
}
module.exports={fixture};
