'use strict';
// One Testnet provider and the matching point header. No automatic retries,
// polling, alternate hosts, credentials, account logging or storage.
const {strictJson}=require('./public-native-round-readonly.cjs');
const {xdr}=require('@stellar/stellar-sdk');
const RPC='https://soroban-testnet.stellar.org/';
const HORIZON='https://horizon-testnet.stellar.org/ledgers/';
const F=Object.freeze;
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const base64=x=>typeof x==='string'&&x.length>0&&x.length<=500000&&x.length%4===0&&/^[a-zA-Z0-9+/]+={0,2}$/.test(x);
const ledger=x=>Number.isSafeInteger(x)&&x>=1&&x<=0xffffffff;
const must=(x,why)=>{if(!x)throw Error(why)};
function response(raw,id,cap){
 const x=strictJson(raw,cap);
 must(x&&Object.keys(x).length===3&&x.id===id&&x.jsonrpc==='2.0'&&
  x.result&&Object.getPrototypeOf(x.result)===Object.prototype,'RPC_ENVELOPE');
 return x.result;
}
// The clock consumes the ledger header. Two nodes can serialize operation
// changes in a different order. Require both canonical close records to
// embed that same verified header and agree on the transaction set, ordered
// results and upgrades. No balances or payments are inferred from these data.
function sameClockLedger(latest,point){
 // inspectClock already checked the point metadata and header against Horizon.
 if(latest===point.metadataXdr)return true;
 try{
  function unpack(raw){
   const m=xdr.LedgerCloseMeta.fromXDR(raw,'base64');
   must(m.type==='v2'&&m.toXDR('base64')===raw&&
    m.v2.ledgerHeader.toXDR('base64')===point.headerXdr,'CLOCK_MISMATCH');
   return m.v2;
  }
  const left=unpack(latest),right=unpack(point.metadataXdr);
  const same=(a,b)=>a.toXDR('base64')===b.toXDR('base64');
  const ordered=(a,b,key)=>a.length===b.length&&a.every((v,i)=>same(v[key],b[i][key]));
  return same(left.txSet,right.txSet)&&ordered(left.txProcessing,right.txProcessing,'result')&&
   ordered(left.upgradesProcessing,right.upgradesProcessing,'upgrade');
 }catch{return false}
}
function createTransport({request,observation,now,monotonic,statements}){
 must([request,now,monotonic].every(f=>typeof f==='function')&&observation,'TRANSPORT');
 const sent=new Set();
 function series(guard){
  const start=monotonic();
  let prior=start;
  const left=()=>{guard();const n=monotonic();
   must(Number.isFinite(n)&&n>=prior&&n-start<15000,'REQUEST_WINDOW');
   prior=n;return Math.min(5000,Math.ceil(15000-(n-start)));
  };
  async function rpc(id,method,params,cap){
   const raw=await request(F({url:RPC,body:JSON.stringify({jsonrpc:'2.0',id,method,params}),cap,timeout:left()}));
   left();
   return {raw,result:response(raw,id,cap)};
  }
  async function point(l,estimate=false){
   must(ledger(l),'LEDGER');
   const header=async()=>request(F({url:HORIZON+String(l),body:null,cap:100000,timeout:left()}));
   const checkpoint=rpc(3,'getLedgers',{startLedger:l,pagination:{limit:1}},1500000);
   // Only an unsigned estimate can overlap these two reads. Both have the
   // batch's exact ledger. Finish both bounded requests before proceeding
   // or reporting an error. No simulation starts until inspect succeeds.
   if(estimate===true){
    const [cp,h]=await Promise.allSettled([checkpoint,header()]);
    left();
    if(cp.status==='rejected')throw cp.reason;
    if(h.status==='rejected')throw h.reason;
    return {checkpointRaw:cp.value.raw,horizonRaw:h.value};
   }
   const cp=await checkpoint;
   const horizonRaw=await header();
   left();
   return {checkpointRaw:cp.raw,horizonRaw};
  }
  async function network(){
   const n=await rpc(1,'getNetwork',{},8192);
   observation.network(n.raw);
   return n.raw;
  }
  return {rpc,point,network,left};
 }
 async function clock(guard){
  const q=series(guard),networkRaw=await q.network();
  // The latest ledger includes full ledger-close metadata. Use the same
  // streaming bound as the point request, even for a clock-only check.
  const {result:r}=await q.rpc(2,'getLatestLedger',{},1500000);
  must(ledger(r.sequence)&&r.protocolVersion===30&&hex(r.id)&&
   typeof r.closeTime==='string'&&typeof r.headerXdr==='string'&&typeof r.metadataXdr==='string','LATEST_LEDGER');
  const pair=await q.point(r.sequence);
  const x=observation.inspectClock({networkRaw,...pair,nowMs:now()});
  const point=strictJson(pair.checkpointRaw,1500000).result.ledgers[0];
  const header=strictJson(pair.horizonRaw,100000).header_xdr;
  // Both encodings below have already been decoded and tied to the same
  // hash by inspectClock (bare header and history entry respectively).
  must(x.ledger===r.sequence&&x.hash===r.id&&String(x.closedAtMs/1000)===r.closeTime&&
   (r.headerXdr===header||r.headerXdr===point.headerXdr)&&sameClockLedger(r.metadataXdr,point),'CLOCK_MISMATCH');
  q.left();
  return x;
 }
 async function read(session,guard,estimate=false){
  const {plan,round,completed}=session;
  const context=plan.path==='independent'?{plan,round,completed,session}:{plan,round,completed};
  const keys=observation.keys(context);
  must(Array.isArray(keys)&&keys.length===12&&new Set(keys).size===12&&keys.every(base64),'LEDGER_KEYS');
  const q=series(guard),networkRaw=await q.network();
  const b=await q.rpc(2,'getLedgerEntries',{keys,xdrFormat:'base64'},1500000);
  const l=observation.ledger(b.raw);
  must(ledger(l)&&b.result.latestLedger===l,'LEDGER');
  const pair=await q.point(l,estimate);
  const x=observation.inspect({...context,networkRaw,batchRaw:b.raw,...pair,nowMs:now()});
  q.left();
  must(observation.isObservation(x)&&x.ledger===l&&x.hash&&x.completed===completed&&x.round===round,'OBSERVATION');
  statements.remember(session,x,b.result,pair);
  q.left();
  return x;
 }
 async function simulate(prepared,guard){
  must(base64(prepared.unpreparedXdr)&&['record','enforce'].includes(prepared.authMode),'SIMULATION_INPUT');
  const {raw}=await series(guard).rpc(4,'simulateTransaction',
   {transaction:prepared.unpreparedXdr,authMode:prepared.authMode,useUpgradedAuth:true},1500000);
  return raw;
 }
 async function send(quote,wire,guard){
  const h=quote.txHash;
  must(hex(h)&&!sent.has(h)&&base64(wire),'ORIGINAL_ONLY');
  guard();sent.add(h);
  const {result:r}=await series(guard).rpc(5,'sendTransaction',{transaction:wire},100000);
  must(r.hash===h&&['PENDING','DUPLICATE','ERROR','TRY_AGAIN_LATER'].includes(r.status),'SEND_UNCERTAIN');
  // No response status proves inclusion. Only look up this original hash.
  return r.status;
 }
 async function receipt(h,guard){
  must(hex(h),'ORIGINAL_ONLY');
  const {result:r,raw}=await series(guard).rpc(6,'getTransaction',{hash:h},1000000);
  must(['NOT_FOUND','SUCCESS','FAILED'].includes(r.status)&&
   (r.status==='NOT_FOUND'?(r.txHash===undefined||r.txHash===h):r.txHash===h),'RECEIPT_MISMATCH');
  return F({status:r.status,raw:r.status==='SUCCESS'?raw:null});
 }
 return F({clock,read,simulate,send,receipt});
}
// A short-lived fetch shared by the six fixed calls above. The caller owns the
// abort signal so switching rounds or hiding a page cancels outstanding reads.
function browserRequest({fetcher,active}){
 return async function({url,body,cap,timeout}){
  must((url===RPC&&typeof body==='string')||
   (body===null&&url.startsWith(HORIZON)&&/^[1-9][0-9]{0,9}$/.test(url.slice(HORIZON.length))&&
    ledger(Number(url.slice(HORIZON.length)))),'ORIGIN');
  const parent=active(),c=new AbortController(),cancel=()=>c.abort();
  must(parent&&!parent.aborted,'CANCELLED');
  parent.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  let stream;
  try{
   const r=await fetcher(url,{...(body===null?{method:'GET'}:
    {method:'POST',body,headers:{'Content-Type':'application/json'}}),
     signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',mode:'cors'});
   must(!c.signal.aborted&&r.status===200&&r.ok&&!r.redirected&&r.url===url&&
     /^application\/(?:json|hal\+json)(?:\s*;|$)/i.test(r.headers.get('content-type')||'')&&r.body,'PUBLIC_RESPONSE');
   const size=r.headers.get('content-length');
   must(size===null||(/^[0-9]+$/.test(size)&&Number(size)<=cap),'RESPONSE_SIZE');
   const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
   stream=r.body.getReader();
   let text='',bytes=0;
   for(;;){
    const {value,done}=await stream.read();
    must(!c.signal.aborted,'CANCELLED');
    if(done)break;
    bytes+=value.byteLength;
    must(bytes<=cap,'RESPONSE_SIZE');
    text+=decoder.decode(value,{stream:true});
   }
   text+=decoder.decode();
   must(bytes>0&&text.charCodeAt(0)!==0xfeff,'RESPONSE_FORMAT');
   return text;
  }catch(e){
   cancel();
   if(stream)try{void stream.cancel().catch(()=>{});}catch{}
   throw Error('PUBLIC_READ_UNAVAILABLE');
  }finally{clearTimeout(timer);parent.removeEventListener('abort',cancel);}
 };
}
module.exports=F({createTransport,browserRequest});
