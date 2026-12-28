'use strict';
// Exact historical public Horizon observations. No wallet, send, sign,
// simulation, RPC state read or transaction authority. Fresh GET is opt-in.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Networks,TransactionBuilder,Keypair,StrKey,Address,Asset,xdr,hash,scValToNative}=require('@stellar/stellar-sdk');
const {strictJson}=require('../../app/public-native-round-readonly.cjs');
const BASE='5d131e8fd6280455a2c509e515f782b50eee0b93';
const ROUND='CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY';
const WASM='23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2';
const H=x=>crypto.createHash('sha256').update(x).digest('hex');
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const keys=['hash','successful','ledger','created_at','source_account','fee_account','fee_charged','operation_count','memo_type','envelope_xdr','result_xdr'];
const effectKeys=['type','account','contract','amount','asset_type','asset_code','asset_issuer','created_at'];
const opKeys=['type','source_account','transaction_successful','function','parameters','created_at','transaction_hash'];
const selected=(obj,names)=>Object.fromEntries(names.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
function sort(v){
 if(Array.isArray(v))return v.map(sort);
 if(v!==null&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])]));
 return v;
}
const digest=v=>H(JSON.stringify(sort(v)));
const hex=x=>Buffer.from(x?.value??x).toString('hex');
const decode=(T,bytes)=>{a.equal(typeof bytes,'string');const v=T.fromXDR(bytes,'base64');a.equal(v.toXDR('base64'),bytes);return v;};
const url=(h,kind)=>{a(isHash(h));a(['transaction','effects','operations'].includes(kind));return 'https://horizon-testnet.stellar.org/transactions/'+h+(kind==='transaction'?'':'/'+kind);};
const utcEqual=(a1,b1)=>Number.isFinite(Date.parse(a1))&&Date.parse(a1)===Date.parse(b1);
const amount=s=>{a.match(s,/^(0|[1-9][0-9]*)\.[0-9]{7}$/);return BigInt(s.replace('.',''));};
const str=s=>typeof s==='bigint'?s.toString():s;
function checkScope(v,schema){
 a.equal(v.schema,schema);a.equal(v.network,'Stellar Testnet');a.equal(v.baseSourceCommit,BASE);
 a.equal(v.provider,'Stellar Horizon Testnet (horizon-testnet.stellar.org)');a.equal(v.observedDateUtc,'2026-12-28');
 for(const k of ['ledgerEntryInclusionProven','currentStateVerified','paymentAuthority','maySign','maySend','newTransactionSubmitted'])a.equal(v[k],false);
}
function verifyRead(rec,h,kind){
 a.equal(rec.url,url(h,kind));a.match(rec.observedAtUtc,/^2026-12-28T/);a(Number.isFinite(Date.parse(rec.observedAtUtc)));
 a(['https-direct-json','browser-visible-json'].includes(rec.method));
 if(rec.method==='https-direct-json')a(isHash(rec.rawResponseSha256));
 else a.equal(rec.rawResponseSha256,null);
 a.equal(digest(rec.data),rec.dataSha256);return rec.data;
}
function validatePolicy(raw,p){
 a.equal(raw.asset,p.asset);a.equal(raw.sponsor,p.sponsor);
 a.deepEqual(raw.recipients,p.recipients);a.deepEqual(raw.reviewers,p.reviewers);
 a.deepEqual(raw.baseline.map(str),p.baseline);a.equal(str(raw.recipient_cap),p.recipient_cap);
 for(const k of ['dispute','decision_end','claim_end'])a.equal(raw[k],p[k]);
}
function checkNativeEffect(data,index,row,p){
 if([0,3,4].includes(index)){a.deepEqual(data,[]);return;}
 a.equal(data.length,2);const [debit,credit]=data;
 for(const e of data){a.equal(e.asset_type,'native');a.equal(amount(e.amount),BigInt(row.amountStroops));a(utcEqual(e.created_at,row.closedAtUtc));}
 if(index===1){
  a.equal(debit.type,'account_debited');a.equal(credit.type,'contract_credited');
  a.equal(debit.account,p.sponsor);a.equal(credit.account,p.sponsor);a.equal(credit.contract,ROUND);a(!Object.hasOwn(debit,'contract'));
 }else{
  a.equal(debit.type,'contract_debited');a.equal(credit.type,'account_credited');a.equal(debit.contract,ROUND);
  a.equal(debit.account,row.feePayer);a.equal(credit.account,row.destination);a(!Object.hasOwn(credit,'contract'));
 }
}
function approveOp(data,row,round,verb){
 a.equal(data.length,1);const o=data[0];
 a.equal(o.type,'invoke_host_function');a.equal(o.function,'HostFunctionTypeHostFunctionTypeInvokeContract');a.equal(o.transaction_successful,true);
 a.equal(o.source_account,row.feePayer);a.equal(o.transaction_hash,row.txHash);a(utcEqual(o.created_at,row.closedAtUtc));
 a.equal(o.parameters.length,3);
 const [contract,method,actor]=o.parameters.map(v=>scValToNative(decode(xdr.ScVal,v.value)));
 a.equal(contract,round);a.equal(method,verb);a.equal(actor,row.feePayer);
}
function verify3gryProjection(i,intent,v){
 checkScope(v,'roundclose/3gry-horizon-observation/v1');
 a.equal(v.round,ROUND);a.equal(i.round,ROUND);a.equal(v.rawRpcResultMetaAvailable,false);
 const p=intent.policy;const rows=i.receipts;
 a.equal(rows.length,7);a.equal(v.records.length,7);
 a.deepEqual(rows.map(r=>r.method),['deploy','fund','claim_base','approve','approve','claim_tranche','close']);
 a.equal(new Set(rows.map(r=>r.txHash)).size,7);a.equal(rows[0].feePayer,p.sponsor);a.equal(rows[1].feePayer,p.sponsor);
 a.equal(rows[3].feePayer,p.reviewers[0]);a.equal(rows[4].feePayer,p.reviewers[1]);a.notEqual(rows[3].feePayer,rows[4].feePayer);
 a.equal(rows[2].destination,p.recipients[0]);a.equal(rows[5].destination,p.recipients[1]);a.equal(rows[6].destination,p.sponsor);
 a.equal(rows[6].amountStroops,p.baseline[2]);a.equal(rows[6].ledger>p.claim_end,true);
 a.equal(rows[2].ledger<rows[3].ledger&&rows[3].ledger<rows[4].ledger&&rows[4].ledger<rows[5].ledger,true);
 for(let n=0;n<7;n++){
  const row=rows[n],r=v.records[n];a.equal(r.ordinal,n);a.equal(r.hash,row.txHash);a.equal(row.ordinal,n);
  const q=verifyRead(r.transaction,row.txHash,'transaction');
  a.deepEqual(Object.keys(q).sort(),keys.slice().sort());
  a.equal(q.hash,row.txHash);a.equal(q.successful,true);a.equal(q.ledger,row.ledger);a(utcEqual(q.created_at,row.closedAtUtc));
  a.equal(q.source_account,row.feePayer);a.equal(q.fee_account,row.feePayer);a.equal(q.fee_charged,row.feeChargedStroops);a.equal(q.memo_type,'none');a.equal(q.operation_count,1);
  const envelope=decode(xdr.TransactionEnvelope,q.envelope_xdr);
  const t=TransactionBuilder.fromXDR(q.envelope_xdr,Networks.TESTNET);
  a.equal(envelope.type,'envelopeTypeTx');a.equal(hex(t.hash()),row.txHash);a.equal(t.source,row.feePayer);
  a.equal(t.signatures.length,1);a(Keypair.fromPublicKey(t.source).verify(t.hash(),t.signatures[0].signature));a.equal(t.operations.length,1);
  const result=decode(xdr.TransactionResult,q.result_xdr);a.equal(result.result.type,'txSuccess');a.equal(result.feeCharged.toString(),row.feeChargedStroops);
  const fn=t.operations[0].func;
  if(n===0){
   a.equal(fn.type,'hostFunctionTypeCreateContractV2');
   const f=fn.createContractV2;a.equal(hex(f.executable.wasmHash),WASM);
   validatePolicy(scValToNative(f.constructorArgs[0]),p);
   const pre=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({networkId:hash(Buffer.from(Networks.TESTNET)),contractIdPreimage:f.contractIdPreimage}));
   a.equal(StrKey.encodeContract(hash(pre.toXDR())),ROUND);
  }else{
   a.equal(fn.type,'hostFunctionTypeInvokeContract');const inv=fn.invokeContract;
   a.equal(Address.fromScAddress(inv.contractAddress).toString(),ROUND);a.equal(inv.functionName.toString(),row.method);
   const args=inv.args.map(scValToNative);
   if(n===2||n===5)a.deepEqual(args,[row.index]);
   else if(n===3||n===4)a.deepEqual(args,[row.feePayer]);
   else a.deepEqual(args,[]);
  }
  checkNativeEffect(verifyRead(r.effects,row.txHash,'effects'),n,row,p);
  if(n===3||n===4)approveOp(verifyRead(r.voteOperation,row.txHash,'operations'),row,ROUND,'approve');
  else a.equal(r.voteOperation,null);
 }
 const total=rows.reduce((z,r)=>z+BigInt(r.feeChargedStroops),0n);
 a.equal(total.toString(),i.feeTotalStroops);
 a.equal(BigInt(rows[1].amountStroops),BigInt(rows[2].amountStroops)+BigInt(rows[5].amountStroops)+BigInt(rows[6].amountStroops));
 const observed=v.records.flatMap(r=>[r.transaction,r.effects,...r.voteOperation?[r.voteOperation]:[]]);
 a.equal(observed.filter(o=>o.method==='https-direct-json').length,v.terminalResponsesRetained);
 a.equal(observed.filter(o=>o.method==='browser-visible-json').length,v.browserProjectionsRetained);
 return Object.freeze({recordedConsistency:'MATCH',verifiedSignedEnvelopeHashes:7,verifiedSourceSignatures:7,successfulResultXdr:7,verifiedEffectProjections:7,verifiedNativeTransferPairs:4,verifiedApproveOperations:2,noLaterSponsorTransactionSignature:true,receiptSource:'dated-published-Horizon-projections',feeTotalStroops:total.toString(),rawRpcResultMetaAvailable:false,ledgerEntryInclusionProven:false,currentStateVerified:false,paymentAuthority:false});
}
function verifyRcusdProjection(p,v){
 checkScope(v,'roundclose/rcusd-horizon-effects-observation/v1');a.equal(v.round,p.roundContract);a.equal(v.assetContract,p.assetContract);
 a.equal(new Asset('RCUSD',v.issuer).contractId(Networks.TESTNET),p.assetContract);
 a.equal(v.records.length,30);a.equal(p.receipts.length,30);a.equal(new Set(p.receipts.map(r=>r.hash)).size,30);
 const slots=new Map();const bonuses=new Map();const voters=new Set();let fund=0n,fixed=0n,credit=0n,votes=0,firstVote=Infinity,lastVote=-Infinity,lastClear=-Infinity,firstBonus=Infinity;
 const encodedContract=Address.fromString(p.roundContract).toScVal().toXDR('base64');
 const contractParameterSha=digest({type:'Address',value:encodedContract});
 for(let n=0;n<30;n++){
  const row=p.receipts[n],rec=v.records[n];a.equal(rec.hash,row.hash);a.equal(rec.kind,row.kind);a.equal(rec.slot,row.slot??null);
  const effects=verifyRead(rec.effects,row.hash,'effects');
  if(row.kind==='vote'){
   a.deepEqual(effects,[]);const op=verifyRead(rec.voteOperation,row.hash,'operations');a.equal(op.length,1);
   const o=op[0];a.equal(o.type,'invoke_host_function');a.equal(o.transaction_successful,true);a.equal(o.transaction_hash,row.hash);a.equal(o.contractParameterSha256,contractParameterSha);
   a.equal(scValToNative(decode(xdr.ScVal,o.methodParameter.value)),'reject');a(isHash(o.sourceAccountSha256));a(isHash(o.parameterSha256));a(!voters.has(o.sourceAccountSha256));voters.add(o.sourceAccountSha256);
   const t=Date.parse(o.created_at);a(Number.isFinite(t));firstVote=Math.min(firstVote,t);lastVote=Math.max(lastVote,t);votes++;continue;
  }
  a.equal(rec.voteOperation,null);a.equal(effects.length,2);const [d,c]=effects;
  for(const e of effects){
   a.equal(e.asset_type,'credit_alphanum12');a.equal(e.asset_code,'RCUSD');a.equal(e.asset_issuer,v.issuer);
   a.equal(amount(e.amount),BigInt(row.units));a(isHash(e.accountSha256));a(!Object.hasOwn(e,'account'));a(utcEqual(e.created_at,d.created_at));
  }
  if(row.kind==='fund'){a.equal(d.type,'account_debited');a.equal(c.type,'contract_credited');a.equal(c.contract,p.roundContract);a.equal(c.accountSha256,d.accountSha256);fund+=BigInt(row.units);}
  else{
   a.equal(d.type,'contract_debited');a.equal(c.type,'account_credited');a.equal(d.contract,p.roundContract);a.equal(d.accountSha256,c.accountSha256);
   if(row.kind==='fixed'){a.equal(BigInt(p.baseUnits[row.slot-1]),BigInt(row.units));a(!slots.has(row.slot));a(![...slots.values()].some(s=>s.account===c.accountSha256));slots.set(row.slot,{amount:BigInt(row.units),account:c.accountSha256});fixed+=BigInt(row.units);lastClear=Math.max(lastClear,Date.parse(c.created_at));}
   else if(row.kind==='credit'){a(slots.has(row.slot));a.equal(slots.get(row.slot).account,c.accountSha256);a(!bonuses.has(row.slot));bonuses.set(row.slot,BigInt(row.units));credit+=BigInt(row.units);firstBonus=Math.min(firstBonus,Date.parse(c.created_at));}
   else a.fail('Unknown RCUSD row');
  }
 }
 a.equal(votes,2);a.equal(voters.size,2);a.equal(slots.size,15);a.equal(bonuses.size,12);a(!slots.has(p.disputedSlot));a(!bonuses.has(p.disputedSlot));
 a(lastClear<firstVote&&firstVote<lastVote&&lastVote<firstBonus);a.equal(fund,500000000n);a.equal(fixed,485853100n);a.equal(credit,14146900n);a.equal(fixed+credit,fund);
 a.equal(slots.get(4).amount+bonuses.get(4),50000000n);
 for(const [slot,base] of slots)a(base.amount+(bonuses.get(slot)??0n)<=50000000n);
 const observed=v.records.flatMap(r=>[r.effects,...r.voteOperation?[r.voteOperation]:[]]);
 a.equal(observed.filter(o=>o.method==='https-direct-json').length,v.terminalResponsesRetained);
 a.equal(observed.filter(o=>o.method==='browser-visible-json').length,v.browserProjectionsRetained);
 return Object.freeze({recordedConsistency:'MATCH',verifiedEffectProjections:30,verifiedIssuedTestTransferPairs:28,verifiedRejectOperationProjections:2,clearRecipientCount:15,bonusRecipients:12,allBonusRecipientLabelsMatchBase:true,totalFundedUnits:fund.toString(),totalPaidUnits:(fixed+credit).toString(),clearPaidUnits:fixed.toString(),bonusPaidUnits:credit.toString(),capSlot4Units:'50000000',signedEnvelopeReverified:false,ledgerEntryInclusionProven:false,currentStateVerified:false,separateCloseProof:false,paymentAuthority:false});
}
const PINS=Object.freeze({index:'260d65421e9e9a63a797a0fab06a373142d3bc03cd379ee3aa200768839ab936',intent:'9a3a4faeaa1d0a654f34a8be530464454893881917a77802382a4798cc32e0a9',rcProof:'b5320b2f9427970a267da6b2142f1c62b18686616c62b780b4c704216f382a99',g:'ea10a9fba60350fc0cc8bbe3de800c51fba768d95439fe7618d2a7c27c2115d7',r:'90cf1fe8eebad1b736a2291e7c490dc215e1af5e4d97eb81a2947e1b47054636'});
function readPinned(file,expected){
 const bytes=fs.readFileSync(file);a.equal(H(bytes),expected);return strictJson(bytes.toString('utf8'),160000);
}
function inputs(){
 const i=readPinned(path.join(__dirname,'receipt-index.json'),PINS.index),intent=readPinned(path.join(__dirname,'intended-policy.json'),PINS.intent);
 const g=readPinned(path.join(__dirname,'horizon-observation-20261228.json'),PINS.g);
 const p=readPinned(path.join(__dirname,'../rcusd-dec18/proof.json'),PINS.rcProof);
 const r=readPinned(path.join(__dirname,'../rcusd-dec18/horizon-effects-observation-20261228.json'),PINS.r);
 a.equal(g.receiptIndexSha256,PINS.index);a.equal(g.intentSha256,PINS.intent);a.equal(r.proofSha256,PINS.rcProof);
 return {i,intent,g,p,r};
}
function normalizeFresh(data,kind,rc){
 if(kind==='transaction'){a.equal(data.memo_type,'none');return selected(data,keys);}
 a(Array.isArray(data._embedded?.records));const rows=data._embedded.records;
 if(kind==='effects')return rows.map(row=>{const d=selected(row,effectKeys);if(rc&&Object.hasOwn(d,'account')){d.accountSha256=H(d.account);delete d.account;}return d;});
 const projected=rows.map(row=>selected(row,opKeys));
 if(!rc)return projected;
 return projected.map(row=>{
  a.equal(row.parameters.length,3);a.equal(scValToNative(decode(xdr.ScVal,row.parameters[2].value)),row.source_account);
  const sourceAccountSha256=H(row.source_account),parameterSha256=digest(row.parameters);
  const methodParameter=row.parameters[1],contractParameterSha256=digest(row.parameters[0]);
  const d={...row,sourceAccountSha256,parameterSha256,methodParameter,contractParameterSha256};
  delete d.parameters;delete d.source_account;return d;
 });
}
async function horizonGet(u){
 const response=await fetch(u,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
 if(!response.ok||response.url!==u||!response.body)throw Error('HORIZON_UNAVAILABLE');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{for(;;){const c=await reader.read();if(c.done)break;total+=c.value.byteLength;if(total>160000)throw Error('BODY_LIMIT');chunks.push(Buffer.from(c.value));}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return strictJson(Buffer.concat(chunks).toString('utf8'),160000);
}
async function checkFresh(companion,rc,{read=horizonGet}={}){
 const work=companion.records.flatMap(x=>[['transaction',x.transaction],['effects',x.effects],['operations',x.voteOperation]].filter(([,y])=>!!y).map(([kind,y])=>({hash:x.hash,kind,witness:y})));
 const result=[];
 for(const row of work){
  const u=url(row.hash,row.kind);a.equal(u,row.witness.url);let data;
  try{data=await read(u);}catch{result.push({hash:row.hash,kind:row.kind,status:'UNAVAILABLE'});break;}
  let status;try{status=digest(normalizeFresh(data,row.kind,rc))===row.witness.dataSha256?'MATCH':'MISMATCH';}catch{status='MISMATCH';}
  result.push({hash:row.hash,kind:row.kind,status});if(status!=='MATCH')break;
 }
 const status=result.length===work.length&&result.every(x=>x.status==='MATCH')?'MATCH':result.some(x=>x.status==='MISMATCH')?'MISMATCH':'UNAVAILABLE';
 return {status,plannedReads:work.length,completedReads:result.length,results:result,scope:'Explicit fresh historical Horizon GET only. No retry; stop on first discrepancy or unavailable record. No current state, ledger-entry inclusion or new transactions.'};
}
async function main(argv=process.argv.slice(2)){
 const {i,intent,g,p,r}=inputs();
 const summary={offline3gry:verify3gryProjection(i,intent,g),offlineRCUSD:verifyRcusdProjection(p,r)};
 if(argv.length){
  a.equal(argv.length,2);a.equal(argv[0],'--fresh');a(['3gry','rcusd'].includes(argv[1]));
  summary.fresh=await checkFresh(argv[1]==='3gry'?g:r,argv[1]==='rcusd');
  if(summary.fresh.status!=='MATCH')process.exitCode=71;
 }
 console.log(JSON.stringify(summary,null,2));
}
if(require.main===module)main().catch(()=>{console.error('Recorded public Horizon witness could not be verified. No transaction sent.');process.exitCode=71;});
module.exports={inputs,verify3gryProjection,verifyRcusdProjection,checkFresh,normalizeFresh,digest,PINS};
