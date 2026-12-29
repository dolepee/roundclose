'use strict';

// The only signatures used here are already in the public SBR7Q receipts.
// The simulation-shaped inputs below are reconstructed test data. They are
// neither RPC observations nor evidence of eligibility for another round.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {xdr, scValToNative, TransactionBuilder, Networks} = require('@stellar/stellar-sdk');
const {inspectDraft} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const {fromManifest} = require('../app/organizer-policy-artifact.cjs');
const {reviewPlan, verifyReview, isReviewedPlan} = require('../app/organizer-round-intake.cjs');
const {deriveRound, prepare, assemble, checkSigned, isQuote} = require('../app/round-tx.cjs');
const {round, policyDigest, receipts} = require('../evidence/sbr7q/index.json');

const B = v => v.toXDR('base64');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const archived = receipts.map(record => {
  const raw = readFileSync(path.join(__dirname,'../evidence/sbr7q',record.stage + '.json'), 'utf8');
  assert.equal(sha(raw), record.receiptSha256);
  const q = JSON.parse(raw).result;
  assert.equal(q.status, 'SUCCESS');
  const signed = xdr.TransactionEnvelope.fromXDR(q.envelopeXdr, 'base64');
  const t = signed.v1.tx, call = t.operations[0].body.invokeHostFunctionOp;
  const meta = xdr.TransactionMeta.fromXDR(q.resultMetaXdr, 'base64');
  return {record, q, t, call, returned:meta.v4.sorobanMeta.returnValue};
});
const deploy = archived[0].call.hostFunction.createContractV2;
const p = scValToNative(deploy.constructorArgs[0]);
const saltHex = Buffer.from(deploy.contractIdPreimage.fromAddress.salt.value).toString('hex');
const format = v => String(v / 10000000n) + '.' + String(v % 10000000n).padStart(7,'0');
function sourceFiles(modes = ['reviewer-a-relay','reviewer-a-relay'], amounts = p.baseline) {
  const fields = {
    title:'Archived receipt replay', sponsor:p.sponsor, asset:p.asset,
    reviewer1:p.reviewers[0], reviewer2:p.reviewers[1], reviewer3:p.reviewers[2],
    cap:format(p.recipient_cap), now:String(archived[0].t.cond.v2.ledgerBounds.minLedger),
    decision:String(p.decision_end), claim:String(p.claim_end),
    csv:['name,address,amount,lane', ...p.recipients.map((a,i) =>
      ['Row '+i, a, format(amounts[i]), i === 1 ? 'hold' : 'clear'].join(','))].join('\n')
  };
  const policy = inspectDraft(fields).preview.policy;
  const manifestRaw = JSON.stringify(exportPracticeManifest({fields, policy}));
  return {manifestRaw, artifactRaw:JSON.stringify(fromManifest(manifestRaw)), claimModes:modes};
}
const plan = reviewPlan(sourceFiles());
function fixture(ordinal) {
  const {t, call, returned} = archived[ordinal];
  const ledger = t.cond.v2.ledgerBounds.minLedger;
  const data = t.ext.sorobanData;
  const result = {latestLedger:ledger, minResourceFee:String(data.resourceFee), transactionData:B(data),
    results:[{auth:call.auth.map(B), xdr:B(returned)}]};
  return {plan, saltHex, ordinal, ledger, sequence:String(t.seqNum - 1n),
    nowMs:(Number(t.cond.v2.timeBounds.maxTime) - 600) * 1000,
    simulationRaw:JSON.stringify({jsonrpc:'2.0', id:4, result}), feeCapStroops:'1000000'};
}
function altered(input, change) {
  const msg = JSON.parse(input.simulationRaw);
  change(msg.result, msg);
  return {...input, simulationRaw:JSON.stringify(msg)};
}
const refuses = (fn, code) => assert.throws(fn, e => e.code === code);

test('only a locally verified ordinary review can derive the deployment identity', () => {
  assert.equal(isReviewedPlan(plan), true);
  assert.equal(deriveRound(plan, saltHex), round);
  assert.equal(plan.policyDigest, policyDigest);
  const copy = Object.freeze({...plan});
  assert.equal(isReviewedPlan(copy), false);
  refuses(() => deriveRound(copy,saltHex), 'REVIEW_REQUIRED');
  assert.equal(deriveRound(verifyReview(copy,sourceFiles()),saltHex), round);
  for (const salt of ['', '0'.repeat(64), 'a'.repeat(62), saltHex.toUpperCase(), Buffer.from(saltHex, 'hex')]) {
    refuses(() => deriveRound(plan,salt), 'SALT');
  }
});

for (let i=0;i<7;i++) {
  test('reconstruct the public '+receipts[i].stage+' call and verify its exact wire terms', () => {
    const input = fixture(i), {record, q, t, call} = archived[i];
    const pre = prepare(input), quote = assemble(input);
    assert.ok(Object.isFrozen(pre) && Object.isFrozen(quote) && isQuote(quote) && !isQuote(pre));
    assert.deepEqual([pre.round,pre.ordinal,pre.actor,pre.index,pre.authMode],[
      round,i,record.actor,[null,null,0,0,1,1,null][i],[2,5,6].includes(i) ? 'enforce' : 'record']);
    const unprepared = xdr.TransactionEnvelope.fromXDR(pre.unpreparedXdr,'base64').v1.tx;
    const prepared = xdr.TransactionEnvelope.fromXDR(quote.unsignedXdr,'base64').v1.tx;
    assert.equal(unprepared.fee, 1000);
    assert.equal(unprepared.ext.type, 'v0');
    assert.deepEqual(unprepared.operations[0].body.invokeHostFunctionOp.auth, []);
    assert.equal(B(unprepared.operations[0].body.invokeHostFunctionOp.hostFunction), B(call.hostFunction));
    assert.equal(B(prepared.operations[0]), B(t.operations[0]));
    assert.equal(B(prepared.ext), B(t.ext));
    assert.equal(quote.feeStroops, String(t.fee));
    assert.equal(quote.txSequence, String(t.seqNum));
    assert.equal(quote.feePayer, record.actor);
    assert.equal(quote.amountStroops, record.amountStroops);
    assert.equal(quote.destination, i===1 ? round : record.destination);
    assert.equal(quote.policyDigest, plan.policyDigest);
    assert.equal(quote.reviewSha256, plan.reviewSha256);
    assert.equal(quote.bodySha256, sha(prepared.toXDR()));
    assert.equal(quote.maxLedger, input.ledger+120);
    assert.equal(quote.expiresAtMs, input.nowMs+600000);
    if (i===0) {
      // The archived deployment used a 240-ledger window. Preserve the shorter
      // current bound and refuse its signature despite identical call data.
      assert.equal(t.cond.v2.ledgerBounds.maxLedger, input.ledger+240);
      assert.notEqual(quote.txHash, record.hash);
      refuses(() => checkSigned(quote,q.envelopeXdr), 'SIGNED_BODY');
    } else {
      assert.equal(B(prepared), B(t));
      assert.equal(quote.txHash, record.hash);
      assert.equal(checkSigned(quote,q.envelopeXdr), true);
    }
  });
}

test('the plan determines each claim fee payer independently from its proven destination', () => {
  for (const ordinal of [2,5]) {
    const index = ordinal === 2 ? 0 : 1, modes = [...plan.claimModes];
    modes[index] = 'recipient';
    const direct = reviewPlan(sourceFiles(modes));
    const quote = assemble({...fixture(ordinal),plan:direct});
    assert.equal(quote.actor, p.recipients[index]);
    assert.equal(quote.destination, p.recipients[index]);
    assert.equal(quote.transferSource, round);
    assert.equal(quote.role, 'recipient');
    assert.notEqual(quote.txHash, receipts[ordinal].hash);
    refuses(() => checkSigned(quote,archived[ordinal].q.envelopeXdr),'SIGNED_BODY');
  }
  const changed = reviewPlan(sourceFiles([...plan.claimModes],[4000000n,3000000n,2000000n]));
  assert.equal(deriveRound(changed,saltHex), round);
  assert.notEqual(changed.policyDigest, plan.policyDigest);
  refuses(() => assemble({...fixture(0),plan:changed}), 'AUTHORIZATION');
  refuses(() => assemble({...fixture(5),plan:changed}), 'RETURN_VALUE');
  refuses(() => assemble({...fixture(6),plan:changed}), 'RETURN_VALUE');
});

test('claim, vote, deploy and close respect the strict ledger boundaries and minimum runway', () => {
  for (const ordinal of [0,1,2,3,4,5]) {
    const exclusive = [2,5].includes(ordinal) ? plan.claimThrough : plan.decisionThrough;
    const input = fixture(ordinal);
    assert.equal(prepare({...input,ledger:exclusive-37}).maxLedger,exclusive);
    refuses(() => prepare({...input,ledger:exclusive-36}), 'LEDGER_MARGIN');
    refuses(() => prepare({...input,ledger:exclusive+1}), 'CUTOFF');
  }
  const close = fixture(6);
  refuses(() => prepare({...close,ledger:p.claim_end}), 'CUTOFF');
  assert.equal(prepare({...close,ledger:p.claim_end+1}).ledger,p.claim_end+1);
  refuses(() => prepare({...close,ledger:0xffffffff-36}), 'LEDGER_MARGIN');
  const input = fixture(0);
  for (const ordinal of [null,-0,7,NaN,1.1,'1']) refuses(() => prepare({...input,ordinal}), 'STEP');
  for (const sequence of [0, 1n,'1.1','-1','01','1e1','9223372036854775807']) {
    refuses(() => prepare({...input,sequence}), 'SEQUENCE');
  }
  assert.equal(prepare({...input,sequence:'9223372036854775806'}).txSequence,'9223372036854775807');
  for (const nowMs of [null,-1,0,1.1,Number.MAX_SAFE_INTEGER]) refuses(() => prepare({...input,nowMs}), 'TIME');
  assert.equal(prepare({...input,nowMs:input.nowMs+999}).expiresAtMs,input.nowMs+600000);
  refuses(() => prepare({...input,ledger:plan.planningLedger-1}), 'CUTOFF');
});

test('estimate failures distinguish ledger changes, storage, refusal and format without exposing response text', () => {
  const {estimateMessage}=require('../app/round-panel.cjs');
  const input=fixture(6);
  for(const [change,issue,expected] of [
    [s=>s.latestLedger++,'ADVANCED',/advanced.*same fee payer.*Check Varial access.*fresh estimate/],
    [s=>s.latestLedger--,'BEHIND',/earlier ledger.*Check Varial access/],
    [s=>{s.restorePreamble={};s.error='untrusted';},'RESTORE',/storage restore/],
    [s=>{s.latestLedger++;s.error='untrusted';},'REFUSED',/simulation error/],
    [s=>{s.results=[];},'INCOMPLETE',/incomplete/],
    [s=>{s.latestLedger='untrusted';},'INCOMPLETE',/incomplete/],
    [s=>{s.latestLedger=4294967296;},'INCOMPLETE',/incomplete/],
    [s=>{s._parsed=true;},'INCOMPLETE',/incomplete/]
  ]){
    assert.throws(()=>assemble(altered(input,change)),e=>{
      assert.equal(e.code,'SIMULATION');assert.equal(e.issue,issue);
      const message=estimateMessage(e.issue);
      assert.match(message,expected);assert.match(message,/No fee was approved/);
      assert.doesNotMatch(message+e.message,/untrusted/);
      return true;
    });
  }
  for(const key of ['__proto__','toString','untrusted',null,{}]){
    assert.equal(estimateMessage(key),'The estimate could not be verified. No fee was approved.');
  }
});

test('simulation must be a single successful response at the same ledger, without restoration', () => {
  const input = fixture(1);
  for (const change of [
    s=>s.latestLedger++, s=>s.latestLedger--, s=>{s.latestLedger=String(s.latestLedger);},
    s=>{s.error=null;},s=>{s.restorePreamble={transactionData:''};},s=>{s._parsed=false;},
    s=>{s.results=[];},s=>s.results.push(s.results[0])
  ]) refuses(() => assemble(altered(input,change)), 'SIMULATION');
  for (const change of [
    (s,m)=>{m.id='4';}, (s,m)=>{m.id=1;}, (s,m)=>{m.error={};}, (s,m)=>{m.jsonrpc='1.0';}
  ]) refuses(() => assemble(altered(input,change)), 'RPC');
  for (const simulationRaw of [input.simulationRaw.replace('"id":4','"id":1,"id":4'),
    input.simulationRaw+'x', '{}'.padStart(1500001), JSON.parse(input.simulationRaw)]) {
    refuses(() => assemble({...input,simulationRaw}), 'RPC_JSON');
  }
  for (const [i,j] of [[0,1],[1,6],[2,5],[3,4],[4,3],[5,2],[6,5]]) {
    refuses(() => assemble(altered(fixture(i),s=>{s.results[0].xdr=B(archived[j].returned);})), 'RETURN_VALUE');
  }
});

test('exact source auth, including native transfer subtree, and no contract auth for claims/close', () => {
  for (const i of [0,1,3,4]) {
    for (const change of [
      row=>{delete row.auth;},row=>{row.auth=null;},row=>{row.auth=[];},
      row=>row.auth.push(row.auth[0]),row=>{row.auth=archived[i===4 ? 3 : 4].call.auth.map(B);}
    ]) refuses(() => assemble(altered(fixture(i),s=>change(s.results[0]))), 'AUTHORIZATION');
  }
  for (const i of [2,5,6]) {
    for (const change of [row=>{delete row.auth;},row=>{row.auth=null;}]) {
      assert.equal(assemble(altered(fixture(i),s=>change(s.results[0]))).txHash, receipts[i].hash);
    }
    refuses(() => assemble(altered(fixture(i),s=>{s.results[0].auth=archived[1].call.auth.map(B);})), 'AUTHORIZATION');
  }
  for (const change of [
    nested=>nested.splice(0), nested=>nested.push(nested[0]),
    nested=>{nested[0].function.contractFn.args.reverse();},
    nested=>{nested[0].function.contractFn.args[2]=xdr.ScVal.scvU64(9000000n);}
  ]) {
    refuses(() => assemble(altered(fixture(1),s=>{
      const entry=xdr.SorobanAuthorizationEntry.fromXDR(s.results[0].auth[0],'base64');
      change(entry.rootInvocation.subInvocations);
      s.results[0].auth[0]=B(entry);
    })), 'AUTHORIZATION');
  }
});

function resource(input, change) {
  return altered(input, s=>{
    const data=xdr.SorobanTransactionData.fromXDR(s.transactionData,'base64');
    change(data, s);
    s.transactionData=B(data);
  });
}
function priced(input, total) {
  return resource(input,(d,s)=>{d.resourceFee=total-1000n;s.minResourceFee=String(d.resourceFee);});
}
test('the reviewed creation exception cannot follow a different policy, contract, bid limit or step', () => {
  const input=priced(fixture(0),15000000n), feeCapStroops='15000000';
  const review={round,policyDigest,feeCapStroops};
  const approved={...input,feeCapStroops,creationReview:Object.freeze({...review})};
  assert.equal(assemble(approved).feeStroops,feeCapStroops);
  for (const creationReview of [null,review,Object.freeze({...review,round:p.asset}),
    Object.freeze({...review,policyDigest:sha('elsewhere')}),Object.freeze({...review,feeCapStroops:'14999999'}),
    Object.freeze({...review,maySend:true})]) {
    refuses(() => assemble({...approved,creationReview}), 'CREATION_REVIEW');
  }
  refuses(() => assemble(priced(approved,15000001n)), 'FEE_CAP');
  refuses(() => assemble({...approved,feeCapStroops:'15000001',
    creationReview:Object.freeze({...review,feeCapStroops:'15000001'})}), 'CREATION_REVIEW');
  refuses(() => assemble(input), 'FEE_CAP');
  for (let i=1;i<7;i++) {
    refuses(() => assemble({...fixture(i),feeCapStroops,creationReview:approved.creationReview}), 'CREATION_REVIEW');
    refuses(() => assemble({...fixture(i),creationReview:approved.creationReview}), 'UNEXPECTED_CREATION_REVIEW');
    refuses(() => assemble(priced(fixture(i),1000001n)), 'FEE_CAP');
    assert.equal(assemble(priced(fixture(i),1000000n)).feeStroops,'1000000');
  }
  for (const cap of [null,1000000,'0','01000000','1e6','1000000.0']) {
    refuses(() => assemble({...fixture(1),feeCapStroops:cap}), 'FEE_SHAPE');
  }
});

test('foreign contract keys, wrong account, duplicate or missing keys and inconsistent resource bids refuse', () => {
  const input=fixture(1);
  for (const change of [
    fp=>fp.readOnly.pop(),fp=>fp.readWrite.pop(),fp=>fp.readOnly.push(fp.readOnly[0]),
    fp=>{fp.readWrite[1]=fp.readWrite[0];},
    fp=>{fp.readWrite=archived[2].t.ext.sorobanData.resources.footprint.readWrite;},
    fp=>{fp.readOnly[0]=fp.readWrite[0];}
  ]) refuses(() => assemble(resource(input,d=>change(d.resources.footprint))), 'FOOTPRINT');
  for (const change of [d=>{d.resourceFee++;}, d=>{d.resources.instructions=0;},
    d=>{d.resources.writeBytes=0;}, d=>{
      d.ext=xdr.SorobanTransactionDataExt.resourceExt(new xdr.SorobanResourcesExtV0({archivedSorobanEntries:[0]}));
    }]) refuses(() => assemble(resource(input,change)), 'RESOURCES');
  refuses(() => assemble(altered(input,s=>{s.transactionData+='\n';})), 'XDR_CANONICAL');
});

test('signed response requires the same issued quote, one original signature and the full exact body', () => {
  const input=fixture(2),quote=assemble(input), original=archived[2].q.envelopeXdr;
  assert.equal(isQuote(quote),true);
  assert.equal(isQuote(Object.freeze({...quote})),false);
  refuses(() => checkSigned(Object.freeze({...quote}),original), 'ORIGINAL_QUOTE');
  refuses(() => checkSigned(quote,quote.unsignedXdr), 'SIGNED_BODY');
  refuses(() => checkSigned(quote,original+'\n'), 'XDR_CANONICAL');
  const edited = change => {
    const x=xdr.TransactionEnvelope.fromXDR(original,'base64');
    change(x.v1);
    return B(x);
  };
  for (const change of [
    x=>x.signatures.push(x.signatures[0]),x=>x.tx.fee++,x=>x.tx.seqNum++,
    x=>x.tx.cond.v2.timeBounds.maxTime++,x=>x.tx.cond.v2.ledgerBounds.maxLedger++,
    x=>x.tx.operations.push(x.tx.operations[0]),x=>{x.tx.operations[0].sourceAccount=x.tx.sourceAccount;},
    x=>{x.tx.operations[0].body.invokeHostFunctionOp.auth=archived[1].call.auth;},
    x=>{x.tx.sourceAccount=archived[4].t.sourceAccount;},
    x=>{x.tx.memo=xdr.Memo.memoText('Different');}
  ]) refuses(() => checkSigned(quote,edited(change)), 'SIGNED_BODY');
  for (const i of [3,4]) {
    const other=xdr.TransactionEnvelope.fromXDR(archived[i].q.envelopeXdr,'base64');
    refuses(() => checkSigned(quote,edited(x=>{x.signatures=other.v1.signatures;})), 'SIGNATURE');
  }
  const parsed=TransactionBuilder.fromXDR(original, Networks.TESTNET);
  assert.equal(Buffer.from(parsed.hash()).toString('hex'), quote.txHash);
  assert.equal(checkSigned(quote,original),true);
});
