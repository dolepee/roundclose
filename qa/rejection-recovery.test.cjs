'use strict';

// Expired fictional envelopes only. Exercise the actual SDK codec, receipt
// verifier, journal, matcher and controller. The ledger, clock, storage and
// transport are test doubles. No wallet, adapter or network is loaded.
const test=require('node:test');
const a=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {xdr:X,scValToNative:to}=require('@stellar/stellar-sdk');
const {fixture}=require('./rejection-receipts-fixture.cjs');
const {createRecovery}=require('../app/round-recovery.cjs');
const {createWorkflow}=require('../app/round-workflow.cjs');
const {TESTED_WASM}=require('../app/organizer-testnet-identity.cjs');
const tx=require('../app/round-tx.cjs');
const H=b=>createHash('sha256').update(b).digest('hex'),B=v=>v.toXDR('base64');
const meta=r=>X.TransactionMeta.fromXDR(r.resultMetaXdr,'base64').v4;
const at=ledger=>(1600000000+5*ledger)*1000;
const observations=new WeakSet(),isObservation=o=>observations.has(o);
const storage=()=>{
  const values=new Map();
  return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
};
const journal=store=>createRecovery({storage:store,deriveRound:tx.deriveRound,isQuote:tx.isQuote,isObservation});
const refuses=(fn,code)=>a.throws(fn,e=>e.code==='RECOVERY_'+code);

// Assemble from the envelope's resource/auth data. The returned transaction
// hash must reproduce the exact fictional original, including time bounds.
function details(raw){
  const r=JSON.parse(raw).result,t=X.TransactionEnvelope.fromXDR(r.envelopeXdr,'base64').v1.tx;
  const ledger=t.cond.v2.ledgerBounds.minLedger,body=t.ext.sorobanData;
  const result={latestLedger:ledger,transactionData:B(body),minResourceFee:String(body.resourceFee),
    results:[{auth:t.operations[0].body.invokeHostFunctionOp.auth.map(B),xdr:B(meta(r).sorobanMeta.returnValue)}]};
  return {r,ledger,sequence:String(t.seqNum-1n),nowMs:at(ledger),
    simulationRaw:JSON.stringify({jsonrpc:'2.0',id:4,result})};
}
function quote(s,d,offset=0){
  return tx.assemble({plan:s.plan,saltHex:s.saltHex,ordinal:s.completed,feeCapStroops:'1000000',
    ledger:d.ledger,sequence:d.sequence,nowMs:d.nowMs+offset,simulationRaw:d.simulationRaw});
}

// Deliberately derived test observations, not independent chain evidence.
function observed(s,ledger,sequence,overrides={}){
  const n=s.completed,last=s.rawReceipts.map(raw=>JSON.parse(raw).result);
  const d=last.at(-1),x=d&&meta(d).operations[0].changes[n===1?0:1];
  const instance=x&&(x.created??x.updated).data;
  const state=instance?to(instance.contractData.val.instance.storage[3].val):null;
  const remaining=n<2?'0':String(BigInt(s.plan.poolStroops)-state.total_paid-state.total_refunded);
  if(state){state.total_paid=String(state.total_paid);state.total_refunded=String(state.total_refunded);}
  const actor=s.plan.stages[n]?.actor;
  const o=Object.freeze({round:s.round,network:s.plan.networkPassphrase,asset:s.plan.policy.asset,
    wasmHash:TESTED_WASM,protocolVersion:30,completed:n,reviewSha256:s.plan.reviewSha256,
    policyDigest:s.plan.policyDigest,ledger,checkpointLedger:ledger,hash:H('fixture ledger '+ledger),
    closedAtMs:at(ledger),checkedAtMs:at(ledger),state,instanceHash:instance?H(instance.toXDR()):null,
    instanceModifiedLedger:d?.ledger??null,balanceModifiedLedger:last.findLast(row=>meta(row).operations[0].events.length)?.ledger??null,
    remainingStroops:remaining,nativeBalanceStroops:n<2?null:remaining,
    requiredUntil:s.plan.requiredLiveUntil,codeUntil:s.plan.requiredLiveUntil,instanceUntil:s.plan.requiredLiveUntil,
    storageCoverageAtCapture:true,entrySetSha256:H('fixture state '+n),
    accounts:actor?[{id:actor,sequence,masterMeetsThreshold:true,spendableStroops:'50000000',thresholds:[1,0,0,0]}]:[],
    ...overrides});
  observations.add(o);return o;
}
function history(path,modes){
  const data=fixture(path,modes,null,{exactWire:true}),r=journal(storage()),prefixes=[];
  let s=r.save(r.start(data.inputs,data.saltHex));
  for(const [i,raw] of data.rawReceipts.entries()){
    prefixes.push(r.serialize(s));
    const d=details(raw),q=quote(s,d),o=observed(s,d.ledger,d.sequence);
    a.equal(q.txHash,d.r.txHash);a.equal(tx.checkSigned(q,d.r.envelopeXdr),true);
    const held=r.original(s,q,o),sent=r.markSent(held);
    a.equal(sent.pending.ordinal,i);a.equal(sent.pending.txHash,d.r.txHash);
    a.equal(sent.pending.feeStroops,q.feeStroops);
    refuses(()=>r.markSent(held),'STALE');refuses(()=>r.markSent(sent),'UNRESOLVED');
    s=r.append(sent,raw);
    a.equal(s.completed,i+1);a.equal(s.pending,null);
    a.equal(s.proof.stages[i].txHash,d.r.txHash);
    refuses(()=>r.append(sent,raw),'STALE');
  }
  prefixes.push(r.serialize(s));
  return {...data,prefixes};
}
const full=history('reject-all',['reviewer-a-relay','recipient']);
const partial=history('reject-residual',['recipient','reviewer-a-relay']);

function desk(f,i){
  const d=details(f.rawReceipts[i]),store=storage(),r=journal(store);
  const initial=r.save(r.reopen(f.prefixes[i]));
  const io={ledger:d.ledger,attempts:0,lookups:[],status:'NOT_FOUND',interrupt:false,disagree:false,reads:[],estimates:0};
  function controller(records){
    const flow=createWorkflow({tx,records,observation:{isObservation},now:()=>at(io.ledger),monotonic:()=>at(io.ledger),
      lock:(_,fn)=>fn(),enabled:k=>['access','quote','sign','send','lookup','retire','check-state'].includes(k),
      wallet:{
        access:()=> 'match',verify:()=>{},
        sign:(s,q,guard,before)=>{
          guard();before();
          const p=records.load(s.round).pending;
          a.equal(p.sent,false);a.equal(p.txHash,q.txHash);
          if(io.interrupt)throw Error('FIXTURE_INTERRUPTED');
          // Replay only the prebuilt fixture for this step.
          a.equal(q.txHash,d.r.txHash);return d.r.envelopeXdr;
        }
      },
      transport:{
        read:(s,guard,estimate)=>{
          io.reads.push(estimate);
          return observed(s,io.ledger,d.sequence,io.disagree?{instanceHash:H('different instance')}:{});
        },
        simulate:()=>{io.estimates++;return d.simulationRaw;},
        send:(q,wire)=>{
          const p=records.load(f.round).pending;
          a.equal(p.sent,true);a.equal(p.txHash,q.txHash);a.equal(wire,d.r.envelopeXdr);
          io.attempts++;
          throw Error('FIXTURE_RESPONSE_LOST');
        },
        receipt:id=>{
          a.equal(id,d.r.txHash);io.lookups.push(id);
          return io.status==='SUCCESS'?{status:io.status,raw:f.rawReceipts[i]}:{status:io.status};
        }
      }
    });
    flow.select(records.load(f.round),true);
    return flow;
  }
  return {d,r,initial,io,flow:controller(r),restart:()=>controller(journal(store))};
}

test('only a requested estimate can overlap point reads and a rollover never reserves a close or retries',async()=>{
  const {flow,d,io,r,initial}=desk(partial,7);
  await flow.checkState();await flow.access();
  const response=JSON.parse(d.simulationRaw);
  response.result.latestLedger++;d.simulationRaw=JSON.stringify(response);
  await a.rejects(flow.estimate('0.1'),e=>e.code==='SIMULATION'&&e.issue==='ADVANCED');
  a.deepEqual(io.reads,[false,true]);a.equal(io.estimates,1);a.equal(io.attempts,0);
  a.equal(flow.snapshot().quote,null);a.equal(flow.snapshot().identity,null);
  a.equal(r.load(initial.round).pending,null);
  await a.rejects(flow.estimate('0.1'),/ADDRESS_FIRST/);
  a.equal(io.estimates,1);
});
for(const f of [full,partial]){
  test(f.inputs.path+' reopens each exact original through the final receipt, disallowing further dispatch',()=>{
    const r=journal(storage());
    for(const [i,raw] of f.prefixes.entries()){
      const s=r.save(r.reopen(raw));
      a.equal(r.serialize(r.load(f.round)),raw);a.equal(s.completed,i);
      a.equal(s.maySend,false);a.equal(s.retryAllowed,false);
      a.equal(s.routeSha256,JSON.parse(f.prefixes[0]).routeSha256);
      if(i)a.equal(s.proof.stages.at(-1).txHash,JSON.parse(f.rawReceipts[i-1]).result.txHash);
    }
    const final=r.load(f.round),close=final.proof.stages.at(-1);
    a.deepEqual([close.destination,close.amountStroops],f===full?[null,'0']:[f.plan.policy.sponsor,'1000000']);
    a.match(r.guidance(final),/receipts replayed.*final state separately/);
    refuses(()=>r.original(final,null,null),'UNRESOLVED');
    refuses(()=>r.save(r.reopen(f.prefixes.at(-2))),'CONFLICT');
  });
}

for(const [f,i] of [[full,5],[full,6],[full,7],[full,8],[partial,6],[partial,7]]){
  test(f.inputs.path+' '+f.plan.stages[i].stage+' retains UNKNOWN across restart and resolves only by original hash',async()=>{
    const {flow,d,r,io,restart}=desk(f,i);
    await flow.access();
    const q=await flow.estimate('0.1');
    a.equal(q.txHash,d.r.txHash);
    a.equal(await flow.sign(q),q.txHash);
    await a.rejects(flow.send(q),/FIXTURE_RESPONSE_LOST/);
    a.equal(flow.snapshot().outcome,'UNKNOWN');a.equal(flow.snapshot().signed,false);
    a.equal(io.attempts,1);a.equal(r.load(f.round).pending.sent,true);
    a.deepEqual(io.reads,[true,false,false]);
    a.equal(io.estimates,1);
    await a.rejects(flow.send(q),/ORIGINAL_ONLY/);
    const again=restart();
    await a.rejects(again.send(q),/ORIGINAL_ONLY/);
    await a.rejects(again.access(),/ORIGINAL_ONLY/);
    a.equal(await again.lookup(),'NOT_FOUND');a.equal(again.snapshot().canRetire,false);
    await a.rejects(again.retire(),/ORIGINAL_ONLY/);
    io.status='SUCCESS';io.ledger=d.r.ledger;
    if(f===full&&i===8){
      // A bad post-close read cannot erase the original receipt or create a new send.
      io.disagree=true;
      await a.rejects(again.lookup(),/RECEIPT_WRITES/);
      a.equal(again.snapshot().outcome,'RECEIPT');
      a.equal(r.load(f.round).completed,i+1);
      io.disagree=false;await again.checkState();
    }else a.equal(await again.lookup(),'RECONCILED');
    a.equal(again.snapshot().outcome,'RECONCILED');
    a.equal(r.serialize(r.load(f.round)),f.prefixes[i+1]);
    a.equal(io.attempts,1);a.deepEqual(io.lookups,[q.txHash,q.txHash]);
    await a.rejects(again.lookup(),/ORIGINAL_ONLY/);
    await a.rejects(again.send(q),/ORIGINAL_ONLY/);
  });
}
test('a different valid SDK body for the same bonus cannot be confirmed by the fixture original or a longer handoff',()=>{
  const {d,r,initial}=desk(full,6);
  const q=quote(initial,d,1000);a.notEqual(q.txHash,d.r.txHash);
  const marker=r.markSent(r.original(initial,q,observed(initial,d.ledger,d.sequence)));
  refuses(()=>r.append(marker,full.rawReceipts[6]),'ORIGINAL');
  refuses(()=>r.save(r.reopen(full.prefixes[7])),'ORIGINAL');
  a.equal(r.load(full.round).pending.txHash,q.txHash);
  refuses(()=>r.markSent(marker),'UNRESOLVED');
});
test('an interrupted local bonus can retire only after lookup, both exclusive limits and unchanged state',async()=>{
  const {flow,d,io,r,restart}=desk(full,6);
  await flow.access();const q=await flow.estimate('0.1');
  io.interrupt=true;
  await a.rejects(flow.sign(q),/FIXTURE_INTERRUPTED/);
  const local=r.load(full.round);
  a.equal(local.pending.sent,false);a.equal(local.pending.txHash,d.r.txHash);
  const foreign=journal(storage()),imported=foreign.save(foreign.reopen(r.serialize(local)));
  refuses(()=>foreign.markSent(imported),'UNRESOLVED');
  refuses(()=>foreign.expireNeverSent(imported,null,null),'UNRESOLVED');
  refuses(()=>r.markSent(local),'UNRESOLVED');
  const again=restart();
  await a.rejects(again.retire(),/ORIGINAL_ONLY/);
  a.equal(await again.lookup(),'NOT_FOUND');a.equal(again.snapshot().canRetire,true);
  io.ledger=q.maxLedger;
  await a.rejects(again.retire(),e=>e.code==='RECOVERY_EXPIRY');
  io.ledger++;a.ok(at(io.ledger)>q.expiresAtMs);
  for(const change of [{closedAtMs:q.expiresAtMs,checkedAtMs:q.expiresAtMs},
    {accounts:[{id:q.actor,sequence:q.txSequence}]},{instanceHash:H('other')},{nativeBalanceStroops:'0'}]){
    const o=observed(local,io.ledger,d.sequence,change);
    a.throws(()=>r.expireNeverSent(local,o,at(io.ledger)));
  }
  a.equal(await again.lookup(),'NOT_FOUND');a.equal(await again.retire(),'RETIRED');
  const retired=r.load(full.round);
  a.equal(retired.pending,null);a.equal(retired.completed,6);
  a.equal(retired.retired[0].original.txHash,q.txHash);
  refuses(()=>r.save(r.reopen(full.prefixes[7])),'CONFLICT');
  a.equal(io.attempts,0);
});
