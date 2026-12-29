'use strict';

// Fictional SDK observations for the expired independent-review fixtures.
// The empty batch helper supplies the retained code and native SAC bytes plus
// fictional headers, reserve settings and seven synthetic initial accounts.
// Reconstruct storage independently from call order, without copying any
// receipt state, balance write or instance bytes into the observation.
const {Address,xdr:X} = require('@stellar/stellar-sdk');
const {observationInput:emptyBatch} = require('./rejection-state-fixture.cjs');
const {keys} = require('../app/public-native-round-readonly.cjs');
const {NATIVE,branches} = require('../app/organizer-policy-artifact.cjs');
const {TESTED_WASM} = require('../app/organizer-testnet-identity.cjs');
const {roundIdentitySha256,historySha256} = require('../app/round-independent.cjs');
const {verifyReceiptPrefix} = require('../app/organizer-round-receipts.cjs');
const observe = require('../app/round-observe.cjs');
const S = X.ScVal, B = x => x.toXDR('base64'), J = JSON.stringify;
const addr = id => new Address(id).toScVal(), amount = n => S.scvU64(BigInt(n));
const sym = name => S.scvSymbol(name), label = name => S.scvVec([sym(name)]);
const map = fields => S.scvMap(Object.keys(fields).sort().map(key =>
  new X.ScMapEntry({key:sym(key), val:fields[key]})));

// Match the shape of a verified session without using any storage or wallet.
function sessionAt(f,completed,selection = null) {
  const {plan,saltHex,round} = f;
  const rawReceipts = Object.freeze(f.rawReceipts.slice(0,completed));
  const proof = completed ? verifyReceiptPrefix({plan,round,rawReceipts}) : null;
  return Object.freeze({plan,saltHex,round,completed,selection,proof,rawReceipts,pending:null,
    roundIdentitySha256:roundIdentitySha256(plan,saltHex,round),historySha256:historySha256(plan,round,proof)});
}

function observationInput(session, atLedger) {
  const {plan,round,completed,proof} = session, p = plan.policy, k = keys(round);
  const steps = proof?.stages ?? [];
  const ledger = atLedger ?? steps.at(-1)?.ledger ?? plan.planningLedger;
  const input = emptyBatch({plan,round},0,ledger);
  const batch = JSON.parse(input.batchRaw), entries = batch.result.entries;
  const accounts = new Map();
  for (const row of entries) {
    const data = X.LedgerEntryData.fromXDR(row.xdr,'base64');
    if (data.type === 'account') {
      const id = Address.fromScAddress(X.ScAddress.scAddressTypeAccount(data.account.accountId)).toString();
      accounts.set(id,{row,data});
    } else if (row.liveUntilLedgerSeq) row.liveUntilLedgerSeq = plan.requiredLiveUntil;
  }
  function storage(key,id,field,val,lastModifiedLedgerSeq) {
    const data = X.LedgerEntryData.contractData(new X.ContractDataEntry({
      ext:X.ExtensionPoint.v0(),contract:new Address(id).toScAddress(),key:field,
      durability:X.ContractDataDurability.persistent,val
    }));
    entries.push({key,xdr:B(data),extXdr:B(X.LedgerEntryExt.v0()),lastModifiedLedgerSeq,
      liveUntilLedgerSeq:plan.requiredLiveUntil});
  }
  const {pool,rows} = branches(p);
  const bonus = rows.map(r => r.rejectionBonus);
  let approvals = 0, rejections = 0, base = 0, tranche = 0;
  let paid = 0n, refunded = 0n, balanceLedger = null;
  let decision = 'Pending', closed = false;
  for (const {method,index,source,ledger} of steps) {
    const caller = accounts.get(source);
    caller.row.lastModifiedLedgerSeq = ledger;
    caller.data.account.seqNum++;
    caller.data.account.balance -= 1000n;
    const bit = 1 << index;
    if (method === 'approve' || method === 'reject') {
      if (method === 'approve') approvals |= bit;
      else rejections |= bit;
      if ([3,5,6].includes(approvals)) decision = 'Approved';
      if ([3,5,6].includes(rejections)) decision = 'Rejected';
    } else if (method === 'fund') {
      caller.data.account.balance -= BigInt(pool);
      balanceLedger = ledger;
    } else if (method === 'claim_base' || method === 'claim_tranche') {
      const clear = method === 'claim_base';
      if (clear) base |= bit;
      else tranche |= bit;
      const value = BigInt((clear || decision === 'Approved' ? p.baseline : bonus)[index]);
      const recipient = accounts.get(p.recipients[index]);
      recipient.data.account.balance += value;
      recipient.row.lastModifiedLedgerSeq = balanceLedger = ledger;
      paid += value;
    } else if (method === 'close') {
      closed = true;
      if (decision === 'Pending') decision = 'Expired';
      refunded = BigInt(pool) - paid;
      if (refunded > 0n) {
        const sponsor = accounts.get(p.sponsor);
        sponsor.data.account.balance += refunded;
        sponsor.row.lastModifiedLedgerSeq = balanceLedger = ledger;
      }
    }
  }
  for (const {row,data} of accounts.values()) row.xdr = B(data);
  if (completed) {
    const policy = map({asset:addr(NATIVE),sponsor:addr(p.sponsor),reviewers:S.scvVec(p.reviewers.map(addr)),
      recipients:S.scvVec(p.recipients.map(addr)),baseline:S.scvVec(p.baseline.map(amount)),
      dispute:S.scvU32(p.dispute),recipient_cap:amount(p.recipient_cap),decision_end:S.scvU32(p.decision_end),
      claim_end:S.scvU32(p.claim_end)});
    const state = map({approvals:S.scvU32(approvals),rejections:S.scvU32(rejections),
      base_paid:S.scvU32(base),tranche_paid:S.scvU32(tranche),decision:label(decision),closed:S.scvBool(closed),
      funded:S.scvBool(completed >= 2),tranche_expired:S.scvBool(decision === 'Expired'),
      total_paid:amount(paid),total_refunded:amount(refunded)});
    const fields = {Bonus:S.scvVec(bonus.map(amount)),Policy:policy,Pool:amount(pool),State:state};
    const storageFields = Object.entries(fields).map(([key,val]) => new X.ScMapEntry({key:label(key),val}));
    const executable = X.ContractExecutable.contractExecutableWasm(Buffer.from(TESTED_WASM,'hex'));
    storage(k.round,round,S.scvLedgerKeyContractInstance(),S.scvContractInstance(
      new X.ScContractInstance({executable,storage:storageFields})),steps.at(-1).ledger);
  }
  if (balanceLedger !== null) {
    const value = S.scvI128(new X.Int128Parts({hi:0n,lo:BigInt(pool)-paid-refunded}));
    storage(k.balance,NATIVE,k.balanceKey,map({amount:value,authorized:S.scvBool(true),
      clawback:S.scvBool(false)}),balanceLedger);
  }
  return {...input,session,completed,batchRaw:J(batch)};
}

// Extract only the simulated response fields and time of the next expired
// envelope. The actual codec must reconstruct the entire original transaction.
function wireInput(session,rawNextReceipt) {
  const r = JSON.parse(rawNextReceipt).result;
  const t = X.TransactionEnvelope.fromXDR(r.envelopeXdr,'base64').v1.tx;
  const ledger = t.cond.v2.ledgerBounds.minLedger;
  const nowMs = Number(t.cond.v2.timeBounds.maxTime - 600n) * 1000;
  const data = t.ext.sorobanData, {returnValue} = X.TransactionMeta.fromXDR(r.resultMetaXdr,'base64').v4.sorobanMeta;
  const result = {latestLedger:ledger,transactionData:B(data),minResourceFee:String(data.resourceFee),
    results:[{auth:t.operations[0].body.invokeHostFunctionOp.auth.map(B),xdr:B(returnValue)}]};
  return {session,plan:session.plan,ordinal:session.completed,saltHex:session.saltHex,ledger,nowMs,
    observation:observe.inspect({...observationInput(session,ledger),nowMs}),
    sequence:String(t.seqNum-1n),simulationRaw:J({jsonrpc:'2.0',id:4,result}),feeCapStroops:'1000000'};
}

module.exports = {observationInput,wireInput,sessionAt};
