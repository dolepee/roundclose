'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {StrKey, Networks} = require('@stellar/stellar-sdk');
const {inspectDraft, sample} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const policyFiles = require('../app/organizer-policy-artifact.cjs');
const {policyDigest} = require('../app/organizer-testnet-plan.cjs');
const {reviewPlan, verifyReview} = require('../app/organizer-round-intake.cjs');

const J = JSON.stringify;
const hash = value => createHash('sha256').update(value).digest('hex');
// Public test identifiers only. No keys, accounts or credentials are created.
const id = label => StrKey.encodeEd25519PublicKey(createHash('sha256').update(label).digest());
const json = v => J(v, null, 2) + '\n';
function entered({prefix='Tuesday', held=1, amounts=['0.4123456','0.3030303','0.27'],
                  cap='0.62', ending='\n', claim='7041901', decision='7040643', now='7039123',
                  asset=policyFiles.NATIVE}={}) {
  const account = suffix => id(prefix+' public test label '+suffix);
  const fields = {
    title:prefix+' volunteer awards', asset, sponsor:account('sponsor'), cap, now, decision, claim,
    reviewer1:account('review A'), reviewer2:account('review B'), reviewer3:account('review C'),
    csv:['name,address,amount,lane', ...amounts.map((amount,i) => [
      '"Grant, '+(i+1)+'"', account('award '+i), amount, i === held ? 'hold' : 'clear'
    ].join(','))].join(ending)
  };
  return fields;
}
function files(fields=entered()) {
  const {preview, errors} = inspectDraft(fields);
  assert.ok(preview, J(errors));
  const manifestRaw = json(exportPracticeManifest({fields,policy:preview.policy}));
  const artifactRaw = json(policyFiles.fromManifest(manifestRaw));
  return {manifestRaw,artifactRaw,claimModes:['recipient','reviewer-a-relay']};
}
const fails = (fn, code) => assert.throws(fn, error => error.code === code);
function unchanged(x) {
  if (!x || typeof x !== 'object') return;
  assert.equal(Object.isFrozen(x),true);
  for (const value of Object.values(x)) unchanged(value);
}
function alter(raw, change) { const v=JSON.parse(raw); change(v); return json(v); }

test('entered roster, exact decimals, ledger cutoffs and Soroban policy digest follow the canonical exports', () => {
  const input = files(), plan = reviewPlan(input);
  const a = policyFiles.parseArtifact(input.artifactRaw);
  assert.equal(plan.title,'Tuesday volunteer awards');
  assert.equal(plan.network,'Stellar Testnet');
  assert.equal(plan.networkPassphrase,Networks.TESTNET);
  assert.deepEqual(plan.policy,a.policy);
  assert.equal(plan.policyDigest,policyDigest(a.policy));
  assert.equal(plan.manifestRawSha256,hash(input.manifestRaw));
  assert.equal(plan.artifactRawSha256,hash(input.artifactRaw));
  assert.equal(plan.artifactBodySha256,a.artifactSha256);
  assert.equal(plan.poolStroops,'9853759');
  assert.equal(plan.capStroops,'6200000');
  assert.deepEqual(plan.policy.baseline,['4123456','3030303','2700000']);
  assert.deepEqual([plan.planningLedger,plan.decisionThrough,plan.claimThrough,plan.requiredLiveUntil],
    [7039123,7040643,7041901,7162861]);
  assert.equal(plan.unclaimedIndex,2);
  assert.equal(plan.unclaimedIsIntentOnly,true);
  assert.equal(plan.conditionalRefundStroops,'2700000');
  assert.deepEqual(plan.stages.map(t=>t.ordinal),[0,1,2,3,4,5,6]);
  assert.deepEqual(plan.stages.map(t=>t.method),['deploy','fund','claim_base','approve','approve','claim_tranche','close']);
  assert.deepEqual(plan.stages.map(t=>t.index),[null,null,0,0,1,1,null]);
  assert.deepEqual(plan.stages.map(t=>t.amountStroops),['0','9853759','4123456','0','0','3030303','2700000']);
  assert.deepEqual(plan.stages.map(t=>t.allowed.through),[7040642,7040643,7041901,7040643,7040643,7041901,null]);
  assert.deepEqual(plan.stages.map(t=>t.allowed.after),[null,null,null,null,null,null,7041901]);
  assert.equal(plan.stages[1].destinationKind,'future-round');
  assert.equal(plan.stages[1].destination,null);
  assert.equal(plan.stages[6].destination,plan.policy.sponsor);
  assert.equal(plan.stages[6].actor,plan.policy.reviewers[0]);
  assert.equal(plan.stages[0].argumentList[0].value,plan.policyDigest);
  for (const i of [3,4]) {
    assert.equal(plan.stages[i].authorization,'reviewer-only');
    assert.deepEqual(plan.stages[i].argumentList,[{type:'address',value:plan.policy.reviewers[i-3]}]);
  }
  const {reviewSha256,...body}=plan;
  assert.equal(reviewSha256,hash(J(body)));
  assert.deepEqual(verifyReview(JSON.parse(J(plan)),input),plan);
  unchanged(plan);
  assert.throws(()=>{ plan.stages[5].amountStroops='0'; },TypeError);
});

test('all four payer choices bind separate input and review digests while each destination is fixed', () => {
  const data=files(), plans=[];
  for (const first of ['recipient','reviewer-a-relay']) for (const second of ['recipient','reviewer-a-relay']) {
    const input={...data,claimModes:[first,second]}, plan=reviewPlan(input);
    plans.push(plan);
    for (const [index,ordinal] of [[0,2],[1,5]]) {
      const s=plan.stages[ordinal],mode=input.claimModes[index];
      assert.equal(s.role,mode);
      assert.equal(s.actor,mode==='recipient'?plan.policy.recipients[index]:plan.policy.reviewers[0]);
      assert.equal(s.feePayer,s.actor);
      assert.equal(s.destination,plan.policy.recipients[index]);
      assert.equal(s.destinationKind,'recipient');
      assert.equal(s.authorization,'none');
      assert.equal(s.amountStroops,plan.policy.baseline[index]);
      assert.deepEqual(s.argumentList,[{type:'u32',value:index}]);
    }
    input.claimModes[0]='changed';
    assert.equal(plan.claimModes[0],first);
    assert.equal(Object.isFrozen(input.claimModes),false);
  }
  for (const [key,count] of [['inputSha256',4],['reviewSha256',4],['policyDigest',1],['manifestRawSha256',1],['artifactRawSha256',1]])
    assert.equal(new Set(plans.map(p=>p[key])).size,count);
  fails(()=>verifyReview(plans[0],{...data,claimModes:['reviewer-a-relay','recipient']}),'REVIEW_MISMATCH');
});

test('distinct variable policies and all supported line endings preserve row order and exact raw file bytes',()=>{
  const a=files(), first=reviewPlan(a);
  for (const ending of ['\n','\r\n','\r']) {
    const input=files(entered({ending})),v=reviewPlan(input);
    assert.equal(v.policyDigest,first.policyDigest);
    assert.equal(v.manifestRawSha256,hash(input.manifestRaw));
    assert.equal(v.manifestRawSha256===first.manifestRawSha256,ending==='\n');
  }
  for (const key of ['manifestRaw','artifactRaw']) {
    const next={...a,[key]:' \r\n'+a[key]}, v=reviewPlan(next);
    assert.equal(v.policyDigest,first.policyDigest);
    assert.notEqual(v.inputSha256,first.inputSha256);
    assert.notEqual(v.reviewSha256,first.reviewSha256);
    fails(()=>verifyReview(first,next),'REVIEW_MISMATCH');
  }
  const changed=files(entered({prefix:'Friday',amounts:['12.1','1.0000001','4.74'],cap:'13.8'}));
  const other=reviewPlan(changed);
  assert.notEqual(other.policyDigest,first.policyDigest);
  assert.equal(other.policyDigest,policyDigest(other.policy));
  assert.equal(other.poolStroops,'178400001');
  assert.equal(other.stages[6].amountStroops,'47400000');
  fails(()=>reviewPlan({...a,artifactRaw:changed.artifactRaw}),'POLICY_MISMATCH');
  fails(()=>reviewPlan({...a,manifestRaw:changed.manifestRaw}),'POLICY_MISMATCH');
});

test('noncanonical, duplicate, altered, incomplete or mislabeled file contents fail without echoing pasted input',()=>{
  const x=files();
  const badManifest=[
    '',null,'{',' '.repeat(40000)+x.manifestRaw,
    x.manifestRaw.replace('{','{"schema":"hidden",'),
    x.manifestRaw.replace('Tuesday','Tuesd\\u0061y'),
    alter(x.manifestRaw,v=>v.schema='other'),
    alter(x.manifestRaw,v=>v.policySha256='0'.repeat(64)),
    alter(x.manifestRaw,v=>v.draft.fields.now='1'),
    alter(x.manifestRaw,v=>v.draft.fields.csv+='\n'),
    alter(x.manifestRaw,v=>v.draft.provenance='fictional-example'),
    alter(x.manifestRaw,v=>v.sideEffect=true)
  ];
  for (const manifestRaw of badManifest) fails(()=>reviewPlan({...x,manifestRaw}),'INVALID_MANIFEST');
  const badArtifact=[
    '',null,' {',' '.repeat(40000)+x.artifactRaw,
    x.artifactRaw.replace('{','{"branches":{},'),
    alter(x.artifactRaw,v=>v.policy.baseline[0]='1'),
    alter(x.artifactRaw,v=>v.policy.recipients[0]=v.policy.sponsor),
    alter(x.artifactRaw,v=>v.policy.reviewers[1]=v.policy.reviewers[0]),
    alter(x.artifactRaw,v=>v.policy.recipient_cap='0'),
    alter(x.artifactRaw,v=>v.policy.claim_end=v.policy.decision_end),
    alter(x.artifactRaw,v=>v.branches.rows[1].approval='0'),
    alter(x.artifactRaw,v=>v.network='another-network'),
    alter(x.artifactRaw,v=>v.authority=true)
  ];
  for (const artifactRaw of badArtifact) fails(()=>reviewPlan({...x,artifactRaw}),'INVALID_ARTIFACT');
  const artifact=JSON.parse(x.artifactRaw);
  for(const origin of ['fictional-example','retrospective-example'])
    fails(()=>reviewPlan({...x,artifactRaw:json(policyFiles.createArtifact(artifact.policy,origin))}),'POLICY_MISMATCH');
  assert.throws(()=>reviewPlan({...x,artifactRaw:'private marker'}),e=>!e.message.includes('private marker'));
});

test('valid wider, differently held, non-native and example plans stay available for planning only',()=>{
  const inputs=[
    entered({amounts:['2','1'],cap:'4'}),
    entered({amounts:Array(16).fill('1'),cap:'3'}),
    entered({held:0,cap:'1'}),entered({held:2,cap:'1'}),
    entered({asset:StrKey.encodeContract(createHash('sha256').update('different asset').digest())}),
    {...entered(),sponsor:sample.sponsor}, sample,
    entered({amounts:Array(3).fill('320000000000'),cap:'525000000000'}),
    entered({now:'4294700000',decision:'4294790000',claim:'4294890000'})
  ];
  for (const fields of inputs) {
    const x=files(fields);
    assert.deepEqual(policyFiles.fromManifest(x.manifestRaw),JSON.parse(x.artifactRaw));
    fails(()=>reviewPlan(x),'UNSUPPORTED_PLAN');
  }
});

test('ledger boundaries and integer stroops remain exact beyond floating point precision',()=>{
  const fields=entered({amounts:['1000000000.0000001','0.0000001','0.0000001'],cap:'1000000001',
    now:'4294700000',decision:'4294790000',claim:String(0xffffffff-120960)});
  const plan=reviewPlan(files(fields));
  assert.equal(plan.poolStroops,'10000000000000003');
  assert.equal(plan.stages[5].amountStroops,'1');
  assert.equal(plan.requiredLiveUntil,0xffffffff);
  assert.equal(plan.policyDigest,policyDigest(plan.policy));
});

test('inputs reject accidental fields, side-effectful accessors, sparse or augmented mode lists and missing choices',()=>{
  const x=files();
  for(const v of [null,{},[],{...x,round:id('unsupported')},{...x,authority:true}])
    fails(()=>reviewPlan(v),'INTAKE_INPUTS');
  const more=['recipient','recipient'];more.other='reviewer-a-relay';
  const sparse=['recipient'];sparse.length=2;
  const hidden=['recipient','recipient'];hidden[Symbol('extra')]='term';
  for(const claimModes of [null,[],{},'recipient',sparse,more,hidden,['recipient'],['recipient','reviewer'],
    ['recipient','recipient','recipient'],['relay','recipient'],[0,'recipient']])
    fails(()=>reviewPlan({...x,claimModes}),'CLAIM_MODES');
  let calls=0;
  const field={...x};Object.defineProperty(field,'artifactRaw',{get(){calls++;return x.artifactRaw;}});
  fails(()=>reviewPlan(field),'INTAKE_INPUTS');
  const modes=['recipient','recipient'];Object.defineProperty(modes,'1',{get(){calls++;return 'recipient';}});
  fails(()=>reviewPlan({...x,claimModes:modes}),'CLAIM_MODES');
  assert.equal(calls,0);
});

test('independent reproduction rejects changes to stage and policy terms even after recomputing the displayed checksum',()=>{
  const x=files(),r=reviewPlan(x);
  for (const change of [
    p=>p.stages[5].actor=p.policy.recipients[1],p=>p.stages[2].destination=p.policy.sponsor,
    p=>p.stages[5].role='recipient',p=>p.stages[5].argumentList[0].value=0,
    p=>p.stages[3].index=-0,p=>p.stages[2].amountStroops='1',p=>p.stages[6].allowed.after--,
    p=>p.stages[6].condition='always',p=>p.stages.reverse(),p=>p.stages.pop(),p=>p.stages[6].feePayer=p.policy.sponsor,
    p=>p.policy.recipients.reverse(),p=>p.claimModes.reverse(),p=>p.manifestRawSha256='a'.repeat(64),
    p=>p.policyDigest='b'.repeat(64),p=>p.paymentAuthority=true,p=>p.round=id('unauthorized'),p=>p.receiptCount=7
  ]) {
    const t=structuredClone(r); change(t);
    const {reviewSha256,...body}=t;
    t.reviewSha256=hash(J(body));
    fails(()=>verifyReview(t,x),'REVIEW_MISMATCH');
  }
  const extra=structuredClone(r);
  Object.defineProperty(extra.stages[5],'override',{value:true});
  fails(()=>verifyReview(extra,x),'REVIEW_MISMATCH');
  const hidden=structuredClone(r);let called=false;
  Object.defineProperty(hidden,'title',{get(){called=true;return r.title;}});
  fails(()=>verifyReview(hidden,x),'REVIEW_MISMATCH');
  assert.equal(called,false);
});

test('a verified display never grants action, account, receipt, or live-state authority',()=>{
 const x=files(), v=verifyReview(reviewPlan(x),x);
 assert.equal(v.offlineOnly,true); assert.equal(v.receiptCount,0); assert.equal(v.round,null);
 for (const key of ['ACTUAL_ENABLED','transportEnabled','currentAuthority','ownershipVerified','currentEligibilityVerified',
   'liveStateVerified','receiptProvenanceVerified','paymentAuthority','mayAdvance','mayQuote','mayPrepare',
   'maySimulate','maySign','maySend','mayDeploy','mayFund']) assert.equal(v[key],false);
 for (const key of ['saltHex','unsignedXdr','txHash','signature','manifestRaw','artifactRaw']) assert.equal(key in v,false);
});
