'use strict';

// Offline parser and comparison checks. The SBR7Q checkpoint, header, code and
// native SAC rows are historical. The rejection plan, accounts, config, round
// state, balance, receipt projections and quote fields are synthetic inputs.
// There are no actual rejection receipts, transactions, provider or wallet here.
const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {xdr, Address, StrKey, Networks, scValToNative:to} = require('@stellar/stellar-sdk');
const {buildCustomDraft, exportPracticeManifest} = require('../app/product-model.cjs');
const {NATIVE, fromManifest} = require('../app/organizer-policy-artifact.cjs');
const {reviewPlan} = require('../app/organizer-round-intake.cjs');
const {keys} = require('../app/public-native-round-readonly.cjs');
const {TESTED_WASM} = require('../app/organizer-testnet-identity.cjs');
const observe = require('../app/round-observe.cjs');
const {compare, available, checkQuote, recheck} = require('../app/round-match.cjs');
const archive = require('../evidence/sbr7q/final-state-derived.json');
const J = JSON.stringify, H = s => createHash('sha256').update(s).digest();
const id = i => StrKey.encodeEd25519PublicKey(H('synthetic rejection role ' + i));
const round = StrKey.encodeContract(H('synthetic rejection round')), k = keys(round);
const L = archive.horizon.sequence, time = Date.parse(archive.horizon.closed_at), nowMs = time + 5000;
const networkRaw = J({jsonrpc:'2.0',id:1,result:{passphrase:Networks.TESTNET,protocolVersion:30}});
const checkpointRaw = J({...archive.checkpoint,id:3}), horizonRaw = J(archive.horizon);
const sc = xdr.ScVal, X = xdr.LedgerEntryData;
const B = x => x.toXDR('base64'), u64 = n => sc.scvU64(BigInt(n)), addr = s => new Address(s).toScVal();
const row = (key,value) => ({key,xdr:B(value),lastModifiedLedgerSeq:L-4000,extXdr:'AAAAAA=='});
const target = (map,name) => map.map.find(e => to(e.key) === name);
const setFields = (map,fields) => {
  for (const [key,value] of Object.entries(fields)) target(map,key).val=value;
};
const full = 'reject-all', residual = 'reject-residual', MAX = (1n<<63n)-1n;
const modes = ['reviewer-a-relay','recipient'];
function reviewed(path, claimEnd, claimModes=modes, cap='0.5') {
  const fields = {title:'Three teams',asset:NATIVE,sponsor:id(0),reviewer1:id(1),reviewer2:id(2),
    reviewer3:id(3),now:String(L-3000),decision:String(claimEnd-600),claim:String(claimEnd),cap,
    csv:'name,address,amount,lane\n'+['0.4','0.3','0.2'].map((x,i) =>
      ['Team '+i,id(i+4),x,i===1?'hold':'clear'].join(',')).join('\n')};
  const manifestRaw = J(exportPracticeManifest(buildCustomDraft(fields)));
  return reviewPlan({manifestRaw,artifactRaw:J(fromManifest(manifestRaw)),claimModes,path});
}
function account(id, {balance=50000000n,seqNum=100n,weight=1}={}) {
  const accountId = new Address(id).toScAddress().accountId;
  return row(B(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId}))),
    X.account(new xdr.AccountEntry({accountId,balance,seqNum,numSubEntries:0,inflationDest:null,
      flags:0,homeDomain:'',thresholds:new xdr.Thresholds(Buffer.from([weight,0,0,0])),
      signers:[],ext:xdr.AccountEntryExt.v0()})));
}
function config() {
  const settings = new xdr.StateArchivalSettings({maxEntryTtl:3110400,minTemporaryTtl:720,
    minPersistentTtl:120960,persistentRentRateDenominator:1215n,tempRentRateDenominator:2430n,
    maxEntriesToArchive:1000,liveSorobanStateSizeWindowSampleSize:30,liveSorobanStateSizeWindowSamplePeriod:64,
    evictionScanSize:500000,startingEvictionScanLevel:7});
  return row(B(xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({
    configSettingId:xdr.ConfigSettingId.configSettingStateArchival}))),
    X.configSetting(xdr.ConfigSettingEntry.configSettingStateArchival(settings)));
}
function example(path,n,options={}) {
  const count=path===full?9:8, closed=n===count;
  const plan=reviewed(path,options.claimEnd??(n>=count-1?L-100:L+1500),options.modes), p=plan.policy;
  const [code,sac,instance,balance]=structuredClone(archive.batch.result.entries);
  code.liveUntilLedgerSeq=plan.requiredLiveUntil;
  const entries=[code,sac,...[p.sponsor,...p.recipients,...p.reviewers].map(v=>account(v,options[v])),config()];
  const ledger=i=>i===count-1?L-1:L-2000+10*i;
  const stages=plan.stages.slice(0,n).map((s,i)=>({
    ordinal:i,stage:s.stage,method:s.method,index:s.index,source:s.actor,destination:i===1?round:s.destination,
    amountStroops:s.amountStroops,ledger:ledger(i),applicationOrder:2,
    closedAtUtc:new Date(time-(L-ledger(i))*5000).toISOString()
  }));
  const balanceStep=[null,null,1,2,3,3,3,6,7,7][n];
  const balanceModifiedLedger=n<2?null:ledger(balanceStep);
  const paid=[0,0,0,4000000,6000000,6000000,6000000,path===full?7000000:8000000,
    path===full?9000000:8000000,9000000][n];
  const refund=closed&&path===residual?1000000:0;
  if(n>0) {
    const d=X.fromXDR(instance.xdr,'base64');
    d.contractData.contract=new Address(round).toScAddress();
    const [bonus,policy,pool,state]=d.contractData.val.instance.storage;
    bonus.val=sc.scvVec([1000000,0,2000000].map(u64));
    pool.val=u64(9000000);
    setFields(policy.val,{baseline:sc.scvVec(p.baseline.map(u64)),recipient_cap:u64(5000000),
      claim_end:sc.scvU32(p.claim_end),decision_end:sc.scvU32(p.decision_end),sponsor:addr(p.sponsor),
      recipients:sc.scvVec(p.recipients.map(addr)),reviewers:sc.scvVec(p.reviewers.map(addr))});
    setFields(state.val,{approvals:sc.scvU32(0),base_paid:sc.scvU32(n>=4?5:n>=3?1:0),
      closed:sc.scvBool(closed),decision:sc.scvVec([sc.scvSymbol(n<6?'Pending':'Rejected')]),
      funded:sc.scvBool(n>=2),rejections:sc.scvU32(n<5?0:n===5?1:3),total_paid:u64(paid),
      total_refunded:u64(refund),tranche_paid:sc.scvU32(n<7?0:path===residual?4:n===7?1:5)});
    Object.assign(instance,{key:k.round,xdr:B(d),lastModifiedLedgerSeq:ledger(n-1),liveUntilLedgerSeq:plan.requiredLiveUntil});
    entries.push(instance);
  }
  if(n>=2) {
    const d=X.fromXDR(balance.xdr,'base64');
    d.contractData.key=k.balanceKey;
    target(d.contractData.val,'amount').val=sc.scvI128(new xdr.Int128Parts({hi:0n,lo:BigInt(9000000-paid-refund)}));
    entries.push({...balance,key:k.balance,xdr:B(d),lastModifiedLedgerSeq:balanceModifiedLedger});
  }
  const proof=n?{count:n,round,policyDigest:plan.policyDigest,reviewSha256:plan.reviewSha256,stages,
    instanceHash:H(Buffer.from(instance.xdr,'base64')).toString('hex'),balanceModifiedLedger}:null;
  const session={plan,round,completed:n,proof,saltHex:'1'.repeat(64)};
  const batchRaw=J({jsonrpc:'2.0',id:2,result:{latestLedger:L,entries}});
  const input={plan,round,completed:n,networkRaw,batchRaw,checkpointRaw,horizonRaw,nowMs};
  return {session,input};
}
const read=({input,session})=>compare(session,observe.inspect(input),nowMs,observe.isObservation);
function changed(input,key,edit) {
  const doc=JSON.parse(input.batchRaw), target=doc.result.entries.find(row=>row.key===key);
  const d=X.fromXDR(target.xdr,'base64');
  edit(target,d.contractData?.val.instance?.storage,d);
  target.xdr=B(d);
  return {...input,batchRaw:J(doc)};
}
function quote(s,o,changes={}) {
  const stage=s.plan.stages[s.completed], fund=stage.method==='fund';
  return Object.freeze({...stage,round,saltHex:s.saltHex,policyDigest:s.plan.policyDigest,
    reviewSha256:s.plan.reviewSha256,networkPassphrase:Networks.TESTNET,wasmHash:TESTED_WASM,
    transferSource:fund?stage.actor:stage.destination?round:null,destination:fund?round:stage.destination,
    sequence:o.accounts.find(x=>x.id===stage.actor).sequence,ledger:L,maxLedger:L+120,
    createdAtMs:nowMs,expiresAtMs:nowMs+600000,feeStroops:'1000',feeCapStroops:'2000',...changes});
}
const check=(s,o,q)=>checkQuote(s,q,v=>v===q,nowMs,o);

test('both rejection paths observe each exact prefix and preserve separate claims, payers and nonpayment votes',()=>{
  for(const path of [full,residual]) {
    const count=path===full?9:8;
    const actors=[0,0,1,6,1,2,...(path===full?[1]:[]),6,1].map(id);
    const amounts=['0','9000000','4000000','2000000','0','0',...(path===full?['1000000']:[]),
      '2000000',path===full?'0':'1000000'];
    for(let n=0;n<=count;n++){
      const x=example(path,n),{session:s,input}=x,o=read(x);
      a.equal(new Set(observe.keys(input)).size,12);
      a.equal(o.state?.decision[0]??null,n===0?null:n>=6?'Rejected':'Pending');
      a.equal(o.state?.rejections??null,[null,0,0,0,0,1,3,3,3,3][n]);
      a.equal(o.state?.approvals??0,0);
      a.equal(o.state?.base_paid??null,[null,0,0,1,5,5,5,5,5,5][n]);
      a.equal(o.state?.tranche_paid??0,n<7?0:path===residual?4:n===7?1:5);
      a.equal(o.nativeBalanceStroops,n<2?null:o.remainingStroops);
      for(const key of ['maySign','maySend','ownershipVerified','paymentAuthority','currentAuthority',
        'receiptProvenanceVerified','ledgerEntryInclusionProven'])a.equal(o[key],false);
      if(n<count){
        a.equal(available(s,o).id,actors[n]);
        const q=check(s,o,quote(s,o));
        a.equal(q.amountStroops,amounts[n]);
        if(n===count-1){
          a.equal(q.destination,path===full?null:id(0));
          a.equal(q.transferSource,path===full?null:round);
        }
      }else{
        a.throws(()=>available(s,o),/CLOSED/);
        a.equal(o.state.closed,true);
        a.deepEqual([o.state.total_paid,o.state.total_refunded,o.remainingStroops],
          path===full?['9000000','0','0']:['8000000','1000000','0']);
        a.equal(o.balanceModifiedLedger,path===full?s.proof.stages[7].ledger:o.instanceModifiedLedger);
      }
    }
  }
});

test('only the exact reviewed branch and mask sequence can match the observed contract',()=>{
  const {input}=example(full,6);
  for(const n of [-0,-1,2.5,10])a.throws(()=>observe.keys({...input,completed:n}),/COMPLETED/);
  a.throws(()=>observe.keys({...example(residual,8).input,completed:9}),/COMPLETED/);
  const clone=structuredClone(input.plan);
  clone.stages[4].method='approve';
  const {reviewSha256,...body}=clone;
  clone.reviewSha256=H(J(body)).toString('hex');
  const freeze=x=>{
    if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}
    return x;
  };
  a.throws(()=>observe.keys({...input,plan:freeze(clone)}),/REVIEW/);
  for(const [n,edit] of [
    [1,v=>v[0].val.vec.reverse()],
    [1,v=>setFields(v[1].val,{recipient_cap:u64(5000001)})],
    [4,v=>setFields(v[3].val,{base_paid:sc.scvU32(1),rejections:sc.scvU32(1)})],
    [5,v=>setFields(v[3].val,{rejections:sc.scvU32(2)})],
    [6,v=>setFields(v[3].val,{approvals:sc.scvU32(3),rejections:sc.scvU32(0),
      decision:sc.scvVec([sc.scvSymbol('Approved')])})],
    [7,v=>setFields(v[3].val,{tranche_paid:sc.scvU32(4),total_paid:u64(8000000)})],
    [8,v=>setFields(v[3].val,{tranche_paid:sc.scvU32(7)})],
    [9,v=>setFields(v[3].val,{total_refunded:u64(1000000)})]
  ]) {
    const x=changed(example(full,n).input,k.round,(_,storage)=>edit(storage));
    a.throws(()=>observe.inspect(x),/INSTANCE_POLICY_OR_STATE/);
  }
  const beforeClose=example(residual,7);
  const alternate=reviewed(full,beforeClose.input.plan.claimThrough);
  a.throws(()=>observe.inspect({...beforeClose.input,plan:alternate}),/INSTANCE_POLICY_OR_STATE/);
  const sameAmounts=example(residual,6);
  a.throws(()=>compare(sameAmounts.session,observe.inspect(input),nowMs,observe.isObservation),/OTHER_ROUND/);
});

test('a one-stroop cap change shifts both rejection entitlements and the conditional sponsor refund',()=>{
  for(const [path,paid,remaining] of [[full,7000001,1999999],[residual,7999999,1000001]]){
    const {input}=example(path,7);
    const plan=reviewed(path,input.plan.claimThrough,modes,'0.5000001');
    a.throws(()=>observe.inspect({...input,plan}),/INSTANCE_POLICY_OR_STATE/);
    const changedRound=changed({...input,plan},k.round,(_,storage)=>{
      storage[0].val=sc.scvVec([1000001,0,1999999].map(u64));
      setFields(storage[1].val,{recipient_cap:u64(5000001)});
      setFields(storage[3].val,{total_paid:u64(paid)});
    });
    a.throws(()=>observe.inspect(changedRound),/NATIVE_BALANCE/);
    const corrected=changed(changedRound,k.balance,(_row,_storage,d)=>{
      target(d.contractData.val,'amount').val=sc.scvI128(new xdr.Int128Parts({hi:0n,lo:BigInt(remaining)}));
    });
    const o=observe.inspect(corrected);
    a.equal(o.remainingStroops,String(remaining));
    a.equal(plan.stages[7].amountStroops,String(remaining));
    a.equal(plan.conditionalRefundStroops,path===full?'0':'1000001');
  }
});

test('a rolling head leaves the rejection observation bound to the exact point and latest positive write',()=>{
  const x=example(full,9),original=read(x),doc=JSON.parse(checkpointRaw);
  doc.result.latestLedger=L+1;doc.result.latestLedgerCloseTime=time/1000+5;
  const input={...x.input,checkpointRaw:J(doc)};
  a.deepEqual(read({...x,input}),original);
  const batch=JSON.parse(input.batchRaw);
  batch.result.latestLedger=L+1;
  a.throws(()=>observe.inspect({...input,batchRaw:J(batch)}),/DIFFERENT_LEDGERS/);
  a.throws(()=>observe.inspect({...input,nowMs:time+35001}),/STALE_OBSERVATION/);
  const atPoint=changed(input,k.round,r=>r.lastModifiedLedgerSeq=L);
  const o=observe.inspect(atPoint),last=x.session.proof.stages.at(-1);
  last.ledger=L;
  a.throws(()=>compare(x.session,o,nowMs,observe.isObservation),/INSTANCE_WRITE/);
  last.closedAtUtc=new Date(time).toISOString();
  a.equal(compare(x.session,o,nowMs,observe.isObservation).balanceModifiedLedger,original.balanceModifiedLedger);
});

test('receipt terms and final writes bind the observed instance and the last actual transfer separately',()=>{
  for(const [path,n] of [[full,5],[full,6],[full,9],[residual,8]]){
    const {session:s,input}=example(path,n),o=observe.inspect(input);
    const check=proof=>compare({...s,proof},o,nowMs,observe.isObservation);
    for(const edit of [
      p=>p.instanceHash='a'.repeat(64),p=>p.balanceModifiedLedger--,p=>p.reviewSha256='b'.repeat(64),
      p=>p.stages[4].source=id(2),p=>p.stages[4].method='approve',p=>p.stages[3].index=1,
      p=>p.stages[2].destination=id(1),p=>p.stages[3].amountStroops='4000000',
      p=>p.stages[0].ledger=s.plan.decisionThrough,p=>p.stages.reverse(),
      p=>p.stages.at(-1).ledger++,p=>p.stages.at(-1).closedAtUtc=new Date(time).toISOString()
    ]){
      const proof=structuredClone(s.proof);edit(proof);a.throws(()=>check(proof));
    }
    a.throws(()=>compare(s,o,time+35001,observe.isObservation),/STALE_LEDGER/);
    a.throws(()=>compare(s,Object.freeze({...o}),nowMs,observe.isObservation),/OTHER_ROUND/);
    const badBalance=changed(input,k.balance,r=>r.lastModifiedLedgerSeq--);
    if(path===residual)a.throws(()=>observe.inspect(badBalance),/BALANCE_LEDGER/);
    else{
      const altered=observe.inspect(badBalance);
      a.throws(()=>compare(s,altered,nowMs,observe.isObservation),/RECEIPT_WRITES/);
      const proof={...s.proof,balanceModifiedLedger:altered.balanceModifiedLedger};
      a.throws(()=>compare({...s,proof},altered,nowMs,observe.isObservation),/BALANCE_WRITE/);
    }
  }
  const zero=example(full,9).input;
  a.throws(()=>observe.inspect(changed(zero,k.balance,r=>r.lastModifiedLedgerSeq=L-1)),/BALANCE_LEDGER/);
  for(const [path,n] of [[full,9],[residual,8]]){
    const x=example(path,n).input;
    a.throws(()=>observe.inspect(changed(x,k.round,r=>r.lastModifiedLedgerSeq=x.plan.claimThrough)),/STAGE_LEDGER/);
  }
});

test('funding and claims enforce separate lifetime coverage, principal, capacity and selected payer',()=>{
  const {input}=example(full,1);
  for(const key of [k.code,k.round]){
    a.throws(()=>observe.inspect(changed(input,key,r=>r.liveUntilLedgerSeq--)),/CODE_AND_INSTANCE_LIFETIME/);
  }
  a.throws(()=>read(example(full,1,{[id(0)]:{balance:18999999n}})),/SPONSOR_PRINCIPAL/);
  for(const n of [0,1]){
    const x=example(full,n,{[id(0)]:{balance:19001000n}}),o=read(x);
    a.equal(available(x.session,o,'1000').id,id(0));
    a.throws(()=>available(x.session,o,'1001'),/LOW_BALANCE/);
  }
  for(const [recipient,credit] of [[4,5000000n],[6,4000000n]]){
    a.throws(()=>read(example(full,1,{[id(recipient)]:{balance:MAX-credit+1n}})),/RECIPIENT_CAPACITY/);
  }
  for(const [path,n,recipient,credit] of [[full,6,4,1000000n],[residual,6,6,2000000n],[residual,7,0,1000000n]]){
    a.throws(()=>read(example(path,n,{[id(recipient)]:{balance:MAX-credit+1n}})),/DESTINATION_CAPACITY/);
  }
  a.throws(()=>read(example(full,1,{[id(6)]:{weight:0}})),/ACTOR_THRESHOLD/);
  const switched={modes:['recipient','reviewer-a-relay'],[id(6)]:{weight:0},[id(5)]:{weight:0}};
  for(const [n,actor] of [[1,0],[2,4],[3,1],[6,4],[7,1]]){
    const x=example(full,n,switched);
    a.equal(available(x.session,read(x)).id,id(actor));
  }
});

test('rejection quote rechecks bind the precise claimant, amount, fee, sequence, deadline and zero close',()=>{
  for(const [path,n] of [[full,4],[full,6],[full,7],[full,8],[residual,6],[residual,7]]){
    const x=example(path,n),s=x.session,o=read(x),q=quote(s,o);
    for(const patch of [{round:NATIVE},{actor:id(5)},{feePayer:id(0)},{role:'sponsor'},
      {method:'approve'},{index:1},{amountStroops:'3000000'},{destination:id(5)},
      {transferSource:id(0)},{policyDigest:'0'.repeat(64)},{reviewSha256:'0'.repeat(64)},
      {maxLedger:L+36},{maxLedger:L+121},{expiresAtMs:nowMs+180000},{sequence:'101'},
      {feeStroops:'2001'},{feeStroops:'-1'},{feeStroops:'0'}]){
      a.throws(()=>check(s,o,quote(s,o,patch)));
    }
    a.throws(()=>check({...s,pending:{txHash:'f'.repeat(64)}},o,q),/QUOTE_SELECTION/);
    const newer=read(example(path,n,{[q.actor]:{seqNum:101n}}));
    a.throws(()=>recheck(o,newer,q.actor),/STATE_CHANGED/);
    recheck(o,read(x),q.actor);
    if(q.method==='close'){
      a.throws(()=>available(s,{...o,remainingStroops:'1'}),/REFUND_CHANGED/);
      a.throws(()=>available(s,{...o,state:{...o.state,tranche_paid:0}}),/REFUND_CHANGED/);
      a.throws(()=>check(s,o,quote(s,o,{ledger:s.plan.claimThrough})),/QUOTE_EXPIRED/);
    }
  }
  for(const [path,n] of [[full,8],[residual,7]]){
    const x=example(path,n,{claimEnd:L});
    a.throws(()=>available(x.session,read(x)),/WAIT_FOR_CLAIM_END/);
    const y=example(path,n,{claimEnd:L-1});
    a.equal(available(y.session,read(y)).id,id(1));
  }
  for(const [n,cutoff] of [[4,L+636],[6,L+36]]){
    const x=example(full,n,{claimEnd:cutoff});
    a.throws(()=>available(x.session,read(x)),/REVIEW_ENDED/);
  }
});
