'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {xdr, Address, StrKey, Networks, scValToNative: to} = require('@stellar/stellar-sdk');
const {inspectDraft} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const {fromManifest, NATIVE} = require('../app/organizer-policy-artifact.cjs');
const {reviewPlan} = require('../app/organizer-round-intake.cjs');
const {keys: contractKeys} = require('../app/public-native-round-readonly.cjs');
const observe = require('../app/round-observe.cjs');

// Only the published SBR7Q header pair, WASM and native asset rows are historical.
// Account, configuration, plan, instance and balance inputs below are synthetic.
// None of these synthetic rows assert ledger inclusion or a real round.
const fixture = require('../evidence/sbr7q/final-state-derived.json');
const J = JSON.stringify, B = v => v.toXDR('base64');
const hash = s => createHash('sha256').update(s).digest();
const id = name => StrKey.encodeEd25519PublicKey(hash('example public address ' + name));
const round = StrKey.encodeContract(hash('example observed round'));
const k = contractKeys(round), L = fixture.batch.result.latestLedger;
const networkRaw = J({jsonrpc:'2.0',id:1,result:{passphrase:Networks.TESTNET,protocolVersion:30}});
const checkpointRaw = J({...fixture.checkpoint,id:3}), horizonRaw = J(fixture.horizon);
const closedAtMs = Date.parse(fixture.horizon.closed_at);
const clock = {networkRaw, checkpointRaw, horizonRaw, nowMs:closedAtMs + 2000};
const closedAtLedger = L - 100;
const maxTtl = 3110400, max = (1n << 63n) - 1n;
const sc = xdr.ScVal;
const u64 = s => sc.scvU64(xdr.Uint64.fromString(String(s)));
const addr = id => new Address(id).toScVal();
const X = xdr.LedgerEntryData;
const decode = row => X.fromXDR(row.xdr, 'base64');
const policyNumbers = ['0.4000001','0.3000002','0.2000003'];

function makePlan(closed, modes = ['reviewer-a-relay','recipient'], amounts = policyNumbers) {
  const fields = {title:'Cross-team awards', asset:NATIVE, sponsor:id('sponsor'), now:String(L - 5000),
    cap:'0.6', reviewer1:id('a'), reviewer2:id('b'), reviewer3:id('c'),
    decision:String(closed ? L - 1300 : L + 2400), claim:String(closed ? closedAtLedger : L + 3600),
    csv:['name,address,amount,lane',...amounts.map((s,i) =>
      ['Team '+i,id('recipient '+i),s,i === 1 ? 'hold' : 'clear'].join(','))].join('\n')};
  const {preview} = inspectDraft(fields);
  const manifestRaw = J(exportPracticeManifest({fields,policy:preview.policy}));
  const artifact = fromManifest(manifestRaw);
  return {plan:reviewPlan({manifestRaw,artifactRaw:J(artifact),claimModes:modes}),
    bonus:artifact.branches.rows.map(r => r.rejectionBonus)};
}
function plainRow(key, value) {
  return {key, xdr:B(value), lastModifiedLedgerSeq:L - 5001, extXdr:'AAAAAA=='};
}
function accountRow(id, {balance=100000000n, sequence=40000000001n, buying=31n, selling=67n,
  thresholds=[1,0,0,0], sponsored=1, sponsoring=2}={}) {
  const accountId = new Address(id).toScAddress().accountId;
  const v2 = new xdr.AccountEntryExtensionV2({numSponsored:sponsored,numSponsoring:sponsoring,
    signerSponsoringIDs:[],ext:xdr.AccountEntryExtensionV2Ext.v0()});
  const v1 = new xdr.AccountEntryExtensionV1({liabilities:new xdr.Liabilities({buying,selling}),
    ext:xdr.AccountEntryExtensionV1Ext.v2(v2)});
  return plainRow(B(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId}))),
    X.account(new xdr.AccountEntry({accountId,balance,seqNum:sequence,numSubEntries:1,inflationDest:null,
      flags:0,homeDomain:'',thresholds:new xdr.Thresholds(Buffer.from(thresholds)),signers:[],
      ext:xdr.AccountEntryExt.v1(v1)})));
}
function configRow(maxEntryTtl=maxTtl) {
  const settings = new xdr.StateArchivalSettings({maxEntryTtl, minTemporaryTtl:720, minPersistentTtl:120960,
    persistentRentRateDenominator:1215n,tempRentRateDenominator:2430n,maxEntriesToArchive:1000,
    liveSorobanStateSizeWindowSampleSize:30,liveSorobanStateSizeWindowSamplePeriod:64,
    evictionScanSize:500000,startingEvictionScanLevel:7});
  const key = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({
    configSettingId:xdr.ConfigSettingId.configSettingStateArchival}));
  return plainRow(B(key), X.configSetting(xdr.ConfigSettingEntry.configSettingStateArchival(settings)));
}
function rowAt(v, name) {
  return v.map.find(e => to(e.key) === name);
}
function make(n, modes) {
  const {plan,bonus} = makePlan(n === 7,modes), p = plan.policy;
  const [code, asset, instance, balance] = structuredClone(fixture.batch.result.entries);
  const entries = [code,asset,...[p.sponsor,...p.recipients,...p.reviewers].map(id => accountRow(id)),configRow()];
  code.liveUntilLedgerSeq = n === 0 ? L + 500 : plan.requiredLiveUntil;
  if (n >= 1) {
    const d = decode(instance);
    d.contractData.contract = new Address(round).toScAddress();
    const [b,q,pool,s] = d.contractData.val.instance.storage;
    b.val = sc.scvVec(bonus.map(u64));
    pool.val = u64(plan.poolStroops);
    for (const [key,val] of Object.entries({baseline:sc.scvVec(p.baseline.map(u64)),
      decision_end:sc.scvU32(p.decision_end), claim_end:sc.scvU32(p.claim_end), recipient_cap:u64(p.recipient_cap),
      recipients:sc.scvVec(p.recipients.map(addr)), reviewers:sc.scvVec(p.reviewers.map(addr)), sponsor:addr(p.sponsor)})) {
      rowAt(q.val,key).val=val;
    }
    for (const [key,val] of Object.entries({
      approvals:sc.scvU32([0,0,0,0,1,3,3,3][n]),base_paid:sc.scvU32(n >= 3 ? 1 : 0),
      closed:sc.scvBool(n === 7), decision:sc.scvVec([sc.scvSymbol(n < 5 ? 'Pending' : 'Approved')]),
      funded:sc.scvBool(n >= 2),total_paid:u64([0,0,0,4000001,4000001,4000001,7000003,7000003][n]),
      total_refunded:u64(n === 7 ? 2000003 : 0),tranche_paid:sc.scvU32(n >= 6 ? 2 : 0)
    })) rowAt(s.val,key).val=val;
    entries.push({...instance,key:k.round,xdr:B(d),liveUntilLedgerSeq:plan.requiredLiveUntil,lastModifiedLedgerSeq:L - 1});
  }
  if (n >= 2) {
    const d = decode(balance);
    d.contractData.key = k.balanceKey;
    const lo = [0n,0n,9000006n,5000005n,5000005n,5000005n,2000003n,0n][n];
    rowAt(d.contractData.val,'amount').val = sc.scvI128(new xdr.Int128Parts({hi:0n,lo}));
    entries.push({...balance,key:k.balance,xdr:B(d),lastModifiedLedgerSeq:[4,5].includes(n) ? L - 5 : L - 1});
  }
  return {...clock,round,completed:n,plan,batchRaw:J({jsonrpc:'2.0',id:2,result:{latestLedger:L,entries}})};
}
const inputs = Array.from({length:8}, (_,n) => make(n));
function change(input, key, fn) {
  const obj = JSON.parse(input[key]); fn(obj);
  return {...input,[key]:J(obj)};
}
const mutate = (x,fn) => change(x,'batchRaw',doc => fn(doc.result.entries));
function patchRow(x,key,fn) {
  return mutate(x,rows => {
    const row = rows.find(v=>v.key===key), v = decode(row);
    fn(v); row.xdr=B(v);
  });
}
function replaceAccount(input,id,opts) {
  const replacement = accountRow(id,opts);
  return mutate(input,rows => { rows[rows.findIndex(e=>e.key===replacement.key)] = replacement; });
}
function rejects(input, code) {
  a.throws(() => observe.inspect(input), e => code ? e.code===code : !!e.code);
}

test('historical Testnet checkpoint and Horizon point agree at exact freshness boundaries', () => {
  for (const delta of [-2000,35000]) {
    a.deepEqual(observe.inspectClock({...clock,nowMs:closedAtMs+delta}),
      {ledger:L, hash:fixture.horizon.hash, closedAtMs});
  }
  for (const delta of [-2001,35001]) rejects({...inputs[0],nowMs:closedAtMs+delta}, 'STALE_OBSERVATION');
  const altered = [
    ['networkRaw',x=>x.result.passphrase=Networks.PUBLIC],
    ['networkRaw',x=>x.result.protocolVersion=29],
    ['networkRaw',x=>x.result.friendbotUrl='other'],
    ['networkRaw',x=>x.id=2],
    ['checkpointRaw',x=>x.result.latestLedger++],
    ['checkpointRaw',x=>x.result.ledgers[0].hash='0'.repeat(64)],
    ['checkpointRaw',x=>x.result.ledgers[0].ledgerCloseTime='1'],
    ['checkpointRaw',x=>x.result.ledgers[0].headerXdr+='='],
    ['checkpointRaw',x=>x.result.ledgers[0].metadataXdr='AAAA'],
    ['horizonRaw',x=>x.base_reserve_in_stroops++],
    ['horizonRaw',x=>x.prev_hash='0'.repeat(64)],
    ['horizonRaw',x=>x.closed_at='2026-01-01T00:00:00Z'],
    ['horizonRaw',x=>x.sequence--],
    ['horizonRaw',x=>x._embedded={records:[]}]
  ];
  for (const [key,fn] of altered) a.throws(() => observe.inspectClock(change(clock,key,fn)));
  a.throws(() => observe.network(networkRaw.replace('"id":1','"id":1,"id":1')));
  a.throws(() => observe.network(networkRaw.replace('"id":1','"id":1.00000000000000001')));
  a.throws(() => observe.ledger(inputs[1].batchRaw.replace('"id":2','"id":3')));
  rejects(change(inputs[1],'batchRaw',d=>d.result.latestLedger--), 'DIFFERENT_LEDGERS');
});

test('dynamic plan observes all eight exact states, two zero-transfer votes and conditional refund', () => {
  for (const input of inputs) {
    const n = input.completed, keys = observe.keys(input), rows = JSON.parse(input.batchRaw).result.entries;
    a.equal(keys.length,12);
    a.equal(new Set(keys).size,12);
    a.deepEqual(keys.slice(0,4),[k.code,k.asset,k.round,k.balance]);
    a.equal(rows.length,Math.min(10+n,12));
    a.equal(observe.ledger(input.batchRaw),L);
    const v = observe.inspect(input);
    a.equal(v.reviewSha256,input.plan.reviewSha256);
    a.equal(v.policyDigest,input.plan.policyDigest);
    a.equal(v.round, round);
    a.equal(v.completed,n);
    a.equal(v.state?.approvals ?? null,[null,0,0,0,1,3,3,3][n]);
    a.equal(v.state?.total_paid ?? null,[null,'0','0','4000001','4000001','4000001','7000003','7000003'][n]);
    a.equal(v.state?.total_refunded ?? null,n ? n===7 ? '2000003' : '0' : null);
    a.equal(v.remainingStroops,[null,'0','9000006','5000005','5000005','5000005','2000003','0'][n]);
    a.equal(v.nativeBalanceStroops, n < 2 ? null : v.remainingStroops);
    a.equal(v.storageCoverageAtCapture, n>0);
    a.equal(v.instanceUntil,n ? input.plan.requiredLiveUntil : null);
    a.equal(v.balanceModifiedLedger,n<2 ? null : [4,5].includes(n) ? L-5 : L-1);
    a.equal(v.instanceModifiedLedger,n ? L-1 : null);
    a.ok(Object.isFrozen(v) && Object.isFrozen(v.accounts[0].thresholds) && Object.isFrozen(keys));
    a.ok(observe.isObservation(v));
    a.ok(!observe.isObservation({...v}));
    for (const flag of ['currentAuthority','paymentAuthority','maySign','maySend','ownershipVerified',
      'priorInstanceAbsenceProven','receiptProvenanceVerified','ledgerEntryInclusionProven','independentOperatorsVerified']) {
      a.equal(v[flag],false);
    }
  }
  const ordered = observe.inspect(inputs[6]);
  a.deepEqual(observe.inspect(mutate(inputs[6],r=>r.reverse())),ordered);
});

test('wrong plan, roster, order, round, collision, missing, duplicate and changed stage refuse', () => {
  const x=inputs[4];
  rejects({...x,plan:structuredClone(x.plan)});
  rejects({...x,round:NATIVE});
  rejects({...x,round:fixture.round});
  rejects({...x,completed:3}, 'INSTANCE_POLICY_OR_STATE');
  rejects({...x,completed:5}, 'INSTANCE_POLICY_OR_STATE');
  rejects({...x,plan:makePlan(false,undefined,['0.4000002','0.3000001','0.2000003']).plan});
  for (const n of [-0,-1,1.5,8,'4']) rejects({...x,completed:n},'COMPLETED');
  rejects({...inputs[1],completed:0},'EXPECTED_ENTRY_COUNT');
  rejects({...inputs[2],completed:1},'EXPECTED_ENTRY_COUNT');
  rejects({...inputs[0],completed:1},'EXPECTED_ENTRY_COUNT');
  rejects(mutate(x,rows=>rows.pop()));
  rejects(mutate(x,rows=>rows[1]=rows[0]),'UNKNOWN_OR_DUPLICATE_KEY');
  rejects(mutate(x,rows=>rows[2].xdr=rows[3].xdr),'ACCOUNT_ID_OR_SEQUENCE');
  rejects(mutate(x,rows=>rows[2].extXdr='AAAAAA== '),'XDR_ENCODING');
  rejects(mutate(x,rows=>rows[1].lastModifiedLedgerSeq=L+1),'LEDGER_ENTRY');
  rejects(mutate(x,rows=>rows[3].liveUntilLedgerSeq=L+1),'LEDGER_ENTRY_FIELDS');
});

test('funding needs observed coverage for code and instance separately, bounded by archival rules', () => {
  const x=inputs[1], target=x.plan.requiredLiveUntil;
  for (const key of [k.code,k.round]) {
    rejects(mutate(x,rows=>rows.find(v=>v.key===key).liveUntilLedgerSeq=target-1), 'CODE_AND_INSTANCE_LIFETIME');
    rejects(mutate(x,rows=>rows.find(v=>v.key===key).liveUntilLedgerSeq=L+maxTtl), 'ENTRY_LIFETIME');
    a.equal(observe.inspect(mutate(x,rows=>rows.find(v=>v.key===key).liveUntilLedgerSeq=L+maxTtl-1))
      .storageCoverageAtCapture,true);
  }
  rejects(mutate(x,rows=>rows[9]=configRow(target-L)),'ARCHIVAL_WINDOW');
  rejects(mutate(x,rows=>delete rows[0].liveUntilLedgerSeq),'LEDGER_ENTRY_FIELDS');
  rejects(mutate(inputs[0],rows=>rows[0].liveUntilLedgerSeq=L-1),'ENTRY_LIFETIME');
  rejects(mutate(inputs[2],rows=>rows.find(v=>v.key===k.balance).liveUntilLedgerSeq=L-1),'ENTRY_LIFETIME');
  rejects(patchRow(x,k.code,v=>v.contractCode.code[100]^=1),'WASM');
  rejects(patchRow(x,k.asset,v=>v.contractData.contract=new Address(round).toScAddress()),'CONTRACT_DATA_ID');
  rejects(patchRow(x,k.asset,v=>v.contractData.val.instance.storage[1].val=sc.scvVec([sc.scvSymbol('Other')])),
    'NATIVE_IDENTITY');
});

test('reserve sponsorship, liabilities, thresholds, fee-payer changes and recipient capacity use integer stroops', () => {
  const x=inputs[0], p=x.plan.policy;
  const v=observe.inspect(x), [sponsor]=v.accounts;
  a.equal(v.baseReserveStroops,'5000000');
  a.deepEqual(v.accounts.map(r=>r.id),[p.sponsor,...p.recipients,...p.reviewers]);
  a.equal(sponsor.reserveUnits,'4');
  a.equal(sponsor.minimumReserveStroops,'20000000');
  a.equal(sponsor.spendableStroops,'79999933');
  a.equal(sponsor.creditRoom,String(max-100000031n));
  a.equal(sponsor.sequence,'40000000001');
  for (const change of [{balance:19999999n},{selling:-1n},{buying:-1n},{buying:max},{sponsored:6}]) {
    rejects(replaceAccount(x,p.sponsor,change),'ACCOUNT_RESERVE_OR_LIABILITIES');
  }
  for (const sequence of [-1n,max]) rejects(replaceAccount(x,p.sponsor,{sequence}),'ACCOUNT_ID_OR_SEQUENCE');
  rejects(replaceAccount(x,p.sponsor,{balance:29000072n}),'SPONSOR_PRINCIPAL');
  a.equal(observe.inspect(replaceAccount(x,p.sponsor,{balance:29000073n})).accounts[0].spendableStroops,'9000006');
  for (const thresholds of [[0,0,0,0],[1,1,2,2],[1,2,1,2]]) {
    rejects(replaceAccount(x,p.reviewers[1],{thresholds}),'ACTOR_THRESHOLD');
  }
  const noMaster={thresholds:[0,0,0,0]};
  // Award 0 uses the reviewer as payer. Award 1 in this plan needs its recipient.
  a.equal(observe.inspect(replaceAccount(x,p.recipients[0],noMaster)).accounts[1].masterMeetsThreshold,false);
  rejects(replaceAccount(x,p.recipients[1],noMaster),'ACTOR_THRESHOLD');
  const relay=make(5,['reviewer-a-relay','reviewer-a-relay']);
  a.equal(observe.inspect(replaceAccount(relay,p.recipients[1],noMaster)).completed,5);
  rejects(replaceAccount(inputs[1],p.recipients[0],{balance:max-5000000n}),'RECIPIENT_CAPACITY');
  rejects(replaceAccount(inputs[5],p.recipients[1],{balance:max-3000002n}),'DESTINATION_CAPACITY');
  rejects(replaceAccount(inputs[6],p.sponsor,{balance:max-2000003n}),'DESTINATION_CAPACITY');
});

test('policy order, cap allocation, vote masks, fixed unclaimed row, balance and close cutoff must all agree', () => {
  const edits = [
    [1,s=>s[0].val.vec[0]=u64(0)],
    [1,s=>rowAt(s[1].val,'recipients').val.vec.reverse()],
    [1,s=>rowAt(s[1].val,'claim_end').val=sc.scvU32(L+3601)],
    [2,s=>s[2].val=u64(9000005)],
    [3,s=>rowAt(s[3].val,'base_paid').val=sc.scvU32(4)],
    [4,s=>rowAt(s[3].val,'approvals').val=sc.scvU32(2)],
    [5,s=>rowAt(s[3].val,'decision').val=sc.scvVec([sc.scvSymbol('Rejected')])],
    [6,s=>rowAt(s[3].val,'tranche_paid').val=sc.scvU32(4)],
    [7,s=>rowAt(s[3].val,'total_refunded').val=u64(0)],
    [7,s=>s.reverse()]
  ];
  for (const [n,edit] of edits) rejects(patchRow(inputs[n],k.round,v=>edit(v.contractData.val.instance.storage)),
    'INSTANCE_POLICY_OR_STATE');
  for (const [name,val] of [['clawback',sc.scvBool(true)],['authorized',sc.scvBool(false)],
    ['amount',sc.scvI128(new xdr.Int128Parts({hi:0n,lo:1n}))]]) {
    rejects(patchRow(inputs[7],k.balance,v=>rowAt(v.contractData.val,name).val=val),'NATIVE_BALANCE');
  }
  rejects(mutate(inputs[6],rows=>rows.find(v=>v.key===k.balance).lastModifiedLedgerSeq--),'BALANCE_LEDGER');
  rejects(mutate(inputs[7],rows=>rows.find(v=>v.key===k.round).lastModifiedLedgerSeq=closedAtLedger),'STAGE_LEDGER');
  rejects(patchRow(inputs[7],k.balance,v=>v.contractData.key=contractKeys(fixture.round).balanceKey),
    'CONTRACT_DATA_ID');
});

// The server's head can move while the requested historical point and the
// previously captured batch remain exact. These are ordinary offline fixtures,
// never new ledger observations or authorizations. The simulated head does not
// supply account entries, a replacement header or a new eligibility clock.
function rollover(input, advance = 1) {
  return {...change(input,'checkpointRaw',doc => {
    doc.result.latestLedger = L + advance;
    doc.result.latestLedgerCloseTime = closedAtMs / 1000 + 5 * advance;
  }), nowMs:closedAtMs + Math.max(2000,5000 * advance)};
}

test('a normal point-read rollover retains the exact original header and batch ledger', () => {
  const old = observe.inspectClock({...clock,nowMs:closedAtMs+10000});
  for (const advance of [1,2]) {
    const expectedClock = observe.inspectClock({ ...clock, nowMs:closedAtMs+5000*advance });
    a.deepEqual(observe.inspectClock(rollover(clock,advance)),expectedClock);
    a.equal(expectedClock.ledger,L);
    for (const n of [0,6,7]) {
      const captured = rollover(inputs[n],advance);
      const original = observe.inspect({...inputs[n],nowMs:captured.nowMs});
      const result = observe.inspect(captured);
      a.deepEqual(result,original);
      a.equal(result.ledger,L);
      a.equal(result.checkpointLedger,L);
      a.equal(result.hash,old.hash);
      a.equal(result.paymentAuthority,false);
      a.equal(result.maySign,false);
      a.equal(result.maySend,false);
    }
  }
});

test('an estimate joins the same two exact headers in either response order before exposing state',async()=>{
  const {createTransport}=require('../app/round-rpc.cjs');
  for(const reverse of [false,true]){
    const input=rollover(inputs[6]),calls=[],pending=[],saved=[];
    const rpc=createTransport({observation:observe,now:()=>input.nowMs,monotonic:()=>0,
      statements:{remember:(_,o)=>saved.push(o)},request:async req=>{
        calls.push(req);
        if(calls.length<=2)return [input.networkRaw,input.batchRaw][calls.length-1];
        return new Promise(resolve=>pending.push(resolve));
      }});
    const done=rpc.read(input,()=>{},true);
    await new Promise(setImmediate);
    a.equal(calls.length,4);a.equal(pending.length,2);
    a.equal(calls[2].cap,1500000);a.equal(calls[3].cap,100000);
    a.equal(calls[3].url,'https://horizon-testnet.stellar.org/ledgers/'+L);
    a.deepEqual(JSON.parse(calls[2].body).params,{startLedger:L,pagination:{limit:1}});
    const rows=[input.checkpointRaw,input.horizonRaw],i=reverse?1:0;
    pending[i](rows[i]);await new Promise(setImmediate);a.equal(saved.length,0);
    pending[1-i](rows[1-i]);
    const result=await done;
    a.deepEqual(result,observe.inspect(input));a.deepEqual(saved,[result]);a.equal(calls.length,4);
  }
});

test('a failed, cancelled, late or mismatched header yields no observation or extra request',async()=>{
  const {createTransport}=require('../app/round-rpc.cjs');
  const input=rollover(inputs[6]);
  for(const failure of ['rpc','point','mismatch','expired','cancelled']){
    let count=0,t=0,active=true,saves=0;
    const rpc=createTransport({observation:observe,now:()=>input.nowMs,monotonic:()=>t,
      statements:{remember:()=>{saves++;}},request:async()=>{
        const n=++count;
        if(n===3&&failure==='rpc'||n===4&&failure==='point')throw Error('unavailable');
        if(n===4){
          if(failure==='mismatch')return J({...fixture.horizon,hash:'0'.repeat(64)});
          if(failure==='expired')t=15001;
          if(failure==='cancelled')active=false;
        }
        return [input.networkRaw,input.batchRaw,input.checkpointRaw,input.horizonRaw][n-1];
      }});
    await a.rejects(rpc.read(input,()=>{if(!active)throw Error('CANCELLED');},true));
    a.equal(saves,0);a.equal(count,4);
  }
});

test('normal clock and state transport request one exact point across a head rollover', async () => {
  const {createTransport} = require('../app/round-rpc.cjs');
  const {createStatements} = require('../app/round-statement.cjs');
  const latest = {jsonrpc:'2.0',id:2,result:{id:fixture.horizon.hash,sequence:L,
    protocolVersion:30,closeTime:String(closedAtMs/1000),headerXdr:fixture.horizon.header_xdr,
    metadataXdr:fixture.checkpoint.result.ledgers[0].metadataXdr}};
  const exercise = async (clockOnly) => {
    const input=rollover(inputs[6]), observer=observe, calls=[];
    const fixtures=[input.networkRaw,clockOnly?J(latest):input.batchRaw,input.checkpointRaw,input.horizonRaw];
    const transport=createTransport({observation:observer,now:()=>input.nowMs,monotonic:()=>0,
      statements:createStatements(),request:async request=>{calls.push(request);return fixtures.shift();}});
    const got=clockOnly?await transport.clock(()=>{}):
      await transport.read({round:input.round,plan:input.plan,completed:input.completed},()=>{});
    a.equal(fixtures.length,0);
    a.equal(calls.length,4);
    a.deepEqual(calls.map(r=>r.body&&JSON.parse(r.body).method),
      ['getNetwork',clockOnly?'getLatestLedger':'getLedgerEntries','getLedgers',null]);
    a.deepEqual(JSON.parse(calls[2].body).params,{startLedger:L,pagination:{limit:1}});
    a.equal(calls[3].url,'https://horizon-testnet.stellar.org/ledgers/'+L);
    a.equal(got.ledger,L);a.equal(got.hash,fixture.horizon.hash);
    if(!clockOnly) {
      a.equal(got.remainingStroops,'2000003');
      a.equal(got.state.total_paid,'7000003');
      a.equal(got.paymentAuthority,false);
    }
  };
  await exercise(true);
  await exercise(false);
});

test('a normal synchronization error does not substitute the newer head for the exact point', () => {
  const good=rollover(inputs[6]);
  const errors=[
    doc=>doc.result.latestLedger=L-1,
    doc=>doc.result.latestLedgerCloseTime=closedAtMs/1000,
    doc=>doc.result.latestLedgerCloseTime=closedAtMs/1000-1,
    doc=>doc.result.latestLedgerCloseTime=Math.floor(good.nowMs/1000)+3,
    doc=>doc.result.oldestLedger=L+1,
    doc=>doc.result.cursor=String(L+1),
    doc=>doc.result.ledgers[0].sequence=L+1
  ];
  for (const edit of errors) rejects(change(good,'checkpointRaw',edit));
  rejects(change(good,'batchRaw',doc=>doc.result.latestLedger=L+1),'DIFFERENT_LEDGERS');
  rejects({...good,nowMs:closedAtMs+35001},'STALE_OBSERVATION');
});
