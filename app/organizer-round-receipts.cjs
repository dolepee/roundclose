'use strict';

// Read signed Testnet envelopes and their supplied result records. Never construct,
// relay, persist or return envelopes. A valid source signature covers the envelope
// body, not the RPC result, inclusion, fees, ledger number or close time.
const {xdr,Address,Networks,StrKey,Keypair,hash,scValToNative:to}=require('@stellar/stellar-sdk');
const {strictJson,keys}=require('./public-native-round-readonly.cjs');
const {canonicalPolicy,NATIVE}=require('./organizer-policy-artifact.cjs');
const {deterministicRejectedBonus}=require('./operator-model.cjs');
const {accounting}=require('./round-accounting.cjs');
const WASM='23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2';
const names=['deploy','fund','clear','reviewer-a','reviewer-b','held','close-after-claim-cutoff'];
const methods=['deploy','fund','claim_base','approve','approve','claim_tranche','close'];
const limit=1_000_000;
const hex=b=>Buffer.from(b?.value??b).toString('hex');
const H=b=>hex(hash(Buffer.from(b)));
const networkId=hash(Buffer.from(Networks.TESTNET));
const B=x=>x.toXDR('base64');
const address=a=>Address.fromScAddress(a).toString();
const accountKey=a=>B(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:new Address(a).toScAddress().accountId})));
const A=a=>B(new Address(a).toScVal());
const u32=n=>Number.isInteger(n)&&n>0&&n<=0xffffffff;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
class Hold extends Error {}
const check=(ok,code)=>{if(!ok)throw new Hold(code);};
function exact(o,fields,code){
  check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&
    fields.every(k=>Object.hasOwn(o,k)),code);
}
function freeze(o){
  if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o);}
  return o;
}
function readXdr(T,s){
  check(typeof s==='string'&&s.length>0&&s.length<=limit,'XDR_SIZE');
  const x=T.fromXDR(s,'base64');
  check(B(x)===s,'NONCANONICAL_XDR');
  return x;
}
function parseReceipt(raw){
  const msg=strictJson(raw,limit);
  exact(msg,['jsonrpc','id','result'],'RPC_FIELDS');
  check(msg.jsonrpc==='2.0'&&Number.isSafeInteger(msg.id),'RPC_RESPONSE');
  const q=msg.result;
  const required=['latestLedger','latestLedgerCloseTime','oldestLedger','oldestLedgerCloseTime','status',
    'txHash','applicationOrder','feeBump','envelopeXdr','resultXdr','resultMetaXdr','ledger','createdAt'];
  const optional=['returnValue','events','diagnosticEventsXdr'];
  exact(q,[...required,...optional.filter(k=>Object.hasOwn(q,k))],'RESULT_FIELDS');
  check(q.status==='SUCCESS'&&q.feeBump===false&&[q.latestLedger,q.oldestLedger,q.ledger,q.applicationOrder].every(u32)&&
    q.oldestLedger<=q.ledger&&q.ledger<=q.latestLedger,'SUCCESS_BOUNDS');
  return q;
}
function timestamp(s){
  check(typeof s==='string'&&/^[1-9][0-9]{0,11}$/.test(s),'TIME_FORMAT');
  return Number(s);
}

// Re-derive all actors, cutoffs and monetary terms from the independently reviewed
// plan. A fee payer for a permissionless call need not be the credited account.
function terms(plan,round){
  const {reviewSha256,...body}=plan;
  check(Object.isFrozen(plan)&&plan.schema==='roundclose/organizer-round-intake/v1'&&
    plan.network==='Stellar Testnet'&&plan.networkPassphrase===Networks.TESTNET&&
    plan.offlineOnly===true&&plan.maySend===false&&plan.maySign===false&&
    H(JSON.stringify(body))===reviewSha256,'PLAN_BINDING');
  const p=canonicalPolicy(plan.policy),pool=p.baseline.reduce((n,v)=>n+BigInt(v),0n);
  check(StrKey.isValidContract(round)&&round!==NATIVE&&p.asset===NATIVE&&
    p.recipients.length===3&&p.dispute===1&&pool<=(1n<<63n)-1n&&
    plan.poolStroops===String(pool)&&plan.capStroops===p.recipient_cap&&
    plan.decisionThrough===p.decision_end&&plan.claimThrough===p.claim_end&&
    plan.unclaimedIndex===2&&plan.conditionalRefundStroops===p.baseline[2]&&
    u32(plan.planningLedger)&&plan.planningLedger<p.decision_end&&
    /^[a-f0-9]{64}$/.test(plan.policyDigest),'PLAN_SCOPE');
  const modes=plan.claimModes;
  check(Array.isArray(modes)&&modes.length===2&&[0,1].every(i=>['reviewer-a-relay','recipient'].includes(modes[i]))&&
    Array.isArray(plan.stages)&&plan.stages.length===7,'PLAN_ROLES');
  const bonus=deterministicRejectedBonus(p.baseline.map(BigInt),1,BigInt(p.recipient_cap));
  const rows=names.map((stage,i)=>{
    const claim=i===2||i===5,vote=i===3||i===4,close=i===6;
    const index=claim?(i===2?0:1):vote?i-3:null;
    const source=i<2?p.sponsor:vote?p.reviewers[index]:
      claim&&modes[index]==='recipient'?p.recipients[index]:p.reviewers[0];
    const destination=claim?p.recipients[index]:close?p.sponsor:i===1?round:null;
    const amount=i===1?pool:claim?BigInt(p.baseline[index]):close?BigInt(p.baseline[2]):0n;
    const through=close?null:claim?p.claim_end:i===0?p.decision_end-1:p.decision_end;
    const after=close?p.claim_end:null,s=plan.stages[i];
    check(s.ordinal===i&&s.stage===stage&&s.method===methods[i]&&Object.is(s.index,index)&&
      s.actor===source&&s.feePayer===source&&s.destination===(i===1?null:destination)&&
      s.asset===NATIVE&&s.amountStroops===String(amount)&&
      s.allowed.after===after&&s.allowed.through===through,'PLAN_STAGE');
    const state={approvals:i<3?0:i===3?1:3,base_paid:i>=2?1:0,closed:close,
      decision:[i>=4?'Approved':'Pending'],funded:i>0,rejections:0,
      total_paid:String((i>=2?BigInt(p.baseline[0]):0n)+(i>=5?BigInt(p.baseline[1]):0n)),
      total_refunded:close?p.baseline[2]:'0',tranche_expired:false,tranche_paid:i>=5?2:0};
    return {ordinal:i,stage,method:methods[i],index,source,destination,amount,claim,vote,through,after,state};
  });
  return {p,pool,round,keys:keys(round),rows,bonus,digest:plan.policyDigest,planningLedger:plan.planningLedger};
}
const policyTypes={asset:'scvAddress',baseline:'scvVec',claim_end:'scvU32',decision_end:'scvU32',
  dispute:'scvU32',recipient_cap:'scvU64',recipients:'scvVec',reviewers:'scvVec',sponsor:'scvAddress'};
const stateTypes={approvals:'scvU32',base_paid:'scvU32',closed:'scvBool',decision:'scvVec',funded:'scvBool',
  rejections:'scvU32',total_paid:'scvU64',total_refunded:'scvU64',tranche_expired:'scvBool',tranche_paid:'scvU32'};
function fields(value,types){
  const names=Object.keys(types).sort();
  check(value.type==='scvMap'&&value.map.length===names.length&&value.map.every(({key,val},i)=>
    key.type==='scvSymbol'&&to(key)===names[i]&&val.type===types[names[i]]),'ORDERED_FIELDS');
}
function exactPolicy(value,r){
  fields(value,policyTypes);
  for(const {key,val} of value.map)if(val.type==='scvVec'){
    check(val.vec.length===3&&val.vec.every(x=>x.type===(to(key)==='baseline'?'scvU64':'scvAddress')),'POLICY_VECTOR');
  }
  const p=to(value);
  const normalized=canonicalPolicy({...p,baseline:p.baseline.map(String),recipient_cap:String(p.recipient_cap)});
  check(H(value.toXDR())===r.digest&&same(normalized,r.p),'IMMUTABLE_POLICY');
}
function checkCall(call,r,s){
  const host=call.hostFunction,auth=call.auth;
  if(s.ordinal===0){
    const create=host.createContractV2;
    check(host.type==='hostFunctionTypeCreateContractV2'&&create.contractIdPreimage.type==='contractIdPreimageFromAddress'&&
      address(create.contractIdPreimage.fromAddress.address)===r.p.sponsor&&
      create.executable.type==='contractExecutableWasm'&&hex(create.executable.wasmHash)===WASM&&
      create.constructorArgs.length===1,'DEPLOYMENT');
    const identity=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
      networkId,contractIdPreimage:create.contractIdPreimage}));
    check(StrKey.encodeContract(hash(identity.toXDR()))===r.round,'ROUND_ID');
    exactPolicy(create.constructorArgs[0],r);
  }else{
    const inv=host.invokeContract;
    check(host.type==='hostFunctionTypeInvokeContract'&&address(inv.contractAddress)===r.round&&
      hex(inv.functionName.bytes)===hex(Buffer.from(s.method)),'ROUND_METHOD');
    const args=inv.args;
    if(s.claim)check(args.length===1&&args[0].type==='scvU32'&&to(args[0])===s.index,'CLAIM_INDEX');
    else if(s.vote)check(args.length===1&&B(args[0])===A(s.source),'VOTE_ARGUMENT');
    else check(args.length===0,'ARGUMENT_COUNT');
  }
  // Inspect only authorization entries already present in the public envelope.
  if(s.claim||s.ordinal===6){check(auth.length===0,'PERMISSIONLESS_CALL');return;}
  check(auth.length===1&&auth[0].credentials.type==='sorobanCredentialsSourceAccount','SOURCE_AUTH');
  const root=auth[0].rootInvocation,fn=root.function;
  if(s.ordinal===0){
    check(fn.type==='sorobanAuthorizedFunctionTypeCreateContractV2HostFn'&&
      B(fn.createContractV2HostFn)===B(host.createContractV2)&&root.subInvocations.length===0,'DEPLOY_SOURCE');
    return;
  }
  check(fn.type==='sorobanAuthorizedFunctionTypeContractFn'&&B(fn.contractFn)===B(host.invokeContract),'INVOKE_SOURCE');
  if(s.vote){check(root.subInvocations.length===0,'VOTE_SOURCE');return;}
  const sub=root.subInvocations[0],transfer=sub?.function.contractFn;
  check(s.ordinal===1&&root.subInvocations.length===1&&sub.subInvocations.length===0&&
    sub.function.type==='sorobanAuthorizedFunctionTypeContractFn'&&address(transfer.contractAddress)===NATIVE&&
    hex(transfer.functionName.bytes)===hex(Buffer.from('transfer'))&&transfer.args.length===3&&
    B(transfer.args[0])===A(s.source)&&B(transfer.args[1])===A(r.round)&&
    transfer.args[2].type==='scvI128'&&to(transfer.args[2])===s.amount,'FUND_TRANSFER');
}

function envelope(q,r,s,at){
  const e=readXdr(xdr.TransactionEnvelope,q.envelopeXdr);
  check(e.type==='envelopeTypeTx'&&e.v1.signatures.length===1,'SINGLE_SIGNATURE');
  const t=e.v1.tx,signature=e.v1.signatures[0];
  check(t.sourceAccount.type==='keyTypeEd25519'&&StrKey.encodeEd25519PublicKey(t.sourceAccount.ed25519.value)===s.source&&
    t.seqNum>0n&&t.memo.type==='memoNone'&&t.operations.length===1&&t.ext.type==='sorobanData','SOURCE_OPERATION');
  const txHash=hash(Buffer.concat([Buffer.from(networkId),Buffer.from([0,0,0,2]),Buffer.from(t.toXDR())]));
  const key=Keypair.fromPublicKey(s.source);
  check(q.txHash===hex(txHash)&&hex(signature.hint)===hex(key.signatureHint())&&signature.signature.value.length===64&&
    key.verify(txHash,signature.signature.value),'TESTNET_SIGNATURE');
  const op=t.operations[0],pre=t.cond.v2,data=t.ext.sorobanData;
  check(op.sourceAccount===null&&op.body.type==='invokeHostFunction','SINGLE_HOST_CALL');
  check(t.cond.type==='precondV2'&&pre.minSeqNum===null&&pre.minSeqAge===0n&&pre.minSeqLedgerGap===0&&
    pre.extraSigners.length===0&&u32(pre.ledgerBounds?.minLedger)&&u32(pre.ledgerBounds.maxLedger)&&
    pre.ledgerBounds.minLedger<=q.ledger&&q.ledger<pre.ledgerBounds.maxLedger&&
    pre.timeBounds?.minTime===0n&&BigInt(at)<pre.timeBounds.maxTime,'SIGNED_WINDOW');
  check(data.ext.type==='v0'&&u32(t.fee)&&data.resourceFee>=0n&&data.resourceFee<BigInt(t.fee),'FEE_BID');
  const ro=[r.keys.code],rw=[r.keys.round],fp=data.resources.footprint;
  if(s.destination){
    ro.push(r.keys.asset);
    rw.push(r.keys.balance,accountKey(s.ordinal===1?s.source:s.destination));
  }
  check(same(fp.readOnly.map(B).sort(),ro.sort())&&same(fp.readWrite.map(B).sort(),rw.sort()),'FOOTPRINT');
  checkCall(op.body.invokeHostFunctionOp,r,s);
  return t;
}
function nativeEvent(e){
  check(e.type.name==='contract'&&e.ext.type==='v0'&&StrKey.encodeContract(e.contractId.value)===NATIVE&&
    e.body.type==='v0'&&e.body.v0.data.type==='scvI128','NATIVE_EVENT');
  return e.body.v0;
}
function verifyFee(meta,tx,q,s,charged){
  const edits=meta.txChangesBefore;
  check(meta.txChangesAfter.length===0&&edits.length===2&&edits[0].type==='ledgerEntryState'&&
    edits[1].type==='ledgerEntryUpdated','SOURCE_EDITS');
  const [before,after]=[edits[0].state,edits[1].updated].map(e=>{
    check(e.ext.type==='v0'&&e.lastModifiedLedgerSeq===q.ledger&&e.data.type==='account','SOURCE_ENTRY');
    const a=e.data.account,w=a.thresholds.value;
    check(address(xdr.ScAddress.scAddressTypeAccount(a.accountId))===s.source&&w.length===4&&
      w[0]>=Math.max(1,w[1],w[2]),'SOURCE_WEIGHT');
    return a;
  });
  check(before.seqNum+1n===after.seqNum&&after.seqNum===tx.seqNum&&
    before.balance===after.balance&&after.balance>=0n,'SOURCE_SEQUENCE');
  check(meta.events.length===1||meta.events.length===2,'FEE_COUNT');
  let net=0n;
  for(const [i,txEvent] of meta.events.entries()){
    const event=nativeEvent(txEvent.event),[tag,payer]=event.topics,n=to(event.data);
    check(txEvent.stage.name===(i===0?'transactionEventStageBeforeAllTxs':'transactionEventStageAfterAllTxs')&&
      event.topics.length===2&&tag.type==='scvSymbol'&&to(tag)==='fee'&&B(payer)===A(s.source)&&
      (i===0?n>0n&&n<=BigInt(tx.fee):n<0n),'FEE_SOURCE');
    net+=n;
  }
  check(charged>0n&&net===charged,'FEE_CHARGED');
}
function effect(q,r,s,tx){
  const result=readXdr(xdr.TransactionResult,q.resultXdr);
  const meta=readXdr(xdr.TransactionMeta,q.resultMetaXdr);
  check(result.result.type==='txSuccess'&&result.result.results.length===1&&meta.type==='v4'&&
    meta.v4.operations.length===1,'SUCCESS_RESULT');
  const res=result.result.results[0],host=res.tr?.invokeHostFunctionResult,op=meta.v4.operations[0];
  const ret=meta.v4.sorobanMeta?.returnValue,events=op.events;
  check(res.type==='opInner'&&res.tr.type==='invokeHostFunction'&&host.type==='invokeHostFunctionSuccess'&&
    ret&&Array.isArray(events)&&events.length===(s.destination?1:0),'RETURN_AND_EVENTS');
  const preimage=new xdr.InvokeHostFunctionSuccessPreImage({returnValue:ret,events});
  check(H(preimage.toXDR())===hex(host.success),'RESULT_COMMITMENT');
  if(Object.hasOwn(q,'returnValue'))check(q.returnValue===B(ret),'RETURN_PROJECTION');
  if(Object.hasOwn(q,'events')){
    exact(q.events,['transactionEventsXdr','contractEventsXdr'],'EVENTS_FIELDS');
    check(same(q.events.contractEventsXdr,[events.map(B)])&&same(q.events.transactionEventsXdr,meta.v4.events.map(B)),'EVENTS_PROJECTION');
  }
  if(Object.hasOwn(q,'diagnosticEventsXdr')){
    check(same(q.diagnosticEventsXdr,meta.v4.diagnosticEvents.map(B)),'DIAGNOSTIC_PROJECTION');
  }
  if(s.ordinal===0)check(B(ret)===A(r.round),'DEPLOY_RETURN');
  else if(s.vote){
    check(ret.type==='scvVec'&&ret.vec.length===1&&ret.vec[0].type==='scvSymbol'&&
      same(to(ret),s.state.decision),'VOTE_OUTCOME');
  }else{
    const event=nativeEvent(events[0]),[tag,from,dest,denomination]=event.topics;
    check(ret.type==='scvU64'&&to(ret)===s.amount&&event.topics.length===4&&
      tag.type==='scvSymbol'&&to(tag)==='transfer'&&B(from)===A(s.ordinal===1?s.source:r.round)&&
      B(dest)===A(s.destination)&&denomination.type==='scvString'&&to(denomination)==='native'&&
      to(event.data)===s.amount,'NATIVE_TRANSFER');
  }
  verifyFee(meta.v4,tx,q,s,result.feeCharged);
  return {edits:op.changes,charged:result.feeCharged};
}

function contractData(data,id,key){
  const d=data.contractData;
  check(data.type==='contractData'&&d.ext.type==='v0'&&d.durability.name==='persistent'&&
    address(d.contract)===id&&B(d.key)===B(key),'CONTRACT_DATA');
  return d.val;
}
function balance(entry,r){
  const val=contractData(entry.data,NATIVE,r.keys.balanceKey);
  fields(val,{amount:'scvI128',authorized:'scvBool',clawback:'scvBool'});
  const x=to(val);
  check(x.authorized===true&&x.clawback===false&&x.amount>=0n,'BALANCE');
  return x.amount;
}
function instance(entry,r,s){
  const sc=contractData(entry.data,r.round,xdr.ScVal.scvLedgerKeyContractInstance());
  check(sc.type==='scvContractInstance'&&sc.instance.executable.type==='contractExecutableWasm'&&
    hex(sc.instance.executable.wasmHash)===WASM,'INSTANCE_WASM');
  const entries=sc.instance.storage;
  const expected=['Bonus','Policy','Pool','State'];
  check(entries.length===4&&entries.every(({key},i)=>key.type==='scvVec'&&key.vec.length===1&&
    key.vec[0].type==='scvSymbol'&&to(key.vec[0])===expected[i]),'STORAGE_KEYS');
  const [bonus,policy,pool,state]=entries.map(e=>e.val);
  check(policy.type==='scvMap'&&H(policy.toXDR())===r.digest&&pool.type==='scvU64'&&to(pool)===r.pool&&
    bonus.type==='scvVec'&&bonus.vec.length===3&&bonus.vec.every((v,i)=>v.type==='scvU64'&&to(v)===r.bonus[i]),'STORAGE_POLICY');
  fields(state,stateTypes);
  const decision=state.map.find(x=>to(x.key)==='decision').val;
  check(decision.vec.length===1&&decision.vec[0].type==='scvSymbol','DECISION_TYPE');
  const actual=to(state);
  for(const [k,v] of Object.entries(s.state)){
    check(same(typeof actual[k]==='bigint'?String(actual[k]):actual[k],v),'STAGE_STATE');
  }
  const {remaining}=accounting({policy:r.p,state:actual,bonuses:r.bonus,pool:r.pool,ledger:entry.lastModifiedLedgerSeq});
  return {instanceHash:H(entry.data.toXDR()),remaining};
}
function writes(edits,r,s,ledger,last){
  check(edits.length>0&&edits.length<=24,'EDIT_COUNT');
  const ttl=new Set(['round','asset','code','balance'].map(k=>H(Buffer.from(r.keys[k],'base64'))));
  const changes=new Map();
  for(const edit of edits){
    const prior=edit.type==='ledgerEntryState',created=edit.type==='ledgerEntryCreated';
    check(prior||created||edit.type==='ledgerEntryUpdated','EDIT_KIND');
    const entry=prior?edit.state:created?edit.created:edit.updated;
    check(entry.ext.type==='v0'&&u32(entry.lastModifiedLedgerSeq)&&
      (prior?entry.lastModifiedLedgerSeq<=ledger:entry.lastModifiedLedgerSeq===ledger),'EDIT_LEDGER');
    const d=entry.data;
    let key;
    if(d.type==='ttl'){
      key=hex(d.ttl.keyHash);
      check(ttl.has(key)&&d.ttl.liveUntilLedgerSeq>=ledger,'TTL_EDIT');
    }else if(d.type==='account'){
      const owner=address(xdr.ScAddress.scAddressTypeAccount(d.account.accountId));
      check(s.destination&&owner===(s.ordinal===1?s.source:s.destination),'TRANSFER_ACCOUNT');
      key='account';
    }else{
      check(d.type==='contractData','EDIT_ENTRY');
      const id=address(d.contractData.contract);
      check(id===r.round||id===NATIVE,'EDIT_CONTRACT');
      key=id===r.round?'round':'balance';
    }
    const pair=changes.get(key)??{};
    check(!pair.after&&(prior||created?!pair.before:!!pair.before),'EDIT_ORDER');
    pair[prior?'before':'after']=entry;
    changes.set(key,pair);
  }
  for(const [key,pair] of changes){
    check(pair.after&&(!ttl.has(key)||!pair.before||
      pair.after.data.ttl.liveUntilLedgerSeq>=pair.before.data.ttl.liveUntilLedgerSeq),'EDIT_AFTER');
  }
  const round=changes.get('round');
  check(round?.after&&(last?round.before?.lastModifiedLedgerSeq===last.ledger&&
    H(round.before.data.toXDR())===last.instanceHash:!round.before),'INSTANCE_CHAIN');
  const next=instance(round.after,r,s);
  const acct=changes.get('account'),bal=changes.get('balance');
  if(!s.destination)check(!acct&&!bal,'UNEXPECTED_TRANSFER');
  else{
    const fund=s.ordinal===1;
    check(acct?.before&&acct.after&&bal?.after&&(fund||bal.before),'TRANSFER_ENTRIES');
    const a=acct.before.data.account,b=acct.after.data.account;
    const old=bal.before?balance(bal.before,r):0n,now=balance(bal.after,r);
    check(a.balance>=0n&&b.balance>=0n&&b.balance-a.balance===(fund?-s.amount:s.amount)&&
      old===last.remaining&&now===next.remaining&&now-old===(fund?s.amount:-s.amount),'TRANSFER_BALANCES');
  }
  return next;
}

function verifyReceiptPrefix(input){
  let ordinal=-1;
  try{
    exact(input,['plan','round','rawReceipts'],'INPUT');
    const {plan,round,rawReceipts}=input;
    check(Array.isArray(rawReceipts)&&rawReceipts.length>=1&&rawReceipts.length<=7&&
      Reflect.ownKeys(rawReceipts).length===rawReceipts.length+1,'PREFIX_LENGTH');
    const r=terms(plan,round),seen=new Set(),sequences=new Map(),stages=[];
    let last=null,total=0n;
    for(let i=0;i<rawReceipts.length;i++){
      ordinal=i;
      const raw=Object.getOwnPropertyDescriptor(rawReceipts,String(i))?.value;
      check(typeof raw==='string'&&raw.length>0&&raw.length<=limit,'RAW_RECEIPT');
      const s=r.rows[i],q=parseReceipt(raw),at=timestamp(q.createdAt);
      check(timestamp(q.oldestLedgerCloseTime)<=at&&timestamp(q.latestLedgerCloseTime)>=at&&
        q.ledger>=r.planningLedger&&(s.after===null||q.ledger>s.after)&&
        (s.through===null||q.ledger<=s.through),'LEDGER_WINDOW');
      if(last)check(q.ledger>last.ledger?at>last.at:
        q.ledger===last.ledger&&q.applicationOrder>last.order&&at===last.at,'CHRONOLOGY');
      const tx=envelope(q,r,s,at);
      check(!seen.has(q.txHash)&&tx.seqNum>(sequences.get(s.source)??0n),'DUPLICATE_OR_SEQUENCE');
      seen.add(q.txHash);sequences.set(s.source,tx.seqNum);
      const {edits,charged}=effect(q,r,s,tx);
      last={ledger:q.ledger,at,order:q.applicationOrder,...writes(edits,r,s,q.ledger,last)};
      total+=charged;
      stages.push({ordinal:i,stage:s.stage,method:s.method,index:s.index,source:s.source,
        destination:s.destination,amountStroops:String(s.amount),feeChargedStroops:String(charged),
        txHash:q.txHash,ledger:q.ledger,applicationOrder:q.applicationOrder,
        closedAtUtc:new Date(at*1000).toISOString(),rawSha256:H(raw)});
    }
    return freeze({schema:'roundclose/organizer-receipt-prefix/v1',
      scope:'Offline replay of supplied Testnet receipts. Source signatures cover transaction bodies. Results, fees and ledger times come from the supplied records. Ledger inclusion and current state remain unverified.',
      network:'Stellar Testnet',round,policyDigest:r.digest,reviewSha256:plan.reviewSha256,
      count:stages.length,stages,totalFeeStroops:String(total),offlineOnly:true,
      ACTUAL_ENABLED:false,transportEnabled:false,receiptProvenanceVerified:false,ledgerEntryInclusionProven:false,
      liveStateVerified:false,currentEligibilityVerified:false,currentAuthority:false,ownershipVerified:false,
      paymentAuthority:false,mayAdvance:false,mayPrepare:false,mayQuote:false,maySimulate:false,
      maySign:false,maySend:false,mayDeploy:false,mayFund:false});
  }catch(error){
    // Do not propagate decoder messages, uploaded fields, identities or wire data.
    const code=error instanceof Hold?error.message:'MALFORMED_OR_UNSUPPORTED';
    throw Error('Receipt review stopped'+(ordinal===-1?'':' at step '+(ordinal+1))+' ('+code+').');
  }
}
module.exports=Object.freeze({verifyReceiptPrefix});
