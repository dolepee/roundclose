'use strict';

// Local SDK codec checks only. All addresses and RPC-shaped data below are
// synthetic. No account, wallet, network, simulation or signature is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {Address, Contract, Networks, SorobanDataBuilder, StrKey, TransactionBuilder,
  nativeToScVal, xdr} = require('@stellar/stellar-sdk');
const {inspectDraft} = require('../app/operator-model.cjs');
const {exportPracticeManifest} = require('../app/product-model.cjs');
const {fromManifest, NATIVE} = require('../app/organizer-policy-artifact.cjs');
const {reviewPlan, verifyReview} = require('../app/organizer-round-intake.cjs');
const {deploymentId, TESTED_WASM} = require('../app/organizer-testnet-identity.cjs');
const {keys} = require('../app/public-native-round-readonly.cjs');
const {prepare, assemble, isQuote} = require('../app/round-tx.cjs');

const B = v => v.toXDR('base64');
const sha = v => createHash('sha256').update(v).digest('hex');
const addr = id => new Address(id).toScVal();
const units = value => nativeToScVal(BigInt(value), {type:'u64'});
const decision = value => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(value)]);
const rejects = (fn, code) => assert.throws(fn, err => err.code === code);
const [sponsor, a, b, c, first, held, third] = Array.from({length:7}, (_,i) =>
  StrKey.encodeEd25519PublicKey(Buffer.alloc(32, i+21)));
const saltHex = sha('offline rejection wire fixture');
const round = deploymentId(sponsor, saltHex);
const relay = 'reviewer-a-relay', direct = 'recipient';
function inputs(path, claimModes = [relay, relay], cap = '0.5') {
  const fields = {title:'Offline rejection codec', sponsor, asset:NATIVE, cap,
    reviewer1:a, reviewer2:b, reviewer3:c, now:'8000000', decision:'8001200', claim:'8003600',
    csv:['name,address,amount,lane','First,'+first+',0.4,clear','Held,'+held+',0.3,hold',
      'Third,'+third+',0.2,clear'].join('\n')};
  const {preview, errors} = inspectDraft(fields);
  assert.deepEqual(errors, []);
  const manifestRaw = JSON.stringify(exportPracticeManifest({fields, policy:preview.policy}));
  return {manifestRaw, artifactRaw:JSON.stringify(fromManifest(manifestRaw)), claimModes, ...(path ? {path} : {})};
}
const all = reviewPlan(inputs('reject-all')), residual = reviewPlan(inputs('reject-residual'));
const approval = reviewPlan(inputs());

// Expected contract-level arguments, amounts and destinations for the fixture.
// Keep them independent from the plan's stage table.
function terms(plan) {
  const [m0, m2] = plan.claimModes;
  const approve = !plan.path, vote = approve ? 'approve' : 'reject';
  const rows = [
    ['deploy', null, sponsor, null, '0', 'sponsor', addr(round)],
    ['fund', null, sponsor, round, '9000000', 'sponsor'],
    ['claim_base', 0, m0 === direct ? first : a, first, '4000000', m0]
  ];
  const payer = m2 === direct ? third : a;
  if (!approve) rows.push(['claim_base', 2, payer, third, '2000000', m2]);
  rows.push([vote, 0, a, null, '0', 'reviewer', decision('Pending')],
    [vote, 1, b, null, '0', 'reviewer', decision(approve ? 'Approved' : 'Rejected')]);
  if (approve) rows.push(['claim_tranche', 1, m2 === direct ? held : a, held, '3000000', m2]);
  else {
    if (plan.path === 'reject-all') rows.push(['claim_tranche', 0, m0 === direct ? first : a, first, '1000000', m0]);
    rows.push(['claim_tranche', 2, payer, third, '2000000', m2]);
  }
  const amount = approve ? '2000000' : plan.path === 'reject-all' ? '0' : '1000000';
  rows.push(['close', null, a, amount === '0' ? null : sponsor, amount, 'reviewer-a-close']);
  return rows;
}
const call = (contract, fn, ...args) => new Contract(contract).call(fn, ...args).body.invokeHostFunctionOp.hostFunction;
const key = s => xdr.LedgerKey.fromXDR(s,'base64');
const account = id => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:new Address(id).toScAddress().accountId}));
const env = raw => xdr.TransactionEnvelope.fromXDR(raw, 'base64').v1;
const native = keys(round);
function fixture(plan, ordinal) {
  const [method,index,actor,to,amount,role,returned] = terms(plan)[ordinal];
  const ledger = method === 'close' ? 8003601 : 8000010 + ordinal;
  const base = {plan, ordinal, ledger, saltHex, sequence:'41', nowMs:1800000000000};
  const unprepared = prepare(base);
  const op = env(unprepared.unpreparedXdr).tx.operations[0].body.invokeHostFunctionOp;
  assert.deepEqual(op.auth, []);
  const auth = [], read = [key(native.code)], write = [key(native.round)];
  const F = xdr.SorobanAuthorizedFunction;
  const invoke = (fn, subInvocations = []) => new xdr.SorobanAuthorizedInvocation({function:fn, subInvocations});
  const contractFn = host => F.sorobanAuthorizedFunctionTypeContractFn(host.invokeContract);
  if (method === 'deploy') {
    const create = op.hostFunction.createContractV2;
    assert.equal(create.constructorArgs.length,1);
    assert.equal(sha(create.constructorArgs[0].toXDR()),plan.policyDigest);
    assert.equal(Buffer.from(create.executable.wasmHash.value).toString('hex'),TESTED_WASM);
    assert.equal(Buffer.from(create.contractIdPreimage.fromAddress.salt.value).toString('hex'),saltHex);
    assert.equal(Address.fromScAddress(create.contractIdPreimage.fromAddress.address).toString(), sponsor);
    auth.push(invoke(F.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(create)));
  } else {
    const args = role === 'reviewer' ? [addr(actor)] : index === null ? [] : [xdr.ScVal.scvU32(index)];
    const host = call(round,method,...args);
    assert.equal(B(op.hostFunction),B(host));
    if (role === 'reviewer') auth.push(invoke(contractFn(host)));
    if (method === 'fund') {
      const transfer = call(NATIVE,'transfer',addr(sponsor),addr(round),nativeToScVal(9000000n,{type:'i128'}));
      auth.push(invoke(contractFn(host),[invoke(contractFn(transfer))]));
    }
  }
  if (amount !== '0') {
    read.push(key(native.asset));
    write.push(key(native.balance),account(to === round ? sponsor : to));
  }
  const result = {latestLedger:ledger, minResourceFee:'3000',
    transactionData:B(new SorobanDataBuilder().setResources(45000,1000,300).setResourceFee(3000n)
      .setFootprint(read,write).build()),
    results:[{xdr:B(returned ?? units(amount)), auth:auth.map(rootInvocation => B(new xdr.SorobanAuthorizationEntry({
      credentials:xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation
    })))}]};
  return {...base, feeCapStroops:'1000000', simulationRaw:JSON.stringify({jsonrpc:'2.0',id:4,result})};
}
function change(input, edit) {
  const msg = JSON.parse(input.simulationRaw), s = msg.result;
  const data = xdr.SorobanTransactionData.fromXDR(s.transactionData,'base64');
  edit(s.results[0],data.resources.footprint,s,data);
  s.transactionData = B(data);
  return {...input, simulationRaw:JSON.stringify(msg)};
}

for (const path of ['reject-all','reject-residual',null]) {
  test((path || 'approval v1') + ' binds each position, source, role, beneficiary and SDK call for all fee-payer choices', () => {
    for (const claimModes of [[direct,relay],[relay,direct],[relay,relay],[direct,direct]]) {
      const plan = reviewPlan(inputs(path,claimModes)), rows = terms(plan);
      assert.equal(plan.stages.length,rows.length);
      const hashes = new Set();
      let paid = 0n, refunded = 0n;
      for (const [ordinal,[method,index,actor,to,amount,role]] of rows.entries()) {
        const input = fixture(plan,ordinal), q = assemble(input), body = env(q.unsignedXdr);
        assert.ok(Object.isFrozen(q) && isQuote(q) && !isQuote({...q}));
        assert.deepEqual([q.method,q.index,q.actor,q.feePayer,q.role,q.destination,q.amountStroops],
          [method,index,actor,actor,role,to,amount]);
        assert.deepEqual([q.round,q.asset,q.transferSource,q.authMode,q.feeStroops,q.txSequence],
          [round,NATIVE,to === round ? sponsor : to ? round : null,
            role === 'reviewer' || role === 'sponsor' ? 'record' : 'enforce','4000','42']);
        assert.deepEqual([q.reviewSha256,q.policyDigest,q.bodySha256],[plan.reviewSha256,plan.policyDigest,sha(body.tx.toXDR())]);
        assert.equal(body.signatures.length,0);
        assert.equal(body.tx.operations.length,1);
        const op = body.tx.operations[0].body.invokeHostFunctionOp;
        assert.equal(B(op.hostFunction),B(env(prepare(input).unpreparedXdr).tx.operations[0].body.invokeHostFunctionOp.hostFunction));
        assert.deepEqual(op.auth.map(B),JSON.parse(input.simulationRaw).result.results[0].auth);
        const decoded = TransactionBuilder.fromXDR(q.unsignedXdr,Networks.TESTNET);
        assert.equal(decoded.source,actor);
        assert.equal(Buffer.from(decoded.hash()).toString('hex'),q.txHash);
        hashes.add(q.txHash);
        if (method.startsWith('claim_')) paid += BigInt(amount);
        if (method === 'reject') assert.equal(paid,6000000n);
        if (method === 'close') refunded = BigInt(amount);
      }
      assert.equal(hashes.size,rows.length);
      assert.equal(paid+refunded,9000000n);
      assert.equal(refunded,path === 'reject-all' ? 0n : path ? 1000000n : 2000000n);
      for (const key of ['ACTUAL_ENABLED','maySign','maySend','mayPrepare','maySimulate','paymentAuthority']) {
        assert.equal(plan[key],false);
      }
    }
  });
}

test('reviewer-only reject uses the correct address, exact source invocation, and Pending then Rejected', () => {
  for (const i of [4,5]) {
    const input = fixture(all,i);
    for (const other of [fixture(approval,i-1),fixture(all,9-i)]) {
      const auth = JSON.parse(other.simulationRaw).result.results[0].auth;
      rejects(() => assemble(change(input,row => {row.auth=auth;})), 'AUTHORIZATION');
    }
    for (const alter of [
      row => {row.auth=[];}, row => row.auth.push(row.auth[0]),
      row => {
        const entry = xdr.SorobanAuthorizationEntry.fromXDR(row.auth[0],'base64');
        entry.rootInvocation.function.contractFn.args[0]=xdr.ScVal.scvU32(i-4);
        row.auth[0]=B(entry);
      }
    ]) rejects(() => assemble(change(input,alter)), 'AUTHORIZATION');
    for (const val of [decision('Approved'),decision(i===4?'Rejected':'Pending'),units('0')]) {
      rejects(() => assemble(change(input,row => {row.xdr=B(val);})), 'RETURN_VALUE');
    }
  }
});

test('the rejected row never receives a base or bonus, and bonus amounts follow the reviewed cap', () => {
  for (const i of [2,3,6,7]) {
    const input = fixture(all,i);
    rejects(() => assemble(change(input,(_,fp) => {fp.readWrite[2]=account(held);})), 'FOOTPRINT');
    rejects(() => assemble(change(input,(_,fp) => {fp.readWrite[2]=account(a);})), 'FOOTPRINT');
    rejects(() => assemble(change(input,row => {row.xdr=B(units('3000000'));})), 'RETURN_VALUE');
    rejects(() => assemble(change(input,row => {row.auth=JSON.parse(fixture(all,4).simulationRaw).result.results[0].auth;})), 'AUTHORIZATION');
  }
  const adjusted = reviewPlan(inputs('reject-all',[relay,relay],'0.55'));
  for (const ordinal of [6,7]) {
    const input = {...fixture(all,ordinal),plan:adjusted};
    rejects(() => assemble(input), 'RETURN_VALUE');
    const q = assemble(change(input,row => {row.xdr=B(units('1500000'));}));
    assert.equal(q.amountStroops,'1500000');
    assert.notEqual(q.policyDigest,all.policyDigest);
  }
});

test('equal base and bonus transfers to the same payee still encode distinct actions', () => {
  // Hold the source, sequence, ledger bounds, fee, footprint and result fixed.
  // Only the function name should change when moving between these two calls.
  const same = fixture(all,3);
  const base = assemble(same), bonus = assemble({...same,ordinal:7});
  assert.deepEqual([base.index,base.amountStroops,base.destination],[2,'2000000',third]);
  assert.deepEqual([bonus.index,bonus.amountStroops,bonus.destination],[2,'2000000',third]);
  assert.equal(base.simulationSha256,bonus.simulationSha256);
  assert.notEqual(base.txHash,bonus.txHash);
  const original = env(base.unsignedXdr).tx, changed = env(bonus.unsignedXdr).tx;
  assert.notEqual(B(original.operations[0]),B(changed.operations[0]));
  original.operations[0] = changed.operations[0];
  assert.equal(B(original),B(changed));
});

test('substituting stage terms cannot produce a reviewed deployment or advance a saved plan', () => {
  const original = inputs('reject-all'), input = fixture(all,0);
  for (const [i,edit] of [
    [4,{method:'approve'}], [5,{actor:a}], [3,{index:1}], [6,{role:'recipient'}],
    [7,{destination:held}], [6,{amountStroops:'4000000'}], [8,{destination:sponsor}],
    [4,{argumentList:[{type:'u32',value:0}]}], [5,{authorization:'none'}]
  ]) {
    const plan = structuredClone(all);
    Object.assign(plan.stages[i],edit);
    rejects(() => verifyReview(plan,original),'REVIEW_MISMATCH');
    rejects(() => prepare({...input,plan}),'REVIEW_REQUIRED');
  }
});

test('a fully paid close has no transfer source, SAC read, balance or account write, unlike a sponsor refund', () => {
  const empty = fixture(all,8), refund = fixture(residual,7);
  const zero = assemble(empty), paid = assemble(refund);
  assert.deepEqual([zero.transferSource,zero.destination,zero.amountStroops],[null,null,'0']);
  assert.deepEqual([paid.transferSource,paid.destination,paid.amountStroops],[round,sponsor,'1000000']);
  const footprint = env(zero.unsignedXdr).tx.ext.sorobanData.resources.footprint;
  assert.deepEqual([footprint.readOnly.map(B),footprint.readWrite.map(B)],[[native.code],[native.round]]);
  for (const edit of [
    (_,fp) => fp.readOnly.push(key(native.asset)), (_,fp) => fp.readWrite.push(key(native.balance)),
    (_,fp) => fp.readWrite.push(account(sponsor)), (_,fp) => fp.readWrite.push(key(native.round))
  ]) rejects(() => assemble(change(empty,edit)), 'FOOTPRINT');
  rejects(() => assemble(change(refund,(_,fp) => {fp.readWrite[2]=account(first);})), 'FOOTPRINT');
  rejects(() => assemble(change(refund,(_,fp) => fp.readWrite.pop())), 'FOOTPRINT');
  rejects(() => assemble(change(refund,row => {row.xdr=B(units('0'));})), 'RETURN_VALUE');
  rejects(() => assemble(change(empty,row => {row.xdr=B(units('1000000'));})), 'RETURN_VALUE');
});

test('exact path, approved object identity, claim cutoff, fee and resource restrictions stay in force', () => {
  assert.equal(all.policyDigest,residual.policyDigest);
  assert.notEqual(all.reviewSha256,residual.reviewSha256);
  rejects(() => verifyReview(all, inputs('reject-residual')), 'REVIEW_MISMATCH');
  const close = fixture(all,8);
  rejects(() => prepare({...close,plan:Object.freeze({...all})}), 'REVIEW_REQUIRED');
  for (const plan of [all,residual,approval]) {
    for (const ordinal of [-0,'0',plan.stages.length,1.5]) rejects(() => prepare({...close,plan,ordinal}), 'STEP');
    const last = fixture(plan,plan.stages.length-1);
    rejects(() => prepare({...last,ledger:plan.claimThrough}), 'CUTOFF');
    assert.equal(prepare({...last,ledger:plan.claimThrough+1}).transferSource,plan === all ? null : round);
  }
  for (const i of [2,3,4,5,6,7,8]) {
    const input = fixture(all,i);
    const method = terms(all)[i][0];
    if (method !== 'close') {
      const limit = method === 'reject' ? all.decisionThrough : all.claimThrough;
      assert.equal(prepare({...input,ledger:limit-37}).maxLedger,limit);
      rejects(() => prepare({...input,ledger:limit-36}), 'LEDGER_MARGIN');
      rejects(() => prepare({...input,ledger:limit+1}), 'CUTOFF');
    }
    rejects(() => assemble(change(input,(_row,_fp,s) => s.latestLedger++)), 'SIMULATION');
    rejects(() => assemble({...input,feeCapStroops:'3999'}), 'FEE_CAP');
    rejects(() => assemble({...input,feeCapStroops:'1000001'}), 'CREATION_REVIEW');
    rejects(() => assemble(change(input,(_row,_fp,_s,data) => data.resourceFee++)), 'RESOURCES');
  }
});
