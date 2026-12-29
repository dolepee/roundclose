'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const {Address,StrKey,hash,scValToNative:to,xdr:X}=require('@stellar/stellar-sdk');
const {verifyReceiptPrefix}=require('../app/organizer-round-receipts.cjs');
const {reviewPlan}=require('../app/organizer-round-intake.cjs');
const {keys}=require('../app/public-native-round-readonly.cjs');
const {fixture}=require('./rejection-receipts-fixture.cjs');

// All fault injection below acts on purpose-built fictional records only.
const full=fixture(),residual=fixture('reject-residual');
const replay=({plan,round,rawReceipts})=>verifyReceiptPrefix({plan,round,rawReceipts});
const refuses=(x,reason)=>a.throws(()=>replay(x),reason?new RegExp('\\('+reason+'\\)'):/Receipt review stopped/);
const encode=v=>v.toXDR('base64'),decode=(T,s)=>T.fromXDR(s,'base64');
const S=X.ScVal,addr=id=>new Address(id).toScVal();
const replayFlags=['ACTUAL_ENABLED','transportEnabled','receiptProvenanceVerified','ledgerEntryInclusionProven',
  'liveStateVerified','currentEligibilityVerified','currentAuthority','ownershipVerified','paymentAuthority',
  'mayAdvance','mayPrepare','mayQuote','maySimulate','maySign','maySend','mayDeploy','mayFund'];
function altered(x,i,edit){
  const raws=x.rawReceipts.slice(0,i+1),rpc=JSON.parse(raws[i]);
  edit(rpc.result);raws[i]=JSON.stringify(rpc);
  return {...x,rawReceipts:raws};
}
function metadata(x,i,edit,commit=false){
  return altered(x,i,q=>{
    const meta=decode(X.TransactionMeta,q.resultMetaXdr),v=meta.v4,op=v.operations[0];
    edit(op,v);
    if(commit){
      const result=decode(X.TransactionResult,q.resultXdr);
      const digest=hash(new X.InvokeHostFunctionSuccessPreImage({events:op.events,returnValue:v.sorobanMeta.returnValue}).toXDR());
      result.result.results[0].tr.invokeHostFunctionResult=X.InvokeHostFunctionResult.invokeHostFunctionSuccess(digest);
      q.resultXdr=encode(result);
    }
    q.resultMetaXdr=encode(meta);
  });
}
function state(op,name,prior=false){
  const instance=prior?op.changes[0].state:op.changes[1].updated;
  return instance.data.contractData.val.instance.storage[3].val.map.find(x=>to(x.key)===name);
}

for(const x of [full,residual]){
  test('synthetic '+x.plan.path+' replays every prefix with distinct instance and native write ledgers',()=>{
    const ledger=[null,1400,1500,1600,1600,1600,...(x===full?[2300,3200,3200]:[3200,3201])];
    for(let n=1;n<=x.rawReceipts.length;n++){
      const prefix=replay({...x,rawReceipts:x.rawReceipts.slice(0,n)});
      const q=JSON.parse(x.rawReceipts[n-1]).result;
      const op=decode(X.TransactionMeta,q.resultMetaXdr).v4.operations[0];
      const last=op.changes[n===1?0:1];
      a.equal(prefix.instanceHash,Buffer.from(hash((last.created??last.updated).data.toXDR())).toString('hex'));
      a.equal(prefix.balanceModifiedLedger,ledger[n-1]);
      a.equal(prefix.reviewSha256,x.plan.reviewSha256);
      a.equal(prefix.count,n);a.equal(prefix.totalFeeStroops,String(1000*n));
      a.equal(prefix.stages.at(-1).txHash,q.txHash);
      a.equal(prefix.offlineOnly,true);a.ok(Object.isFrozen(prefix.stages.at(-1)));
      for(const k of replayFlags)a.equal(prefix[k],false,k);
      a.doesNotMatch(JSON.stringify(prefix),/envelopeXdr|rawReceipts|resultMetaXdr|signatureHint/);
    }
  });
}
test('both rejection modes pay only the two clear recipients and preserve the fixed sponsor residual',()=>{
  for(const x of [full,residual]){
    const p=x.plan.policy,{stages}=replay(x);
    a.deepEqual(stages.map(s=>[s.method,s.index,s.destination,s.amountStroops]),[
      ['deploy',null,null,'0'],['fund',null,x.round,'9000000'],['claim_base',0,p.recipients[0],'4000000'],
      ['claim_base',2,p.recipients[2],'2000000'],['reject',0,null,'0'],['reject',1,null,'0'],
      ...(x===full?[['claim_tranche',0,p.recipients[0],'1000000']]:[]),
      ['claim_tranche',2,p.recipients[2],'2000000'],
      x===full?['close',null,null,'0']:['close',null,p.sponsor,'1000000']]);
    a.deepEqual(stages.slice(4,6).map(s=>s.source),p.reviewers.slice(0,2));
    a.ok(stages.every(s=>s.destination!==p.recipients[1]));
    a.equal(stages.at(-1).source,p.reviewers[0]);
    a.equal(stages.at(-1).ledger,p.claim_end+1);
    a.equal(stages[5].ledger,p.decision_end);
    a.equal(stages.at(-2).ledger,p.claim_end);
  }
});
test('both bases and each bonus bind the reviewed direct or relay payer independently',()=>{
  for(const m0 of ['recipient','reviewer-a-relay'])for(const m2 of ['recipient','reviewer-a-relay']){
    const x=fixture('reject-all',[m0,m2]),p=x.plan.policy;
    for(const s of replay(x).stages.filter(s=>s.method.startsWith('claim_'))){
      const mode=s.index===0?m0:m2;
      a.equal(s.destination,p.recipients[s.index]);
      a.equal(s.source,mode==='recipient'?s.destination:p.reviewers[0]);
    }
  }
  const plan=reviewPlan({...full.inputs,claimModes:['recipient','recipient']});
  refuses({...full,plan},'SOURCE_OPERATION');
});
test('receipt data cannot select a new plan, policy, round, path or longer prefix',()=>{
  refuses({...full,plan:Object.freeze({...full.plan})},'PLAN_BINDING');
  refuses({...full,round:residual.round},'FOOTPRINT');
  refuses({...full,plan:reviewPlan({...full.inputs,path:'reject-residual'})},'PREFIX_LENGTH');
  refuses({...residual,plan:reviewPlan({...residual.inputs,path:'reject-all'})},'SOURCE_OPERATION');
  const {path,...approvalInputs}=full.inputs;
  refuses({...full,plan:reviewPlan(approvalInputs),rawReceipts:full.rawReceipts.slice(0,4)},'SOURCE_OPERATION');
  for(const rawReceipts of [[],[...full.rawReceipts,full.rawReceipts[8]],
    full.rawReceipts.filter((_,i)=>i!==3),[...full.rawReceipts.slice(0,6),full.rawReceipts[5]]]){
    refuses({...full,rawReceipts});
  }
});
test('even signed fixture calls must match the exact contract, authorization and arguments',()=>{
  for(const [fault,reason] of [['salt','ROUND_ID'],['wasm','DEPLOYMENT'],['fund-auth','FUND_TRANSFER'],['vote-method','ROUND_METHOD'],
    ['vote-arg','VOTE_ARGUMENT'],['vote-auth','SOURCE_AUTH'],['claim-auth','PERMISSIONLESS_CALL'],
    ['claim-index','CLAIM_INDEX'],['zero-footprint','FOOTPRINT']]){
    refuses(fixture('reject-all',undefined,fault),reason);
  }
});
test('the original signature, hash, canonical wire and successful result remain mandatory',()=>{
  refuses(altered(full,6,q=>{
    const tx=decode(X.TransactionEnvelope,q.envelopeXdr);
    tx.v1.signatures[0].signature.value[0]^=1;q.envelopeXdr=encode(tx);
  }),'TESTNET_SIGNATURE');
  refuses(altered(full,4,q=>q.txHash='00'.repeat(32)),'TESTNET_SIGNATURE');
  refuses(altered(full,2,q=>q.envelopeXdr+='\n'),'NONCANONICAL_XDR');
  refuses(altered(full,0,q=>q.status='FAILED'),'SUCCESS_BOUNDS');
  refuses(altered(full,2,q=>q.feeBump=true),'SUCCESS_BOUNDS');
  refuses(altered(full,7,q=>q.returnValue=encode(S.scvU64(1000000n))),'RETURN_PROJECTION');
});
test('vote/claim include their cutoffs, close must be later, and signed windows remain binding',()=>{
  for(const [i,ledger,code] of [[5,2201,'LEDGER_WINDOW'],[7,3201,'LEDGER_WINDOW'],
    [8,3200,'LEDGER_WINDOW'],[6,2410,'SIGNED_WINDOW'],[6,2200,'CHRONOLOGY']]){
    refuses(altered(full,i,q=>q.latestLedger=q.oldestLedger=q.ledger=ledger),code);
  }
});
test('votes must return Pending then Rejected with no transfer, including under a recomputed commitment',()=>{
  for(const i of [4,5]){
    const change=(_,meta)=>meta.sorobanMeta.returnValue=S.scvVec([S.scvSymbol(i===4?'Rejected':'Approved')]);
    refuses(metadata(full,i,change),'RESULT_COMMITMENT');
    refuses(metadata(full,i,change,true),'VOTE_OUTCOME');
    refuses(metadata(full,i,op=>op.events.push(transfer(full,2)),true),'RETURN_AND_EVENTS');
  }
});
function transfer(x,i){
  return decode(X.TransactionMeta,JSON.parse(x.rawReceipts[i]).result.resultMetaXdr).v4.operations[0].events[0];
}
test('an exact native transfer and committed result bind the fixed payee, amount and asset',()=>{
  for(const [x,i] of [[full,6],[full,7],[residual,7]]){
    const wrong=addr(x.plan.policy.recipients[1]);
    for(const edit of [e=>e.body.v0.topics[2]=wrong,e=>e.body.v0.topics[1]=wrong,
      e=>e.body.v0.data.i128.lo+=1n,e=>e.body.v0.topics[3]=S.scvString('other')]){
      refuses(metadata(x,i,op=>edit(op.events[0]),true),'NATIVE_TRANSFER');
    }
    refuses(metadata(x,i,op=>op.events[0].contractId=new X.ContractId(StrKey.decodeContract(x.round)),true),'NATIVE_EVENT');
  }
});
test('fully paid close requires u64 zero, no asset or balance edits and no transfer',()=>{
  refuses(metadata(full,8,(_,m)=>m.sorobanMeta.returnValue=S.scvU64(1n),true),'ZERO_CLOSE_RETURN');
  refuses(metadata(full,8,op=>op.events.push(transfer(full,7)),true),'RETURN_AND_EVENTS');
  refuses(metadata(full,8,op=>{
    const prev=decode(X.TransactionMeta,JSON.parse(full.rawReceipts[7]).result.resultMetaXdr);
    const bal=prev.v4.operations[0].changes[3].updated;
    op.changes.push(X.LedgerEntryChange.ledgerEntryState(bal),
      X.LedgerEntryChange.ledgerEntryUpdated(new X.LedgerEntry({...bal,lastModifiedLedgerSeq:3201})));
  }),'UNEXPECTED_TRANSFER');
  for(const key of ['asset','balance']){
    const keyHash=hash(Buffer.from(keys(full.round)[key],'base64'));
    const data=X.LedgerEntryData.ttl(new X.TtlEntry({keyHash,liveUntilLedgerSeq:100000}));
    refuses(metadata(full,8,op=>op.changes.push(X.LedgerEntryChange.ledgerEntryCreated(
      new X.LedgerEntry({data,ext:X.LedgerEntryExt.v0(),lastModifiedLedgerSeq:3201})))),'TTL_EDIT');
  }
});
test('fee payer edits, actual charged fee and beneficiary account changes are reconciled separately',()=>{
  refuses(metadata(full,7,(_,m)=>m.events[0].event.body.v0.data.i128.lo++),'FEE_CHARGED');
  refuses(metadata(full,7,(_,m)=>m.events[0].event.body.v0.topics[1]=addr(full.plan.policy.sponsor)),'FEE_SOURCE');
  refuses(metadata(full,7,(_,m)=>m.txChangesBefore[1].updated.data.account.seqNum++),'SOURCE_SEQUENCE');
  refuses(metadata(full,7,op=>op.changes[5].updated.data.account.balance++),'TRANSFER_BALANCES');
  refuses(metadata(full,7,op=>op.changes[5].updated.data.account.seqNum++),'TRANSFER_ACCOUNT_STATE');
  refuses(metadata(full,7,op=>{
    op.changes[4].state.data.account.balance++;op.changes[5].updated.data.account.balance++;
  }),'TRANSFER_ACCOUNT_STATE');
  refuses(metadata(full,7,op=>op.changes[2].state.lastModifiedLedgerSeq--),'BALANCE_CHAIN');
  refuses(metadata(full,7,op=>op.changes[3].updated.data.contractData.val.map[0].val.i128.lo++),'TRANSFER_BALANCES');
});
test('ordered round state, rejection masks, saved cap bonuses and paid totals must match at every step',()=>{
  for(const [x,i,key,v] of [[full,4,'approvals',S.scvU32(1)],[full,5,'rejections',S.scvU32(1)],
    [full,5,'base_paid',S.scvU32(1)],[full,6,'tranche_paid',S.scvU32(2)],
    [residual,7,'total_refunded',S.scvU64(0n)],[full,8,'total_paid',S.scvU64(8000000n)],
    [full,8,'closed',S.scvBool(false)]]){
    refuses(metadata(x,i,op=>state(op,key).val=v),'STAGE_STATE');
  }
  refuses(metadata(full,5,op=>state(op,'base_paid',true).val=S.scvU32(1)),'INSTANCE_CHAIN');
  refuses(metadata(full,4,op=>{
    op.changes[1].updated.data.contractData.val.instance.storage[0].val.vec.reverse();
  }),'STORAGE_POLICY');
});
