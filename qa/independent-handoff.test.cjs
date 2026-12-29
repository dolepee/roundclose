'use strict';
const test = require('node:test');
const a = require('node:assert/strict');
const {fixture,scenario} = require('./independent-receipts-fixture.cjs');
const {J,digest,refuses,memory,book,alter,supplied,observe,reconcile,ready,next} =
  require('./independent-handoff-fixture.cjs');
const {createRecovery} = require('../app/round-recovery.cjs');
const {SCHEMA,LOCAL,LAST,LIMIT} = require('../app/round-independent-files.cjs');
const {choices} = require('../app/round-independent.cjs');
const {deriveRound} = require('../app/round-tx.cjs');

function inert(s) {
  a.ok(Object.isFrozen(s) && Object.isFrozen(s.plan) && Object.isFrozen(s.rawReceipts));
  for (const k of ['ACTUAL_ENABLED','mayQuote','mayPrepare','maySign','maySend','mayAdvance','retryAllowed',
    'replacementAllowed','currentAuthority','paymentAuthority','transportEnabled','currentEligibilityVerified',
    'ownershipVerified','ledgerEntryInclusionProven','receiptProvenanceVerified','liveStateVerified'])
    a.equal(s[k],false,k);
}
const branch = scenario(), reject = branch('YNN'), approve = branch('YNY');
for (const [f,votes,count,decision] of [[reject,'YNN',10,'Rejected'],[approve,'YNY',9,'Approved']]) {
  test('independent '+votes+' sequential profiles carry confirmed receipts through close and reopen in a fifth profile',()=>{
    const profiles = {sponsor:memory(),A:memory(),B:memory(),C:memory(),archive:memory()};
    const actors = ['sponsor','sponsor','A','B','A','A','C','A','A','A'];
    const who = {sponsor:f.plan.policy.sponsor,A:f.plan.policy.reviewers[0],
      B:f.plan.policy.reviewers[1],C:f.plan.policy.reviewers[2]};
    const histories = new Set();
    let file = null, roundId, attempts = 0;
    for (let i=0;i<count;i++) {
      const name = actors[i], profile = profiles[name], r = book(profile);
      const {reads,writes} = profile;
      const opened = file ? r.reopen(file) : r.start(f.inputs,f.saltHex);
      a.equal(profile.reads,reads);a.equal(profile.writes,writes);
      a.equal(opened.reconciled,false);a.equal(opened.pending,null);a.equal(opened.selection,null);
      a.equal(opened.completed,i);inert(opened);
      if (!file) roundId = opened.roundIdentitySha256;
      a.equal(opened.roundIdentitySha256,roundId);
      a.equal(opened.plan.reviewSha256,f.plan.reviewSha256);
      histories.add(opened.historySha256);
      const saved = r.save(opened), checked = reconcile(r,saved);
      if (i === 6) {
        a.equal(name,'C');a.equal(reads,0);a.equal(writes,0);
        const state = checked.proof.state;
        a.deepEqual([state.approvals,state.rejections,state.base_paid,state.total_paid,state.decision],
          [1,2,5,'6000000',['Pending']]);
        a.deepEqual(choices(checked.plan,state,i,1800).map(t=>[t.method,t.index,t.actor]),
          [['approve',2,who.C],['reject',2,who.C]]);
      }
      const {selected,q,raw,original} = next(r,checked,f);
      a.equal(selected.selection.actor,who[name]);a.equal(q.feePayer,who[name]);
      const reserved = original();
      a.equal(r.load(f.round).pending.sent,false);
      a.equal(reserved.pending.historySha256,opened.historySha256);
      a.equal(reserved.pending.actionSha256,digest(selected.selection));
      refuses(()=>r.serialize(reserved),'UNRESOLVED');
      const sent = r.markSent(reserved);
      a.equal(r.load(f.round).pending.sent,true);
      attempts++;
      const done = r.append(sent,raw);
      a.equal(done.selection,null);a.equal(done.pending,null);a.equal(done.reconciled,false);
      refuses(()=>r.serialize(done),'OBSERVATION');
      const confirmed = reconcile(r,done);
      a.equal(confirmed.reconciled,true);inert(confirmed);
      file = r.serialize(confirmed);
      a.equal(file,r.serialize(r.load(f.round)));
      a.equal(file,supplied(f,i+1));
      a.doesNotMatch(file,/Fictional independent|Synthetic |manifestRaw|artifactRaw|unsignedXdr|walletSession|pending|selection|reconciled|journalSha256/);
      a.equal(JSON.parse(file).schema,SCHEMA);
      a.equal(profile.map.size,1);
      a.ok(profile.map.has(LOCAL+'/'+f.round));
    }
    a.equal(attempts,count);a.equal(histories.size,count);
    const r = book(profiles.archive), reopened = r.save(r.reopen(file));
    a.equal(reopened.reconciled,false);
    const final = reconcile(r,reopened);
    a.equal(final.completed,count);a.equal(final.proof.state.closed,true);
    a.equal(final.proof.state.decision[0],decision);
    a.deepEqual(final.rawReceipts,f.rawReceipts);
    a.deepEqual([final.proof.state.total_paid,final.proof.state.total_refunded],['9000000','0']);
    a.equal(final.proof.stages.at(-1).amountStroops,'0');
    a.deepEqual(choices(final.plan,final.proof.state,count,3220),[]);
    refuses(()=>r.select(final,final.proof.history.at(-1),3220),'SELECTION');
    a.equal(r.serialize(final),file);
    if (count === 10) {
      const bytes = Buffer.byteLength(file);
      a.ok(bytes > 30000 && bytes < LIMIT,'ten actual synthetic SDK receipts fit in one untruncated packet');
    }
  });
}
test('the same funded policy distinguishes competing votes, changes of order, identical lookups and strict extensions',()=>{
  const store = memory(), r = book(store);
  const tie = ready(r,reject,6), before = r.serialize(tie);
  const q = r.reopen(supplied(approve,7)), other = r.reopen(supplied(reject,7));
  a.equal(q.roundIdentitySha256,other.roundIdentitySha256);
  a.notEqual(q.historySha256,other.historySha256);
  const first = JSON.parse(reject.rawReceipts[0]);
  first.id += 100;
  first.result.latestLedger++;
  first.result.latestLedgerCloseTime = String(BigInt(first.result.latestLedgerCloseTime)+5n);
  const changed = {...reject,rawReceipts:[J(first),...reject.rawReceipts.slice(1)]};
  const equivalent = r.reopen(supplied(changed,6));
  a.equal(equivalent.historySha256,tie.historySha256);
  const writes = store.writes;
  a.equal(r.serialize(r.save(equivalent)),before);a.equal(store.writes,writes);
  const extended = r.save(r.reopen(supplied(changed,7)));
  a.equal(extended.rawReceipts[0],reject.rawReceipts[0]);
  a.equal(extended.historySha256,other.historySha256);
  a.equal(extended.reconciled,false);
  refuses(()=>r.save(q),'CONFLICT');refuses(()=>r.save(r.reopen(before)),'CONFLICT');
  refuses(()=>r.save(r.reopen(supplied(approve,9))),'CONFLICT');
  refuses(()=>r.save(r.reopen(supplied(branch('YNN',{order:['A','B','base0','base2','C','bonus0','bonus2']})))),'CONFLICT');
  refuses(()=>r.serialize(tie),'STALE');
  a.throws(()=>r.reconcile(extended,observe(tie),observe(tie).checkedAtMs));
  const complete = r.save(r.reopen(supplied(reject)));
  a.equal(complete.completed,10);
});
test('redaction survives re-import, malformed, oversized, unconfirmed and cross-schema files refuse before storage',()=>{
  const store = memory(), r = book(store), file = supplied(reject,2), doc = JSON.parse(file);
  const intro = r.reopen(file);
  a.notEqual(intro.plan.title,reject.plan.title);
  a.equal(intro.plan.reviewSha256,reject.plan.reviewSha256);
  a.equal(intro.selection,null);a.equal(intro.reconciled,false);
  for (const patch of [{schema:'roundclose/round-handoff/v4'},{schema:'roundclose/round-handoff/v2'},
    {network:'Stellar Public Network'},{path:'reject-all'},{round:fixture().round},{saltHex:digest('other')},
    {policyDigest:digest('other')},{historySha256:digest('other')},{roundIdentitySha256:digest('other')},
    {policy:{...doc.policy,reviewers:[...doc.policy.reviewers].reverse()}},{planningLedger:1201},
    {claimModes:['recipient','reviewer-a-relay']},{selection:{}},{pending:null},{anchor:{}},{reconciled:true},
    {maySend:true},{walletAccess:true},{rawReceipts:[]},{rawReceipts:null},{rawReceipts:['missing']},
    {rawReceipts:[...reject.rawReceipts,reject.rawReceipts[0]]},{rawReceipts:[doc.rawReceipts[1]]},
    {rawReceipts:[...doc.rawReceipts].reverse()}]) a.throws(()=>r.reopen(alter(file,patch)));
  for (const raw of [null,'','{',file+' {}',' '.repeat(LIMIT+1),file.replace('{','{"network":"Stellar Testnet",'),
    file.replace(doc.packageSha256,digest('other')),file + 'é'.repeat(LIMIT/2)]) refuses(()=>r.reopen(raw),'PACKET');
  const wrong = {...intro};
  refuses(()=>r.assertSession(wrong),'STALE');refuses(()=>r.save(wrong),'STALE');
  a.equal(store.reads,0);a.equal(store.writes,0);
});
test('v1 and both v2 paths keep their own files and cannot take over an existing independent journal in either direction',()=>{
  a.equal(LAST,'roundclose/last-round/v3');
  for (const path of [null,'reject-all','reject-residual']) for (const first of ['legacy','v3']) {
    const store = memory(), r = book(store), legacy = createRecovery({storage:store,deriveRound});
    const {path:unused,...inputs} = reject.inputs;
    const old = legacy.start(path?{...inputs,path}:inputs,reject.saltHex);
    const candidate = r.start(reject.inputs,reject.saltHex);
    const file = legacy.serialize(old);
    a.equal(old.round,candidate.round);a.equal(old.plan.policyDigest,candidate.plan.policyDigest);
    refuses(()=>r.reopen(file),'SCHEMA');
    refuses(()=>legacy.reopen(supplied(reject,2)),'PACKET');
    const [a1,s1,a2,s2] = first === 'legacy' ? [legacy,old,r,candidate] : [r,candidate,legacy,old];
    const saved = a1.save(s1);
    const before = [...store.map.entries()];
    refuses(()=>a2.save(s2),'CONFLICT');refuses(()=>a2.load(s2.round),'CONFLICT');
    a.deepEqual([...store.map.entries()],before);
    a.equal(a1.assertCurrent(saved),saved);
    if (first === 'legacy') a.equal(legacy.serialize(saved),file);
  }
});
test('only closed state is terminal, including unresolved disagreement, a single missing bonus or a second roster',()=>{
  for (const [f,paid,returned,decision] of [[branch('YN'),'6000000','3000000','Expired'],
    [branch('YNN',{skipBonus0:true}),'8000000','1000000','Rejected'],
    [branch('YN',{skipBase2:true}),'4000000','5000000','Expired'],
    [fixture('NYN',{alternate:true}),'6000000','0','Rejected']]) {
    const r = book(), end = ready(r,f,f.rawReceipts.length), out = r.serialize(end);
    const {state} = end.proof;
    a.deepEqual([state.decision[0],state.total_paid,state.total_refunded,state.closed],[decision,paid,returned,true]);
    a.equal(end.proof.stages.at(-1).destination,returned==='0'?null:f.plan.policy.sponsor);
    a.equal(JSON.parse(out).rawReceipts.length,f.rawReceipts.length);inert(end);
  }
});
