'use strict';

// Fictional observations for the expired SDK fixture. The public WASM and SAC
// data bytes are retained, but all headers, ledger positions, TTLs, accounts
// and round entries below are synthetic. No receipt or verifier output is read.
const {createHash}=require('node:crypto');
const {Address,Networks,xdr:X}=require('@stellar/stellar-sdk');
const {keys}=require('../app/public-native-round-readonly.cjs');
const {NATIVE}=require('../app/organizer-policy-artifact.cjs');
const {TESTED_WASM}=require('../app/organizer-testnet-identity.cjs');
const archive=require('../evidence/sbr7q/final-state-derived.json');
const S=X.ScVal, J=JSON.stringify, B=x=>x.toXDR('base64');
const hash=x=>createHash('sha256').update(x).digest();
const rpc=(id,result)=>J({jsonrpc:'2.0',id,result});
const networkRaw=rpc(1,{passphrase:Networks.TESTNET,protocolVersion:30});
const account=id=>new Address(id).toScAddress().accountId;
const addr=id=>new Address(id).toScVal(),symbol=s=>S.scvSymbol(s);
const one=s=>S.scvVec([symbol(s)]),amount=n=>S.scvU64(BigInt(n));
const map=o=>S.scvMap(Object.keys(o).sort().map(k=>new X.ScMapEntry({key:symbol(k),val:o[k]})));
const entry=(key,data,lastModifiedLedgerSeq)=>({key,xdr:B(data),lastModifiedLedgerSeq,extXdr:B(X.LedgerEntryExt.v0())});

// Exercise the actual point-header cross-check without borrowing a real
// ledger identity. Empty header metadata does not assert receipt inclusion.
function point(L) {
  const seconds=1600000000+L*5,zero=Buffer.alloc(32);
  const header=new X.LedgerHeader({ledgerVersion:30,ledgerSeq:L,previousLedgerHash:zero,
    scpValue:new X.StellarValue({txSetHash:zero,closeTime:BigInt(seconds),upgrades:[],
      ext:X.StellarValueExt.stellarValueBasic()}),txSetResultHash:zero,bucketListHash:zero,
    totalCoins:0n,feePool:0n,inflationSeq:0,idPool:0n,baseFee:100,baseReserve:5000000,
    maxTxSetSize:100,skipList:[zero,zero,zero,zero],ext:X.LedgerHeaderExt.v0()});
  const h=hash(header.toXDR()),id=h.toString('hex');
  const history=new X.LedgerHeaderHistoryEntry({hash:h,header,ext:X.LedgerHeaderHistoryEntryExt.v0()});
  const txSet=X.GeneralizedTransactionSet.v1TxSet(new X.TransactionSetV1({previousLedgerHash:zero,phases:[]}));
  const meta=X.LedgerCloseMeta.v2(new X.LedgerCloseMetaV2({ext:X.LedgerCloseMetaExt.v0(),
    ledgerHeader:history,txSet,txProcessing:[],upgradesProcessing:[],scpInfo:[],
    totalByteSizeOfLiveSorobanState:0n,evictedKeys:[]}));
  const horizonRaw=J({sequence:L,id,hash:id,prev_hash:zero.toString('hex'),protocol_version:30,
    base_reserve_in_stroops:5000000,base_fee_in_stroops:100,max_tx_set_size:100,header_xdr:B(header),
    closed_at:new Date(seconds*1000).toISOString().replace('.000Z','Z')});
  const checkpointRaw=rpc(3,{ledgers:[{hash:id,sequence:L,ledgerCloseTime:String(seconds),
    headerXdr:B(history),metadataXdr:B(meta)}],latestLedger:L,latestLedgerCloseTime:seconds,
    oldestLedger:L,oldestLedgerCloseTime:seconds,cursor:String(L)});
  return {horizonRaw,checkpointRaw,nowMs:seconds*1000+1000};
}

function config() {
  const settings=new X.StateArchivalSettings({maxEntryTtl:3110400,minTemporaryTtl:720,
    minPersistentTtl:120960,persistentRentRateDenominator:1215n,tempRentRateDenominator:2430n,
    maxEntriesToArchive:1000,liveSorobanStateSizeWindowSampleSize:30,liveSorobanStateSizeWindowSamplePeriod:64,
    evictionScanSize:500000,startingEvictionScanLevel:7});
  return entry(B(X.LedgerKey.configSetting(new X.LedgerKeyConfigSetting({
    configSettingId:X.ConfigSettingId.configSettingStateArchival}))),
    X.LedgerEntryData.configSetting(X.ConfigSettingEntry.configSettingStateArchival(settings)),1000);
}
function accountRow([id,{seqNum,balance,ledger}]) {
  const accountId=account(id);
  return entry(B(X.LedgerKey.account(new X.LedgerKeyAccount({accountId}))),
    X.LedgerEntryData.account(new X.AccountEntry({accountId,balance,seqNum,numSubEntries:0,
      inflationDest:null,flags:0,homeDomain:'',thresholds:new X.Thresholds(Buffer.from([1,0,0,0])),
      signers:[],ext:X.AccountEntryExt.v0()})),ledger);
}
function storageRow(key,id,field,val,ledger) {
  const data=X.LedgerEntryData.contractData(new X.ContractDataEntry({ext:X.ExtensionPoint.v0(),
    contract:new Address(id).toScAddress(),key:field,durability:X.ContractDataDurability.persistent,val}));
  return {...entry(key,data,ledger),liveUntilLedgerSeq:124160};
}

// Use only the selected policy's role addresses, route and fee-payer modes.
// Reconstruct independent fixed values for the 0.4 / 0.3 held / 0.2 example.
function observationInput({plan,round},completed,atLedger) {
  const {sponsor,reviewers,recipients}=plan.policy,[a,b]=reviewers,[r0,,r2]=recipients;
  const all=plan.path==='reject-all',k=keys(round);
  const fee0=plan.claimModes[0]==='recipient'?r0:a,fee2=plan.claimModes[1]==='recipient'?r2:a;
  // [ledger, caller, native payee, pool outflow] in integer stroops.
  const steps=[
    [1300,sponsor,null,0n],[1400,sponsor,sponsor,-9000000n],
    [1500,fee0,r0,4000000n],[1600,fee2,r2,2000000n],[1700,a,null,0n],[2200,b,null,0n],
    ...(all?[[2300,fee0,r0,1000000n]]:[]),[3200,fee2,r2,2000000n],
    [3201,a,all?null:sponsor,all?0n:1000000n]
  ];
  const accounts=new Map([sponsor,...reviewers,...recipients].map(id=>[id,{balance:100000000n,seqNum:100n,ledger:1000}]));
  let paid=0n,refunded=0n,balanceLedger=null,instanceLedger=null;
  for(const [ledger,actor,target,value] of steps.slice(0,completed)){
    instanceLedger=ledger;
    const caller=accounts.get(actor);
    caller.seqNum++;caller.balance-=1000n;caller.ledger=ledger;
    if(value!==0n){
      balanceLedger=ledger;
      const payee=accounts.get(target);
      payee.balance+=value;payee.ledger=ledger;
      if(target!==sponsor)paid+=value;
      else if(value>0n)refunded+=value;
    }
  }
  const L=atLedger??instanceLedger??1250;
  const entries=[k.code,k.asset].map(key=>({...archive.batch.result.entries.find(r=>r.key===key),
    lastModifiedLedgerSeq:1000,liveUntilLedgerSeq:124160}));
  entries.push(config(),...[...accounts].map(accountRow));
  if(completed){
    const policy=map({sponsor:addr(sponsor),asset:addr(NATIVE),reviewers:S.scvVec(reviewers.map(addr)),
      recipients:S.scvVec(recipients.map(addr)),baseline:S.scvVec([4000000,3000000,2000000].map(amount)),
      recipient_cap:amount(5000000),dispute:S.scvU32(1),decision_end:S.scvU32(2200),claim_end:S.scvU32(3200)});
    const state=map({funded:S.scvBool(completed>=2),closed:S.scvBool(completed===steps.length),
      decision:one(completed<6?'Pending':'Rejected'),approvals:S.scvU32(0),
      rejections:S.scvU32(completed<5?0:completed===5?1:3),base_paid:S.scvU32(completed<3?0:completed===3?1:5),
      tranche_paid:S.scvU32(completed<7?0:!all?4:completed===7?1:5),tranche_expired:S.scvBool(false),
      total_paid:amount(paid),total_refunded:amount(refunded)});
    const fields={Bonus:S.scvVec([1000000,0,2000000].map(amount)),Policy:policy,Pool:amount(9000000),State:state};
    const storage=Object.entries(fields).map(([name,val])=>new X.ScMapEntry({key:one(name),val}));
    const instance=S.scvContractInstance(new X.ScContractInstance({storage,
      executable:X.ContractExecutable.contractExecutableWasm(Buffer.from(TESTED_WASM,'hex'))}));
    entries.push(storageRow(k.round,round,S.scvLedgerKeyContractInstance(),instance,instanceLedger));
  }
  if(balanceLedger){
    const val=map({amount:S.scvI128(new X.Int128Parts({hi:0n,lo:9000000n-paid-refunded})),
      authorized:S.scvBool(true),clawback:S.scvBool(false)});
    entries.push(storageRow(k.balance,NATIVE,k.balanceKey,val,balanceLedger));
  }
  return {plan,round,completed,networkRaw,batchRaw:rpc(2,{latestLedger:L,entries}),...point(L)};
}
module.exports={observationInput};
