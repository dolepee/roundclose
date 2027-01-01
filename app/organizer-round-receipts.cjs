'use strict';

// Read signed Testnet envelopes and their supplied result records. Never construct,
// relay, persist or return envelopes. A valid source signature covers the envelope
// body, not the RPC result, inclusion, fees, ledger number or close time.
const {xdr,Address,Networks,StrKey,Keypair,hash,scValToNative:to}=require('@stellar/stellar-sdk');
const {strictJson,keys}=require('./public-native-round-readonly.cjs');
const {canonicalPolicy,NATIVE}=require('./organizer-policy-artifact.cjs');
const {deterministicRejectedBonus}=require('./operator-model.cjs');
const {accounting}=require('./round-accounting.cjs');
const {isReviewedPlan}=require('./organizer-round-intake.cjs');
const {canEnd,closeAt}=require('./round-deadline.cjs');
const WASM='23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2';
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
  const reject=plan.schema==='roundclose/organizer-round-intake/v2';
  check(Object.isFrozen(plan)&&(reject?
    isReviewedPlan(plan)&&['reject-all','reject-residual'].includes(plan.path):
    plan.schema==='roundclose/organizer-round-intake/v1'&&!Object.hasOwn(plan,'path'))&&
    plan.network==='Stellar Testnet'&&plan.networkPassphrase===Networks.TESTNET&&
    plan.offlineOnly===true&&plan.maySend===false&&plan.maySign===false&&
    H(JSON.stringify(body))===reviewSha256,'PLAN_BINDING');
  const p=canonicalPolicy(plan.policy),pool=p.baseline.reduce((n,v)=>n+BigInt(v),0n);
  const bonus=deterministicRejectedBonus(p.baseline.map(BigInt),1,BigInt(p.recipient_cap));
  const all=reject&&plan.path==='reject-all';
  const refund=reject?(all?0n:bonus[0]):BigInt(p.baseline[2]);
  check(StrKey.isValidContract(round)&&StrKey.encodeContract(StrKey.decodeContract(round))===round&&
    round!==NATIVE&&p.asset===NATIVE&&p.recipients.length===3&&p.dispute===1&&pool<=(1n<<63n)-1n&&
    plan.poolStroops===String(pool)&&plan.capStroops===p.recipient_cap&&
    plan.decisionThrough===p.decision_end&&plan.claimThrough===p.claim_end&&
    Object.is(plan.unclaimedIndex,reject?(all?null:0):2)&&plan.conditionalRefundStroops===String(refund)&&
    (!reject||(bonus[0]>0n&&bonus[2]>0n))&&u32(plan.planningLedger)&&plan.planningLedger<p.decision_end&&
    /^[a-f0-9]{64}$/.test(plan.policyDigest),'PLAN_SCOPE');

  // The order is part of the selected route. Derive the expected call and the
  // exact running bit masks independently of both stage text and receipt state.
  const ballot=reject?'reject':'approve';
  const order=[['deploy','deploy',null],['fund','fund',null],['clear','claim_base',0]];
  if(reject)order.push(['clear-3','claim_base',2]);
  order.push(['reviewer-a',ballot,0],['reviewer-b',ballot,1]);
  if(all)order.push(['bonus-1','claim_tranche',0]);
  order.push(reject?['bonus-3','claim_tranche',2]:['held','claim_tranche',1]);
  order.push(['close-after-claim-cutoff','close',null]);
  const modes=plan.claimModes;
  check(Array.isArray(modes)&&modes.length===2&&[0,1].every(i=>['reviewer-a-relay','recipient'].includes(modes[i]))&&
    Array.isArray(plan.stages)&&plan.stages.length===order.length,'PLAN_ROLES');
  let votes=0,basePaid=0,tranchePaid=0,paid=0n;
  const rows=order.map(([stage,method,index],i)=>{
    const base=method==='claim_base',claim=base||method==='claim_tranche',vote=method===ballot;
    const close=method==='close',fund=method==='fund';
    const mode=claim?modes[index===0?0:1]:null;
    const source=i<2?p.sponsor:vote?p.reviewers[index]:
      mode==='recipient'?p.recipients[index]:p.reviewers[0];
    const destination=claim?p.recipients[index]:close&&refund>0n?p.sponsor:fund?round:null;
    const amount=fund?pool:claim?(base||!reject?BigInt(p.baseline[index]):bonus[index]):close?refund:0n;
    const through=close?null:claim?p.claim_end:i===0?p.decision_end-1:p.decision_end;
    const after=close?p.claim_end:null,s=plan.stages[i];
    check(s.ordinal===i&&s.stage===stage&&s.method===method&&Object.is(s.index,index)&&
      s.actor===source&&s.feePayer===source&&s.destination===(fund?null:destination)&&
      s.asset===NATIVE&&s.amountStroops===String(amount)&&s.allowed.after===after&&
      s.allowed.through===through,'PLAN_STAGE');
    if(reject){
      const role=i<2?'sponsor':vote?'reviewer':claim?mode:'reviewer-a-close';
      const auth=i===0?'source-create-v2':fund?'sponsor-and-native-transfer':vote?'reviewer-only':'none';
      const kind=fund?'future-round':claim?'recipient':destination?'sponsor':'none';
      const args=i===0?[{type:'policy',value:plan.policyDigest}]:vote?[{type:'address',value:source}]:
        claim?[{type:'u32',value:index}]:[];
      check(s.role===role&&s.authorization===auth&&s.destinationKind===kind&&same(s.argumentList,args),'PLAN_CALL');
    }
    if(vote)votes|=1<<index;
    if(claim){
      if(base)basePaid|=1<<index;
      else tranchePaid|=1<<index;
      paid+=amount;
    }
    if(close)check(pool-paid===refund,'RESIDUAL');
    const state={approvals:reject?0:votes,base_paid:basePaid,closed:close,
      decision:[votes===3?(reject?'Rejected':'Approved'):'Pending'],funded:i>0,rejections:reject?votes:0,
      total_paid:String(paid),total_refunded:close?String(refund):'0',tranche_expired:false,tranche_paid:tranchePaid};
    return {ordinal:i,stage,method,index,source,destination,amount,claim,vote,through,after,state};
  });
  return {p,pool,round,keys:keys(round),rows,bonus,reject,digest:plan.policyDigest,planningLedger:plan.planningLedger};
}
// A shortened history has exactly one terminal close, never fabricated
// successful ballots or claims. Re-derive the residual from the validated
// prefix independently of the transfer records and the proposed close.
function deadlineStep(plan,r,ordinal){
  const step=closeAt(plan,ordinal),prior=r.rows[ordinal-1].state;
  const amount=r.pool-BigInt(prior.total_paid)-BigInt(prior.total_refunded);
  const expired=prior.decision[0]==='Pending',destination=amount>0n?r.p.sponsor:null;
  check(prior.funded&&!prior.closed&&prior.total_refunded==='0'&&amount>=0n&&
    step.actor===r.p.reviewers[0]&&step.destination===destination&&step.amountStroops===String(amount),'RESIDUAL');
  const state={...prior,closed:true,decision:expired?['Expired']:prior.decision,
    tranche_expired:expired,total_refunded:String(amount)};
  return {...r.rows.at(-1),ordinal,amount,destination,state};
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
  if(s.claim||s.method==='close'){check(auth.length===0,'PERMISSIONLESS_CALL');return;}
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

function envelope(q,r,s,at,decoded){
  const e=decoded??readXdr(xdr.TransactionEnvelope,q.envelopeXdr);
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
  }else if(s.method==='close'&&s.amount===0n){
    // send(0) is a no-op in the contract. Only the instance changes.
    check(s.destination===null&&ret.type==='scvU64'&&to(ret)===0n,'ZERO_CLOSE_RETURN');
  }else{
    const event=nativeEvent(events[0]),[tag,from,dest,denomination]=event.topics;
    check(ret.type==='scvU64'&&to(ret)===s.amount&&event.topics.length===4&&
      tag.type==='scvSymbol'&&to(tag)==='transfer'&&B(from)===A(s.ordinal===1?s.source:r.round)&&
      B(dest)===A(s.destination)&&denomination.type==='scvString'&&to(denomination)==='native'&&
      to(event.data)===s.amount,'NATIVE_TRANSFER');
  }
  verifyFee(meta.v4,tx,q,s,result.feeCharged);
  return {edits:op.changes,charged:result.feeCharged,sourceEntry:meta.v4.txChangesBefore[1].updated};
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
function writes(edits,r,s,ledger,last,sourceEntry){
  check(edits.length>0&&edits.length<=24,'EDIT_COUNT');
  const footprint=s.destination?['round','asset','code','balance']:['round','code'];
  const ttl=new Set(footprint.map(k=>H(Buffer.from(r.keys[k],'base64'))));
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
    // Native transfers only change the account balance. For a direct claim
    // (or funding) the same account already incurred the fee and sequence edit.
    check(B(new xdr.AccountEntry({...a,balance:b.balance}))===B(b)&&
      (!(fund||s.source===s.destination)||B(acct.before)===B(sourceEntry)),'TRANSFER_ACCOUNT_STATE');
    const old=bal.before?balance(bal.before,r):0n,now=balance(bal.after,r);
    if(!fund)check(bal.before.lastModifiedLedgerSeq===last.balanceModifiedLedger,'BALANCE_CHAIN');
    check(a.balance>=0n&&b.balance>=0n&&b.balance-a.balance===(fund?-s.amount:s.amount)&&
      old===last.remaining&&now===next.remaining&&now-old===(fund?s.amount:-s.amount),'TRANSFER_BALANCES');
  }
  return {...next,balanceModifiedLedger:bal?ledger:last?.balanceModifiedLedger??null};
}

// A v3 file has no prescribed ballots or claim order. Decode the method as
// a candidate selector only. The existing checks below still verify the entire
// signed call, source, authorization, results, account edits and storage chain.
const independentProofs=new WeakSet();
// These values are derived only after successful full replay. Keep them off
// the public v1 export so an older proof reproduces byte-for-byte.
const fixedWrites=new WeakMap();
function independentTerms(plan,round){
  // The independent constructor is bundled only for the round workflow.
  const rules=require('./round-independent.cjs');
  check(rules.isIndependent(plan)&&plan.wasmHash===WASM&&plan.networkPassphrase===Networks.TESTNET&&
    plan.offlineOnly===true&&plan.maySign===false&&plan.maySend===false,'PLAN_BINDING');
  const p=canonicalPolicy(plan.policy);
  const bonus=deterministicRejectedBonus(p.baseline.map(BigInt),1,BigInt(p.recipient_cap));
  check(StrKey.isValidContract(round)&&StrKey.encodeContract(StrKey.decodeContract(round))===round&&
    round!==NATIVE&&p.asset===NATIVE&&same(bonus.map(String),plan.bonusStroops),'PLAN_SCOPE');
  return {rules,p,pool:BigInt(plan.poolStroops),round,keys:keys(round),bonus,digest:plan.policyDigest,
    planningLedger:plan.planningLedger,state:rules.initialState(),history:[]};
}
function independentStep(plan,r,ordinal,q,decoded){
  const host=decoded.v1.tx.operations[0].body.invokeHostFunctionOp.hostFunction;
  const candidates=r.rules.choices(plan,r.state,ordinal,q.ledger);
  // Multiple committee members can submit the same method and arguments.
  // The verified source, never a handoff label, distinguishes the fee payer.
  const source=decoded.v1.tx.sourceAccount;
  const caller=r.rules.isCommittee(plan)?StrKey.encodeEd25519PublicKey(source.ed25519.value):null;
  const selected=candidates.find(s=>{
    if(caller!==null&&s.actor!==caller)return false;
    if(s.method==='deploy')return host.type==='hostFunctionTypeCreateContractV2';
    if(host.type!=='hostFunctionTypeInvokeContract')return false;
    const inv=host.invokeContract;
    if(hex(inv.functionName.bytes)!==hex(Buffer.from(s.method)))return false;
    if(s.method==='claim_base'||s.method==='claim_tranche'){
      return inv.args.length===1&&inv.args[0].type==='scvU32'&&to(inv.args[0])===s.index;
    }
    return true;
  });
  check(selected,'INELIGIBLE_ACTION');
  const state=r.rules.transition(plan,r.state,ordinal,selected,q.ledger);
  const {stage,method,index,actor,allowed,amountStroops}=selected;
  return {ordinal,stage,method,index,source:actor,destination:method==='fund'?r.round:selected.destination,
    amount:BigInt(amountStroops),claim:method==='claim_base'||method==='claim_tranche',
    vote:method==='approve'||method==='reject',through:allowed.through,after:allowed.after,state,selected};
}
function independentRecord(plan,r,s,q,tx,last){
  const bounds=tx.cond.v2.ledgerBounds,expires=tx.cond.v2.timeBounds.maxTime;
  const maxLedger=Math.min(bounds.minLedger+120,s.through===null?0xffffffff:s.through+(s.method==='deploy'?1:0));
  // maxTime is quote time + 600s. At creation the validated clock may
  // lead the reference ledger close by up to 35s. Inclusion can be fast,
  // so its ledger time is not a substitute for the original local clock.
  // A local pending marker still requires an exact maxTime match.
  check(bounds.minLedger>=plan.planningLedger&&bounds.maxLedger===maxLedger&&
    maxLedger-bounds.minLedger>36&&(s.after===null||bounds.minLedger>s.after)&&
    expires<=8640000000000n&&expires<=BigInt(last.at+600+35),'REVIEW_WINDOW');
  check(tx.ext.sorobanData.resourceFee>0n&&BigInt(tx.fee)===1000n+tx.ext.sorobanData.resourceFee&&
    tx.fee<=(s.ordinal===0?15000000:1000000),'REVIEW_FEE');
  if(s.ordinal===0){
    const create=tx.operations[0].body.invokeHostFunctionOp.hostFunction.createContractV2;
    const saltHex=hex(create.contractIdPreimage.fromAddress.salt);
    r.roundIdentitySha256=r.rules.roundIdentitySha256(plan,saltHex,r.round);
  }
  r.state=s.state;
  r.history.push(s.selected);
  return {actionKey:s.selected.actionKey,sequence:String(tx.seqNum),feeBidStroops:String(tx.fee),
    minLedger:bounds.minLedger,maxLedger:bounds.maxLedger,expiresAtMs:Number(expires)*1000,
    instanceHash:last.instanceHash,balanceModifiedLedger:last.balanceModifiedLedger,
    receiptSha256:H(JSON.stringify([q.envelopeXdr,q.resultXdr,q.resultMetaXdr]))};
}

function verifyReceiptPrefix(input){
  let ordinal=-1;
  try{
    exact(input,['plan','round','rawReceipts'],'INPUT');
    const {plan,round,rawReceipts}=input;
    const committee=plan?.schema==='roundclose/organizer-round-intake/v4';
    const independent=committee||plan?.schema==='roundclose/organizer-round-intake/v3';
    const r=independent?independentTerms(plan,round):terms(plan,round),seen=new Set(),sequences=new Map(),stages=[];
    check(Array.isArray(rawReceipts)&&rawReceipts.length>=1&&rawReceipts.length<=(independent?10:r.rows.length)&&
      Reflect.ownKeys(rawReceipts).length===rawReceipts.length+1,'PREFIX_LENGTH');
    let last=null,total=0n,lastState;
    for(let i=0;i<rawReceipts.length;i++){
      ordinal=i;
      const raw=Object.getOwnPropertyDescriptor(rawReceipts,String(i))?.value;
      check(typeof raw==='string'&&raw.length>0&&raw.length<=limit,'RAW_RECEIPT');
      const q=parseReceipt(raw),at=timestamp(q.createdAt);
      // A planned vote or claim can never be valid after claim_end. In
      // that one final slot require the actual signed no-argument close.
      const deadline=!independent&&i===rawReceipts.length-1&&canEnd(plan,i)&&q.ledger>r.p.claim_end;
      const decoded=independent||deadline?readXdr(xdr.TransactionEnvelope,q.envelopeXdr):null;
      if(deadline){
        const inv=decoded.v1?.tx.operations[0]?.body.invokeHostFunctionOp?.hostFunction.invokeContract;
        check(inv&&hex(inv.functionName.bytes)===hex(Buffer.from('close')),'LEDGER_WINDOW');
      }
      const s=independent?independentStep(plan,r,i,q,decoded):deadline?deadlineStep(plan,r,i):r.rows[i];
      check(timestamp(q.oldestLedgerCloseTime)<=at&&timestamp(q.latestLedgerCloseTime)>=at&&
        q.ledger>=r.planningLedger&&(s.after===null||q.ledger>s.after)&&
        (s.through===null||q.ledger<=s.through),'LEDGER_WINDOW');
      if(last)check(q.ledger>last.ledger?at>last.at:
        q.ledger===last.ledger&&q.applicationOrder>last.order&&at===last.at,'CHRONOLOGY');
      const tx=envelope(q,r,s,at,decoded);
      check(!seen.has(q.txHash)&&tx.seqNum>(sequences.get(s.source)??0n),'DUPLICATE_OR_SEQUENCE');
      seen.add(q.txHash);sequences.set(s.source,tx.seqNum);
      const {edits,charged,sourceEntry}=effect(q,r,s,tx);
      last={ledger:q.ledger,at,order:q.applicationOrder,...writes(edits,r,s,q.ledger,last,sourceEntry)};
      lastState=s.state;
      total+=charged;
      stages.push({ordinal:i,stage:s.stage,method:s.method,index:s.index,source:s.source,
        destination:s.destination,amountStroops:String(s.amount),feeChargedStroops:String(charged),
        txHash:q.txHash,ledger:q.ledger,applicationOrder:q.applicationOrder,
        closedAtUtc:new Date(at*1000).toISOString(),rawSha256:H(raw),
        ...(independent?independentRecord(plan,r,s,q,tx,last):{})});
    }
    const proof={schema:committee?'roundclose/organizer-receipt-prefix/v4':independent?'roundclose/organizer-receipt-prefix/v3':'roundclose/organizer-receipt-prefix/v1',
      scope:'Offline replay of supplied Testnet receipts. Source signatures cover transaction bodies. Results, fees and ledger times come from the supplied records. Ledger inclusion and current state remain unverified.',
      network:'Stellar Testnet',round,policyDigest:r.digest,reviewSha256:plan.reviewSha256,
      ...(r.reject||independent?{instanceHash:last.instanceHash,balanceModifiedLedger:last.balanceModifiedLedger}:{}),
      count:stages.length,stages,totalFeeStroops:String(total),offlineOnly:true,
      ACTUAL_ENABLED:false,transportEnabled:false,receiptProvenanceVerified:false,ledgerEntryInclusionProven:false,
      liveStateVerified:false,currentEligibilityVerified:false,currentAuthority:false,ownershipVerified:false,
      paymentAuthority:false,mayAdvance:false,mayPrepare:false,mayQuote:false,maySimulate:false,
      maySign:false,maySend:false,mayDeploy:false,mayFund:false};
    if(independent){
      proof.roundIdentitySha256=r.roundIdentitySha256;
      proof.historySha256=r.rules.historySha256(plan,round,proof);
      proof.history=r.history;
      proof.state=r.state;
      proof.remainingStroops=String(last.remaining);
      independentProofs.add(proof);
    }else fixedWrites.set(proof,freeze({instanceHash:last.instanceHash,balanceModifiedLedger:last.balanceModifiedLedger,
      sequences:Object.fromEntries(Array.from(sequences,([id,n])=>[id,String(n)])),
      state:lastState,remainingStroops:String(last.remaining)}));
    return freeze(proof);
  }catch(error){
    // Do not propagate decoder messages, uploaded fields, identities or wire data.
    const code=error instanceof Hold?error.message:'MALFORMED_OR_UNSUPPORTED';
    throw Error('Receipt review stopped'+(ordinal===-1?'':' at step '+(ordinal+1))+' ('+code+').');
  }
}
module.exports=Object.freeze({verifyReceiptPrefix,isIndependentProof:proof=>independentProofs.has(proof),
  fixedWritesFor:proof=>fixedWrites.get(proof)});
