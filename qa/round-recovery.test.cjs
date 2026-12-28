'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const {StrKey} = require('@stellar/stellar-sdk');
const {createRecovery,LIMIT} = require('../app/round-recovery.cjs');
const {deploymentId} = require('../app/organizer-testnet-identity.cjs');
const {createArtifact,NATIVE} = require('../app/organizer-policy-artifact.cjs');
const {inspectDraft} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const {project} = require('../app/public-native-round-readonly.cjs');
const {format} = require('../app/product-evidence.cjs');
const index = require('../evidence/sbr7q/index.json');
const final = require('../evidence/sbr7q/final-state-derived.json');
const H = s => createHash('sha256').update(s).digest('hex'), J = JSON.stringify;
const deriveRound = (plan,salt) => deploymentId(plan.policy.sponsor,salt);
const rejects = (fn,code) => a.throws(fn, e => e.code === 'RECOVERY_' + code);
const inert = v => {
  a.ok(Object.isFrozen(v));
  for (const k of ['ACTUAL_ENABLED','transportEnabled','ownershipVerified','currentAuthority',
    'currentEligibilityVerified','receiptProvenanceVerified','ledgerEntryInclusionProven',
    'liveStateVerified','paymentAuthority','mayPrepare','mayQuote','maySimulate','maySign',
    'maySend','mayAdvance','mayDeploy','mayFund','replacementAllowed','retryAllowed']) a.equal(v[k],false,k);
};

// Historical source files are unedited public artifacts. Reconstructing a
// matching plan today cannot establish an original dispatch or advance review.
const historical = project({round:index.round, batchRaw:J(final.batch), horizonRaw:J(final.horizon),
  checkpointRaw:J(final.checkpoint), clock:final.clock, includeReport:true}).reconciliation.policy;
const salt = 'b715e0b7f4b35de3a82104dcb5f9afecbba5639865051f502ca95bddaef18ed8'; // deploy.json
const records = index.receipts.map(r => {
  const raw = fs.readFileSync(path.join(__dirname,'../evidence/sbr7q/',r.stage+'.json'),'utf8');
  a.equal(H(raw),r.receiptSha256);
  return raw;
});
const fakeAddress = i => StrKey.encodeEd25519PublicKey(Buffer.from(H('public identifier '+i),'hex'));
const fresh = {asset:NATIVE, sponsor:fakeAddress(0), reviewers:[1,2,3].map(fakeAddress), recipients:[4,5,6].map(fakeAddress),
  baseline:['4010000','3100000','2222222'],recipient_cap:'6500000',decision_end:7123400,claim_end:7124600,dispute:1};
function inputs(p = fresh, modes = ['reviewer-a-relay','recipient']) {
  const fields = {title:'Internal plan name', sponsor:p.sponsor,asset:p.asset,cap:format(p.recipient_cap),
    now:p===historical?'6439008':'7121000',decision:String(p.decision_end),claim:String(p.claim_end),
    reviewer1:p.reviewers[0], reviewer2:p.reviewers[1], reviewer3:p.reviewers[2],
    csv:['name,address,amount,lane', ...p.recipients.map((id,i) =>
      ['contact'+i+'@example.org',id,format(p.baseline[i]),i===1?'hold':'clear'].join(','))].join('\r\n')};
  const preview = inspectDraft(fields).preview;
  const manifestRaw = J(exportPracticeManifest({fields,policy:preview.policy}),null,2)+'\n';
  return {manifestRaw, artifactRaw:J(createArtifact(preview.policy,'practice-manifest'),null,2)+'\n', claimModes:modes};
}
const recorded = inputs(historical,['reviewer-a-relay','reviewer-a-relay']);
const prepared = inputs(), freshSalt = H('unique offline recovery fixture');
function memory() {
  const data = new Map();
  return {data,reads:0,writes:0,getItem(k) { ++this.reads;return data.get(k)??null; },
    setItem(k,v) { ++this.writes;data.set(k,v); }};
}
// Test-only trust boundaries. No simulated operations, signatures or calls.
// The actual receipt verifier and public deployment ID are used unmodified.
const quotes = new WeakSet(), observations = new WeakSet();
const trust = (store,x) => {store.add(x);return Object.freeze(x);};
const create = (storage=memory()) => createRecovery({storage,deriveRound,
  isObservation:x=>observations.has(x),isQuote:x=>quotes.has(x)});
function checkpoint(s, overrides={}) {
  const ordinal = s.completed, stage = s.plan.stages[ordinal];
  const r = s.round === index.round ? JSON.parse(records[ordinal]).result : null;
  const ledger = r ? r.ledger-1 : s.plan.planningLedger + 10;
  const time = r ? Number(r.createdAt)*1000 - 5000 : 1798210000000;
  const closedAtMs = overrides.closedAtMs ?? time;
  return trust(observations, {round:s.round, completed:ordinal, reviewSha256:s.plan.reviewSha256,
    policyDigest:s.plan.policyDigest, ledger, hash:H('header'+ledger), closedAtMs,checkedAtMs:closedAtMs+500,
    instanceHash:ordinal ? H('instance'+ordinal) : null, instanceModifiedLedger:ordinal ? ledger-1 : null,
    balanceModifiedLedger:ordinal>1 ? ledger-2 : null, state:ordinal?{funded:ordinal>1}:null,
    remainingStroops:ordinal ? '0' : null, nativeBalanceStroops:ordinal>1?'0':null,
    accounts:[{id:stage.actor,sequence:String(9000+ordinal)}], ...overrides});
}
function quote(s,o,overrides={}) {
  const sequence = o.accounts[0].sequence;
  return trust(quotes,{round:s.round,ordinal:s.completed,actor:s.plan.stages[s.completed].actor,reviewSha256:s.plan.reviewSha256,
    saltHex:s.saltHex,policyDigest:s.plan.policyDigest,txHash:s.round===index.round?index.receipts[s.completed].hash:H('candidate'),
    feeStroops:'1000000',ledger:o.ledger,maxLedger:o.ledger+100,expiresAtMs:o.closedAtMs+480000,sequence,
    txSequence:String(BigInt(sequence)+1n),unsignedXdr:'excluded-payload',signature:'excluded-user-response',
    userNotes:'excluded-notes',...overrides});
}
function record(r,s,change) {
  const o = checkpoint(s);
  return r.original(s,quote(s,o,change),o);
}
function later(s,change={}) {
  return checkpoint(s,{hash:H('later'),ledger:s.pending.maxLedger+1,closedAtMs:s.pending.expiresAtMs+5000,...change});
}
const expire = (r,s,o=later(s),now=o.checkedAtMs) => r.expireNeverSent(s,o,now);
function begin(r,files=prepared,chosenSalt=freshSalt) {return r.save(r.start(files,chosenSalt));}
function initialHistory(r) {return begin(r,recorded,salt);}
function advance(r,s) {
  const pending = r.markSent(record(r,s));
  return r.append(pending,records[s.completed]);
}

test('fresh plan and disabled storage permit a private preview, no reads before opt-in',()=>{
  const store = memory(), r = create(store), s = r.start(prepared,freshSalt);
  const exported = r.serialize(s), restored = r.reopen(exported);
  a.equal(store.reads,0);a.equal(store.writes,0);
  a.equal(s.completed,0);a.equal(s.pending,null);a.equal(s.proof,null);inert(s);
  a.deepEqual(s.inputs,prepared);
  a.ok(Object.isFrozen(s.inputs.claimModes) && Object.isFrozen(s.rawReceipts));
  a.equal(restored.round,s.round);a.equal(restored.plan.policyDigest,s.plan.policyDigest);
  a.notEqual(restored.plan.reviewSha256,s.plan.reviewSha256);
  a.deepEqual(restored.plan.stages,s.plan.stages);
  a.deepEqual(restored.plan.claimModes,['reviewer-a-relay','recipient']);
  a.doesNotMatch(exported,/Internal plan|example\.org|manifestRaw|artifactRaw|reviewSha256|walletSession/);
  a.equal(r.serialize(restored),exported);
  rejects(()=>record(r,s),'STALE');
  a.equal(r.load(s.round),null);
  const saved = r.save(s);
  a.equal(store.writes,1);
  a.equal(r.assertCurrent(saved),saved);
  a.equal(r.serialize(r.load(s.round)),exported);
  a.doesNotMatch([...store.data.values()][0],/Internal plan|example\.org/);
  const blocked = createRecovery({deriveRound});
  const preview = blocked.start(prepared,freshSalt);
  a.equal(blocked.serialize(preview),exported);
  rejects(()=>blocked.save(preview),'STORAGE');
});

test('round, normalized policy, payer modes and package bytes are checked again on import',()=>{
  const r = create(), s=r.start(prepared,freshSalt),raw=r.serialize(s),doc=JSON.parse(raw);
  for (const change of [{round:index.round},{policyDigest:H('other')},{network:'Public'},{extra:'x'},
    {planningLedger:0},{claimModes:['recipient','recipient']},{saltHex:salt},{policy:historical},
    {rawReceipts:[records[0]]},{rawReceipts:records.concat(records[0])},{pending:{}},{pending:null,maySend:true}]) {
    a.throws(()=>r.reopen(J({...doc,...change})));
  }
  for(const bad of ['',null,{},'{"schema":"x",'+raw.slice(1),raw+'{}','x'.repeat(LIMIT+1)])a.throws(()=>r.reopen(bad));
  for (const bad of ['','9',freshSalt.toUpperCase(),null])a.throws(()=>r.start(prepared,bad));
  a.throws(()=>r.start({...prepared,artifactRaw:recorded.artifactRaw},freshSalt));
  a.throws(()=>r.start({...prepared,approval:true},freshSalt));
  rejects(()=>r.save({...s}),'STALE');rejects(()=>r.serialize({...s}),'STALE');
});

test('failed storage, readback mismatch and stale competing tabs all hold before dispatch',()=>{
  for(const action of ['read','write','lost']){
    const store = memory(),r=create(store);
    if (action==='read')store.getItem=()=>{throw Error('disabled');};
    if (action==='write')store.setItem=()=>{throw Error('quota');};
    if (action==='lost')store.setItem=()=>{};
    rejects(()=>begin(r),'STORAGE');
  }
  const storage=memory(), a1=create(storage),a2=create(storage);
  const first=begin(a1),stale=a2.load(first.round);
  const pending=record(a1,first);
  rejects(()=>a2.assertCurrent(stale),'STALE');
  rejects(()=>record(a2,stale),'STALE');
  rejects(()=>a2.save(a2.start(prepared,freshSalt)),'CONFLICT');
  rejects(()=>a1.markSent(a1.load(first.round)),'UNRESOLVED');
  const key=[...storage.data.keys()][0];
  const raw=storage.getItem(key);
  storage.data.set(key,raw.replace(pending.pending.txHash,H('altered')));
  rejects(()=>a1.assertCurrent(pending),'STALE');
  a.throws(()=>a1.load(first.round));
  a.throws(()=>a1.save(a1.start(prepared,freshSalt)));
  a.equal(storage.writes,2);
});

test('only a matching trusted quote and exact checked observation can reserve one original',()=>{
  const storage=memory(),r=create(storage),s=begin(r),o=checkpoint(s),q=quote(s,o);
  for(const change of [{round:index.round},{actor:fresh.recipients[1]},{ordinal:-0},{txSequence:'1'},{sequence:'1'},
      {ledger:o.ledger-1},{saltHex:salt},{policyDigest:H('changed')},{reviewSha256:H('changed')},
      {feeStroops:0},{feeStroops:'0'},{txHash:'short'},{expiresAtMs:o.checkedAtMs},{maxLedger:o.ledger}]) {
    a.throws(()=>r.original(s,quote(s,o,change),o));
  }
  rejects(()=>r.original(s,Object.freeze({...q}),o),'QUOTE');
  rejects(()=>r.original(s,q,{...o}),'OBSERVATION');
  for(const change of [{policyDigest:H('other')},{accounts:[]},{accounts:[...o.accounts,...o.accounts]},
      {round:index.round},{completed:1},{reviewSha256:H('other')},{checkedAtMs:o.closedAtMs+35001}])
    rejects(()=>r.original(s,q,checkpoint(s,change)),'OBSERVATION');
  const reserved=r.original(s,q,o);
  inert(reserved);
  a.equal(reserved.locallyReserved,true);a.equal(r.load(s.round).locallyReserved,true);
  a.equal(storage.writes,2);a.equal(reserved.pending.txHash,q.txHash);
  a.equal(reserved.pending.ledger,q.ledger);a.equal(reserved.pending.sequence,q.sequence);
  a.equal(reserved.pending.sent,false);a.equal(r.load(s.round).pending.txHash,q.txHash);
  a.doesNotMatch(r.serialize(reserved)+[...storage.data.values()][0],/excluded-|signature|unsignedXdr|userNotes|example\.org/);
  rejects(()=>r.original(reserved,q,o),'UNRESOLVED');
  const sent=r.markSent(reserved); a.ok(sent.pending.sent);
  rejects(()=>r.markSent(reserved),'STALE');rejects(()=>r.markSent(sent),'UNRESOLVED');
  rejects(()=>expire(r,sent),'UNRESOLVED');rejects(()=>expire(r,r.load(s.round)),'UNRESOLVED');
  rejects(()=>record(r,sent),'UNRESOLVED');
  a.match(r.guidance(sent),/original transaction hash/);
  a.equal(r.load(s.round).pending.txHash,q.txHash);
});

test('lost write confirmation never authorizes another dispatch and retains a persisted sent marker',()=>{
  const storage=memory(),r=create(storage),saved=record(r,begin(r));
  const write=storage.setItem,read=storage.getItem;
  storage.setItem=function(k,v) {
    write.call(this,k,v);
    this.getItem=()=>{throw Error('lost confirmation');};
  };
  rejects(()=>r.markSent(saved),'STORAGE');
  storage.getItem=read;storage.setItem=write;
  rejects(()=>r.markSent(saved),'STALE');
  const loaded=r.load(saved.round);
  a.equal(loaded.pending.sent,true);a.equal(loaded.pending.txHash,saved.pending.txHash);
  rejects(()=>expire(r,loaded),'UNRESOLVED');
  rejects(()=>record(r,loaded),'UNRESOLVED');
});

test('never dispatched recovery survives reload only with fresh matching evidence strictly beyond both bounds',()=>{
  const storage=memory(),r=create(storage),s=begin(r),p=record(r,s),again=create(storage),saved=again.load(s.round);
  const {maxLedger,expiresAtMs,sequence}=saved.pending;
  a.match(again.guidance(saved),/never-dispatched/);
  rejects(()=>expire(again,saved,later(saved,{ledger:maxLedger})),'EXPIRY');
  rejects(()=>expire(again,saved,later(saved,{closedAtMs:expiresAtMs})),'EXPIRY');
  const freshObservation=later(saved);
  rejects(()=>expire(again,saved,{...freshObservation}),'OBSERVATION');
  rejects(()=>expire(again,saved,freshObservation,freshObservation.closedAtMs+35001),'OBSERVATION');
  rejects(()=>expire(again,saved,freshObservation,freshObservation.checkedAtMs-1),'OBSERVATION');
  for (const change of [{hash:saved.pending.ledgerHash},{remainingStroops:'1'},{state:{funded:true}},
    {completed:1},{instanceHash:H('instance')},{instanceModifiedLedger:10},{balanceModifiedLedger:11},
    {nativeBalanceStroops:'0'},{accounts:[{id:fresh.sponsor,sequence:String(BigInt(sequence)+1n)}]},
    {accounts:[{id:fresh.reviewers[0],sequence}]}])
    rejects(()=>expire(again,saved,later(saved,change)),'OBSERVATION');
  const released=expire(again,saved,freshObservation);
  a.equal(released.pending,null);a.equal(released.completed,0);inert(released);
  a.equal(released.locallyReserved,false);
  a.deepEqual(again.load(s.round).retired[0].original,p.pending);
  rejects(()=>r.markSent(p),'STALE');
  rejects(()=>record(again,released),'CONFLICT');
  rejects(()=>record(again,released,{txHash:H('different but older')}),'CONFLICT');
  rejects(()=>again.save(again.reopen(r.serialize(p))),'CONFLICT');
  a.doesNotMatch(again.serialize(released),/retired|verifiedClosedAtMs|localOriginal/);
  const next=again.original(released,quote(released,freshObservation,{txHash:H('replacement')}),freshObservation);
  a.notEqual(next.pending.txHash,p.pending.txHash);a.equal(next.retired.length,1);
});

test('a transferred outstanding hash is never dispatchable or retireable on another browser',()=>{
  const a1=create(),s=record(a1,begin(a1)),b=create();
  const other = b.save(b.reopen(a1.serialize(s)));
  a.equal(other.locallyReserved,false);a.equal(b.load(s.round).locallyReserved,false);
  a.doesNotMatch(a1.serialize(s),/locallyReserved|localOriginal/);
  rejects(()=>b.markSent(other),'UNRESOLVED');
  rejects(()=>expire(b,other),'UNRESOLVED');
  rejects(()=>expire(b,b.load(other.round)),'UNRESOLVED');
  rejects(()=>b.save(b.start(prepared,freshSalt)),'CONFLICT');
  rejects(()=>record(b,other),'UNRESOLVED');
  a.match(b.guidance(other),/original transaction hash/);
});

test('a later confirmed prefix can extend a local retirement while keeping its earlier original hash',()=>{
  const storage=memory(),r=create(storage),base=initialHistory(r),other=create();
  // Synthetic earlier reservation, deliberately unrelated to the real deployment.
  const actual=Number(JSON.parse(records[0]).result.createdAt)*1000;
  const first=checkpoint(base,{ledger:6439009,hash:H('earlier'),closedAtMs:actual-390000});
  const old=r.original(base,quote(base,first,{txHash:H('expired'),maxLedger:6439050,expiresAtMs:actual-115000}),first);
  const reloaded=create(storage);
  const retired=expire(reloaded,reloaded.load(old.round));
  a.equal(retired.retired[0].original.txHash,H('expired'));
  const next=advance(other,initialHistory(other));
  const advanced=reloaded.save(reloaded.reopen(other.serialize(next)));
  a.equal(advanced.completed,1);a.equal(advanced.pending,null);a.equal(advanced.locallyReserved,false);
  a.equal(advanced.proof.stages[0].txHash,index.receipts[0].hash);
  a.deepEqual(create(storage).load(old.round).retired,retired.retired);
});

test('wrong original or fields in otherwise valid receipt files stay unresolved',()=>{
  for (const change of [{txHash:H('other')},{feeStroops:'1'}]){
    const r=create(),s=record(r,initialHistory(r),change);
    rejects(()=>r.append(s,records[0]),'ORIGINAL');a.equal(r.load(s.round).pending.txHash,s.pending.txHash);
  }
  const r=create(),s=record(r,initialHistory(r)),doc=JSON.parse(records[0]);
  for(const raw of [null,{},'{}',records[1],J({...doc,memo:'extra'}),J({...doc,result:{...doc.result,status:'FAILED'}}),
    J({...doc,result:{...doc.result,txHash:H('wrong hash')}}),J({...doc,result:{...doc.result,signature:'extra'}})])
    rejects(()=>r.append(s,raw),'RECEIPT');
  a.equal(r.load(s.round).completed,0);
  const exact = r.append(s,records[0]);
  a.equal(exact.completed,1);a.equal(exact.pending,null);inert(exact);
  rejects(()=>r.append(exact,records[0]),'UNRESOLVED');
  rejects(()=>r.append(s,records[0]),'STALE');
});

test('three independent browsers reopen, extend and reconcile the seven unchanged SBR7Q public receipts',()=>{
  const sponsor=create(),reviewA=create(),reviewB=create(),visits=[sponsor,sponsor,reviewA,reviewA,reviewB,reviewA,reviewA];
  let previous=initialHistory(sponsor),one=visits[0];
  a.equal(previous.round,index.round);a.equal(previous.plan.policyDigest,index.policyDigest);
  const packages=[one.serialize(previous)];
  for(const [ordinal,r] of visits.entries()) {
    const s = r.save(r.reopen(packages[ordinal]));
    a.equal(s.completed,ordinal);
    const next=advance(r,s);
    a.deepEqual(next.rawReceipts,records.slice(0,ordinal+1));
    a.equal(next.completed,ordinal+1);
    a.equal(next.proof.stages.at(-1).txHash,index.receipts[ordinal].hash);
    a.equal(next.proof.stages.at(-1).feeChargedStroops,index.receipts[ordinal].feeStroops);
    a.equal(next.pending,null);
    a.doesNotMatch(r.serialize(next),/Internal plan|example\.org|excluded-payload/);
    inert(next);a.equal(next.proof.ledgerEntryInclusionProven,false);
    packages.push(r.serialize(next));previous=next;one=r;
  }
  a.equal(previous.proof.totalFeeStroops,'656879');a.equal(previous.proof.count,7);
  a.deepEqual(previous.proof.stages.map(s=>s.txHash),index.receipts.map(r=>r.hash));
  a.equal(previous.proof.stages[5].source,historical.reviewers[0]);
  a.equal(previous.proof.stages[5].destination,historical.recipients[1]);
  a.equal(previous.proof.stages[6].destination,historical.sponsor);
  for(const r of [sponsor,reviewA,reviewB]){
    const finalRecord = r.save(r.reopen(one.serialize(previous)));
    a.deepEqual(finalRecord.rawReceipts,records);
    a.equal(r.load(index.round).completed,7);
    a.match(r.guidance(finalRecord),/Check the final state/);
    rejects(()=>r.save(r.reopen(packages[2])),'CONFLICT');
    rejects(()=>r.original(finalRecord,null,null),'UNRESOLVED');
  }
});

test('advancing a pending browser accepts only the matching verified prefix and the same policy and payer modes',()=>{
  const a1=create(),a2=create(),one=initialHistory(a1),p=a1.markSent(record(a1,one));
  const other=a2.save(a2.reopen(a1.serialize(p)));
  const first=a2.append(other,records[0]);
  const second=advance(a2,first);
  const wrong=create(),wrongPending=record(wrong,initialHistory(wrong),{txHash:H('wrong original')});
  rejects(()=>wrong.save(wrong.reopen(a2.serialize(second))),'ORIGINAL');
  a.equal(wrong.load(index.round).pending.txHash,wrongPending.pending.txHash);
  const extended=a1.save(a1.reopen(a2.serialize(second)));
  a.equal(extended.completed,2);a.equal(extended.pending,null);
  rejects(()=>a1.save(a1.reopen(a2.serialize(first))),'CONFLICT');
  const otherModes=inputs(historical,['reviewer-a-relay','recipient']);
  rejects(()=>a1.save(a1.start(otherModes,salt)),'CONFLICT');
  a.equal(a1.load(index.round).completed,2);
});

function laterLookup(raw) {
  const rpc=JSON.parse(raw), q=rpc.result;
  rpc.id+=50; q.latestLedger+=30; q.oldestLedger+=30;
  q.latestLedgerCloseTime=String(BigInt(q.latestLedgerCloseTime)+150n);
  q.oldestLedgerCloseTime=String(BigInt(q.oldestLedgerCloseTime)+150n);
  return J(rpc,null,2)+'\n';
}
test('independent lookups of one original can extend a confirmed prefix without replacing either local file',()=>{
  const storage=memory(),one=create(storage),other=create();
  const p=one.markSent(record(one,initialHistory(one)));
  const elsewhere=other.save(other.reopen(one.serialize(p)));
  const first=one.append(p,records[0]),different=other.append(elsewhere,laterLookup(records[0]));
  a.equal(different.proof.stages[0].txHash,first.proof.stages[0].txHash);
  a.notEqual(different.proof.stages[0].rawSha256,first.proof.stages[0].rawSha256);
  const before=storage.writes,unchanged=one.save(one.reopen(other.serialize(different)));
  a.equal(storage.writes,before);
  a.equal(one.serialize(unchanged),one.serialize(first));
  a.deepEqual(unchanged.proof.stages,first.proof.stages);
  const fund=one.markSent(record(one,unchanged));
  const imported=other.save(other.reopen(one.serialize(fund)));
  a.equal(imported.locallyReserved,false);a.equal(imported.pending.txHash,fund.pending.txHash);
  a.deepEqual(imported.rawReceipts,different.rawReceipts);
  const second=other.append(imported,laterLookup(records[1]));
  const merged=one.save(one.reopen(other.serialize(second)));
  a.deepEqual(merged.rawReceipts,[records[0],laterLookup(records[1])]);
  a.deepEqual(other.load(index.round).rawReceipts,[laterLookup(records[0]),laterLookup(records[1])]);
  a.deepEqual(one.load(index.round).rawReceipts,merged.rawReceipts);
  a.equal(merged.proof.stages[0].rawSha256,H(records[0]));
  a.equal(merged.proof.stages[1].rawSha256,H(laterLookup(records[1])));
  a.equal(merged.pending,null);a.equal(merged.completed,2);inert(merged);
  rejects(()=>one.save(one.reopen(other.serialize(different))),'CONFLICT');
});

test('matching hash cannot override application order, close time or optional receipt evidence',()=>{
  const storage=memory(),one=create(storage),first=advance(one,initialHistory(one));
  const pending=one.markSent(record(one,first)),writes=storage.writes;
  for(const change of [q=>{q.applicationOrder++;},q=>{q.createdAt=String(BigInt(q.createdAt)+1n);},
      q=>{delete q.events;},q=>{delete q.diagnosticEventsXdr;}]){
    const other=create(),rpc=JSON.parse(laterLookup(records[0]));change(rpc.result);
    const altered=other.append(record(other,initialHistory(other)),J(rpc));
    a.equal(altered.proof.stages[0].txHash,first.proof.stages[0].txHash);
    const incoming=one.reopen(other.serialize(advance(other,altered)));
    rejects(()=>one.save(incoming),'CONFLICT');
    a.equal(one.assertCurrent(pending),pending);
  }
  a.equal(storage.writes,writes);
  a.deepEqual(one.load(index.round).rawReceipts,[records[0]]);
});

test('even the five variable lookup fields must independently validate before merging',()=>{
  const one=create(),first=advance(one,initialHistory(one));
  const {packageSha256,...body}=JSON.parse(one.serialize(first));
  const rpc=JSON.parse(laterLookup(records[0])),q=rpc.result;
  for (const change of [{id:'incorrect'},{result:{...q,latestLedger:q.ledger-1}},
    {result:{...q,oldestLedger:q.ledger+1}},{result:{...q,latestLedgerCloseTime:'1'}},
    {result:{...q,oldestLedgerCloseTime:String(BigInt(q.createdAt)+1n)}},
    ...['resultXdr','resultMetaXdr','envelopeXdr','txHash','returnValue'].map(k=>({result:{...q,[k]:'invalid'}}))]) {
    const doc={...body,rawReceipts:[J({...rpc,...change})]};
    rejects(()=>one.reopen(J({...doc,packageSha256:H(J(doc))})),'RECEIPT');
  }
  a.equal(one.assertCurrent(first),first);
});
