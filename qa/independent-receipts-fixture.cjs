'use strict';

// Entirely fictional SDK records, for offline decoder tests only. Every actor
// is ephemeral and every envelope expires in the past. No retained receipt,
// remote service, operator account or wallet is used to produce this fixture.
const {Account,Address,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,
  hash,nativeToScVal,xdr:X}=require('@stellar/stellar-sdk');
const {inspectDraft}=require('../app/operator-model.cjs');
const {exportPracticeManifest}=require('../app/product-model.cjs');
const {fromManifest,NATIVE}=require('../app/organizer-policy-artifact.cjs');
const {reviewIndependent}=require('../app/round-independent.cjs');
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
function instance(round,p,s,bonus,pool){
  const state=map({approvals:S.scvU32(s.approvals),base_paid:S.scvU32(s.base_paid),
    closed:S.scvBool(s.closed),decision:one(s.decision),funded:S.scvBool(s.funded),
    rejections:S.scvU32(s.rejections),total_paid:u64(s.paid),
    total_refunded:u64(s.refunded),tranche_expired:S.scvBool(s.decision==='Expired'),
    tranche_paid:S.scvU32(s.tranche_paid)});
  const data={Bonus:S.scvVec(bonus.map(u64)),Policy:policy(p),Pool:u64(pool),State:state};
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
  const method=fault==='vote-method'&&i===6?(s.method==='reject'?'approve':'reject'):s.method;
  const args=method==='reject'||method==='approve'?[addr(fault==='vote-arg'&&i===6?p.reviewers[0]:s.actor)]:
    s.index===null?[]:[S.scvU32(fault==='claim-index'&&i===4?1:s.index)];
  const op=i===0?Operation.createCustomContract({address:new Address(p.sponsor),salt:fault==='salt'?Buffer.alloc(32,39):salt,
    wasmHash:fault==='wasm'?Buffer.alloc(32,42):wasm,constructorArgs:[policy(fault==='policy'?{...p,claim_end:p.claim_end+1}:p)]}):
    new Contract(round).call(method,...args);
  const call=op.body.invokeHostFunctionOp;
  if(s.authorization!=='none'||(fault==='claim-auth'&&i===4)){
    const children=[];
    if(i===1){
      const sub=new Contract(NATIVE).call('transfer',addr(s.actor),addr(round),i128(amount+(fault==='fund-auth'?1n:0n)));
      children.push(authorization(sub.body.invokeHostFunctionOp.hostFunction));
    }
    if(!(fault==='vote-auth'&&i===6))call.auth=[new X.SorobanAuthorizationEntry({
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
  const maxLedger=exactWire?Math.min(ledger+110,s.allowed.through===null?0xffffffff:s.allowed.through+(i===0?1:0)):ledger+110;
  const sequenceBefore=fault==='sequence'&&i===4?100n:sequence;
  const offset=i===6&&fault==='clock-ahead'?635:i===6&&fault==='excess-time'?636:exactWire?550:500;
  const tx=new TransactionBuilder(new Account(s.actor,String(sequenceBefore)),{
      networkPassphrase:fault==='network'&&i===6?Networks.PUBLIC:Networks.TESTNET,
      fee:fault==='fee'&&i===6?'2000000':exactWire?'1000':'2000'})
    .setLedgerbounds(ledger-10,i===6&&fault==='oversize-bounds'?maxLedger+1:maxLedger)
    .setTimebounds(0,at+offset).addOperation(op).setSorobanData(data).build();
  tx.sign(fault==='signer'&&i===6?Keypair.random():sourceKey);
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

// This independent oracle uses explicit example amounts and mask arithmetic.
// No call to choices(), transition(), wallet code or transaction planning.
// One scenario() lets tests branch from the exact same two signed records.
function scenario({alternate=false,committee=false,capped=null}={}) {
  const pairs=Array.from({length:7},()=>Keypair.random());
  const [sponsor,reviewer1,reviewer2,reviewer3,...recipients]=pairs.map(k=>k.publicKey());
  const amounts=alternate?['0.2','0.2','0.2']:['0.4','0.3','0.2'];
  const base=alternate?[2000000n,2000000n,2000000n]:[4000000n,3000000n,2000000n];
  const bonus=alternate?[1000000n,0n,1000000n]:[1000000n,0n,2000000n];
  if(capped!==null){
    if(alternate||![0,2].includes(capped))throw Error('Unsupported test cap');
    const other=2-capped;
    amounts[capped]='0.5';amounts[1]='0.1';amounts[other]='0.2';
    base[capped]=5000000n;base[1]=1000000n;base[other]=2000000n;
    bonus[capped]=0n;bonus[other]=1000000n;
  }
  const pool=base.reduce((a,b)=>a+b,0n);
  const fields={title:'Fictional independent review',asset:NATIVE,sponsor,reviewer1,reviewer2,reviewer3,
    now:'1200',decision:'2200',claim:'3200',cap:alternate?'0.3':'0.5',
    csv:['name,address,amount,lane',...recipients.map((a,i)=>
      ['Synthetic '+i,a,amounts[i],i===1?'hold':'clear'].join(','))].join('\n')};
  const manifestRaw=JSON.stringify(exportPracticeManifest({fields,policy:inspectDraft(fields).preview.policy}));
  const inputs={manifestRaw,artifactRaw:JSON.stringify(fromManifest(manifestRaw)),
    path:'independent',claimModes:committee?['committee-relay','committee-relay']:['reviewer-a-relay','reviewer-a-relay']};
  const plan=reviewIndependent(inputs),p=plan.policy,saltHex=salt.toString('hex'),round=deploymentId(sponsor,saltHex);
  const k=keys(round);
  return function branch(votes='YNN',{skipBonus0=false,skipBase0=false,skipBase2=false,
    exactWire=true,fault=null,order=null,ledgers=null,relays={}}={}) {
    if(!['YY','NN','YNY','NYY','YNN','NYN','YN','NY','Y','N',''].includes(votes))throw Error('Unsupported fictional ballot');
    const actors=new Map(pairs.map(pair=>[pair.publicKey(),{pair,balance:100000000n,sequence:100n}]));
    const steps=[];
    const add=(method,index,actor,destination,amount,through,authorization='none')=>
      steps.push({ordinal:steps.length,method,index,actor,destination,amountStroops:String(amount),allowed:{through},authorization});
    add('deploy',null,sponsor,null,0,2199,'source-create-v2');
    add('fund',null,sponsor,null,pool,2200,'sponsor-and-native-transfer');
    const voted=(votes.match(/Y/g)||[]).length>=2?'Approved':(votes.match(/N/g)||[]).length>=2?'Rejected':'Pending';
    const schedule=order??[
      ...(votes.length>0?['A']:[]),...(votes.length>1?['B']:[]),
      ...(skipBase2?[]:['base2']),...(skipBase0?[]:['base0']),...(votes.length===3?['C']:[]),
      ...(voted==='Approved'?['held']:voted==='Rejected'?[...(skipBonus0?[]:['bonus0']),'bonus2']:[])];
    const payer=name=>Object.hasOwn(relays,name)?p.reviewers[relays[name]]:reviewer1;
    let remaining=pool;
    for(const name of schedule){
      const vote='ABC'.indexOf(name);
      if(vote!==-1){
        add(votes[vote]==='Y'?'approve':'reject',vote,
          fault==='source'&&vote===2?reviewer1:p.reviewers[vote],null,0n,2200,'reviewer-only');
      }else{
        if(!['base0','base2','held','bonus0','bonus2'].includes(name))throw Error('Unsupported fictional claim');
        const i=name==='held'?1:Number(name.slice(-1));
        const amount=name.startsWith('bonus')?bonus[i]:base[i];
        add(name.startsWith('base')?'claim_base':'claim_tranche',i,payer(name),
          fault==='destination'&&name==='base2'?recipients[0]:recipients[i],amount,3200);
        remaining-=amount;
      }
    }
    add('close',null,payer('close'),remaining?sponsor:null,remaining,null);
    let previous=null,balance=null;
    remaining=0n;
    const state={approvals:0,rejections:0,decision:'Pending',funded:false,closed:false,
      base_paid:0,tranche_paid:0,paid:0n,refunded:0n};
    const rawReceipts=steps.map((step,i)=>{
      const {method,index,actor}=step;
      const vote=method==='approve'||method==='reject';
      const ledger=ledgers?.[i]??(method==='close'?3220:1300+i*100);
      const at=1600000000+ledger*5,createdAt=String(at),amount=BigInt(step.amountStroops);
      const accountTarget=i===1?sponsor:step.destination,source=actors.get(actor);
      const envelope=wire({step,round,p,sourceKey:source.pair,sequence:source.sequence,ledger,at,accountTarget,k,fault,exactWire});
      source.balance-=fee;
      const start=entry(account(actor,source),ledger);
      source.sequence++;
      const sourceEdits=changes(start,entry(account(actor,source),ledger));
      if(method==='fund')state.funded=true;
      if(vote){
        const field=method==='approve'?'approvals':'rejections';
        state[field]|=1<<index;
        if([3,5,6].includes(state[field]))state.decision=method==='approve'?'Approved':'Rejected';
      }
      if(method==='claim_base'||method==='claim_tranche'){
        state[method==='claim_base'?'base_paid':'tranche_paid']|=1<<index;
        state.paid+=amount;
      }
      if(method==='close'){
        state.closed=true;
        state.refunded=amount;
        if(state.decision==='Pending')state.decision='Expired';
      }
      const next=entry(instance(round,p,state,bonus,pool),ledger);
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
      if(fault==='vote-transfer'&&i===6)events.push(event([symbol('transfer'),addr(round),addr(sponsor),S.scvString('native')],1n));
      const ret=i===0?addr(round):vote?one(fault==='return'&&i===6?'Pending':state.decision):u64(amount);
      return JSON.stringify({jsonrpc:'2.0',id:i+1,result:{status:'SUCCESS',feeBump:false,ledger,applicationOrder:i+1,
        latestLedger:ledger,oldestLedger:ledger,createdAt,oldestLedgerCloseTime:createdAt,latestLedgerCloseTime:createdAt,
        ...envelope,...resultData(ret,events,sourceEdits,edits,actor)}});
    });
    return {inputs,plan,saltHex,round,rawReceipts};
  };
}
function fixture(votes='YNN',options={}) { return scenario(options)(votes,options); }
module.exports={fixture,scenario};
