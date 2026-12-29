'use strict';
// File continuity checks with synthetic public roles. No wallet or provider.
const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {Networks,StrKey} = require('@stellar/stellar-sdk');
const {NATIVE} = require('../app/organizer-policy-artifact.cjs');
const model = require('../app/product-model.cjs');
const {review,proposeDates,expectedRole,ceiling} = require('../app/round-start.cjs');
const {deriveRound} = require('../app/round-tx.cjs');
const {createWallet} = require('../app/round-wallet.cjs');
const {createRecovery} = require('../app/round-recovery.cjs');
const {createStatements} = require('../app/round-statement.cjs');
const {fixture} = require('./rejection-receipts-fixture.cjs');
const H = s=>createHash('sha256').update(s).digest('hex');
const stableSalt = H('test-salt-only');
const key = i=>StrKey.encodeEd25519PublicKey(Buffer.from(H('offline-team-'+i),'hex'));
const modes = ['recipient','reviewer-a-relay'];
const paths = ['reject-all','reject-residual'];
function manifest(cap='0.5',amounts=['0.4','0.3','0.2']) {
  const fields={title:'Private rehearsal name',asset:NATIVE,sponsor:key(0),reviewer1:key(1),
    reviewer2:key(2),reviewer3:key(3),now:'1000',decision:'3400',claim:'4600',cap,
    csv:['name,address,amount,lane',...amounts.map((v,i)=>['Private row '+i,key(i+4),v,i===1?'hold':'clear'].join(','))].join('\n')};
  return JSON.stringify(model.exportPracticeManifest(model.buildCustomDraft(fields)),null,2)+'\n';
}
function book(){
  const data=new Map();
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  return createRecovery({deriveRound,storage});
}
function alter(raw,patch){
  const {packageSha256,...body}=JSON.parse(raw);
  Object.assign(body,patch);
  return JSON.stringify({...body,packageSha256:H(JSON.stringify(body))});
}
function noRights(s) {
  a.ok(Object.isFrozen(s));
  for(const name of ['maySign','maySend','mayAdvance','mayDeploy','mayFund','paymentAuthority','currentAuthority',
    'liveStateVerified','ownershipVerified','receiptProvenanceVerified','ledgerEntryInclusionProven'])a.equal(s[name],false,name);
}
test('one on-chain policy has distinct approval and rejection schedules with explicit fee payers',()=>{
  const r=book(),raw=manifest(),approval=r.start(review(raw,modes).inputs,stableSalt);
  const seen=new Set();
  a.equal(approval.plan.stages.length,7);
  a.equal(JSON.parse(r.serialize(approval)).schema,'roundclose/round-handoff/v1');
  a.ok(!Object.hasOwn(approval,'routeSha256'));
  const other=book();
  other.save(other.reopen(r.serialize(approval)));
  for(const path of paths) for(const first of modes) for(const third of modes) {
    const s=r.start(review(raw,[first,third],path).inputs,stableSalt);
    const full=path==='reject-all',steps=s.plan.stages;
    a.equal(s.plan.policyDigest,approval.plan.policyDigest);
    a.equal(s.round,approval.round);
    a.match(s.routeSha256,/^[a-f0-9]{64}$/);
    seen.add(s.routeSha256);
    a.deepEqual(steps.map(t=>t.method),['deploy','fund','claim_base','claim_base','reject','reject',
      ...(full?['claim_tranche']:[]),'claim_tranche','close']);
    const end=steps.at(-1);
    a.deepEqual([end.destination,end.amountStroops],full?[null,'0']:[key(0),'1000000']);
    a.deepEqual(steps.filter(t=>t.method.startsWith('claim_')).map(t=>t.destination),
      [key(4),key(6),...(full?[key(4)]:[]),key(6)]);
    a.throws(()=>other.save(other.reopen(r.serialize(s))),{code:'RECOVERY_CONFLICT'});
    noRights(s);
  }
  a.equal(seen.size,8);
});
test('renaming a round is private, changing intended terms cannot overwrite a saved round',()=>{
  const r=book(),raw=manifest();
  const original=r.start(review(raw,modes,paths[0]).inputs,stableSalt),file=r.serialize(original);
  a.doesNotMatch(file,/Private rehearsal|Private row|manifestRaw|artifactRaw|reviewSha256|unsignedXdr|signedTxXdr/);
  const reopened=r.save(r.reopen(file));
  a.equal(reopened.routeSha256,original.routeSha256);
  a.equal(reopened.plan.policyDigest,original.plan.policyDigest);
  a.notEqual(reopened.plan.reviewSha256,original.plan.reviewSha256);
  a.equal(r.serialize(reopened),file);
  for(const patch of [{path:paths[1]},{path:'approve'},{schema:'roundclose/round-handoff/v1'},
    {claimModes:modes.slice().reverse()},{routeSha256:H('changed')},{planningLedger:1001},
    {round:original.round,saltHex:H('different')},{maySend:true}])
    a.throws(()=>r.reopen(alter(file,patch)),{code:'RECOVERY_PACKET'});
  for(const inputs of [review(raw,modes,paths[1]).inputs,review(raw,modes.slice().reverse(),paths[0]).inputs,
    review(raw,modes).inputs,review(manifest('0.55'),modes,paths[0]).inputs]){
    const incoming=r.start(inputs,stableSalt);
    a.equal(incoming.round,original.round);
    a.throws(()=>r.save(incoming),{code:'RECOVERY_CONFLICT'});
  }
  a.equal(r.serialize(r.load(original.round)),file);
  const alternate=r.start(original.inputs,H('different'));
  a.notEqual(alternate.routeSha256,original.routeSha256);
});
test('applying fresh ledger cutoffs preserves both fee payers and requires a new review',()=>{
  for(const path of paths){
    const raw=manifest(),draft=review(raw,modes,path);
    const {next,previous}=proposeDates(draft,{ledger:4500000,hash:H('synthetic header'),closedAtMs:1712345678000});
    a.equal(previous.plan.reviewSha256,draft.plan.reviewSha256);
    a.notEqual(next.plan.policyDigest,draft.plan.policyDigest);
    a.deepEqual(next.inputs.claimModes,modes);
    a.equal(next.plan.path,path);
    a.deepEqual([next.plan.decisionThrough,next.plan.claimThrough,next.plan.requiredLiveUntil],
      [4502400,4503600,4624560]);
    a.equal(next.plan.stages.at(-1).allowed.after,4503600);
    a.throws(()=>proposeDates({...draft,inputs:next.inputs},{ledger:1}),/PLAN_CHANGED/);
    noRights(next.plan);
  }
});
test('a valid practice plan with a capped-out recipient cannot promise two positive bonuses',()=>{
  const raw=manifest('0.5',['0.5','0.2','0.2']);
  a.equal(review(raw,modes).plan.stages.length,7);
  for(const path of paths)a.throws(()=>review(raw,modes,path),{code:'BONUSES'});
  for(const path of ['approve','reject','',null,0])a.throws(()=>review(raw,modes,path),{code:'INTAKE_PATH'});
});
test('reopening every signed fixture prefix identifies the actual fee payer and rejects the beneficiary as a substitute',async()=>{
  for(const path of paths)for(const claimModes of [modes,modes.slice().reverse()]){
    const f=fixture(path,claimModes),r=book(),raw=r.serialize(r.start(f.inputs,f.saltHex));
    const p=f.plan.policy;
    let selected='';
    const deny=()=>a.fail('a read-only test must not request access or a signature');
    const sdk={isConnected:async()=>({isConnected:true}),isAllowed:async()=>({isAllowed:true}),
      getNetwork:async()=>({network:'TESTNET',networkPassphrase:Networks.TESTNET}),
      getAddress:async()=>({address:selected}),requestAccess:deny,signTransaction:deny};
    const wallet=createWallet({provider:()=>sdk}),guard=()=>{};
    for(let i=0;i<=f.rawReceipts.length;i++) {
      const s=r.save(r.reopen(alter(raw,{rawReceipts:f.rawReceipts.slice(0,i)})));
      a.equal(s.completed,i);
      noRights(s);
      if(i===f.rawReceipts.length){
        a.throws(()=>expectedRole(s),/STEP/);
        const bundle=JSON.parse(createStatements().receipts(s));
        a.deepEqual(bundle.rawReceipts,f.rawReceipts);
        a.equal(bundle.path,path);
        a.deepEqual(bundle.claimModes,claimModes);
        a.throws(()=>r.save(r.reopen(raw)),{code:'RECOVERY_CONFLICT'});
        continue;
      }
      const step=f.plan.stages[i],claim=step.method.startsWith('claim_');
      const direct=claim&&claimModes[step.index===0?0:1]==='recipient';
      const payer=i<2?p.sponsor:direct?p.recipients[step.index]:p.reviewers[step.method==='reject'?step.index:0];
      selected=payer;
      a.equal(expectedRole(s).account,payer);
      a.equal(await wallet.access(s,guard),'match');
      selected=claim&&!direct?step.destination:p.reviewers[2];
      await a.rejects(wallet.verify(s,guard),/WALLET_ACCOUNT/);
      a.equal(ceiling(s,i?'0.1':'1.5').feeCapStroops,i?'1000000':'15000000');
      a.throws(()=>ceiling(s,i?'0.1000001':'1.5000001'),/FEE_LIMIT/);
    }
  }
});
