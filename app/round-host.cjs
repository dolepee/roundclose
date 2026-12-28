'use strict';
// Separate Testnet page. A file, URL or saved browser record cannot request a
// wallet action. The visible page and current explicit user action must match.
const tx=require('./round-tx.cjs');
const observation=require('./round-observe.cjs');
const {createRecovery,LIMIT}=require('./round-recovery.cjs');
const {createTransport,browserRequest}=require('./round-rpc.cjs');
const {createWallet}=require('./round-wallet.cjs');
const {createWorkflow}=require('./round-workflow.cjs');
const {createStatements}=require('./round-statement.cjs');
const {mount}=require('./round-panel.cjs');
const F=Object.freeze;
const ORIGIN='https://roundclose.dolepee.com';
// Separate the network and wallet effects of each gesture. Even on the
// canonical page, a quote can never open a signature or dispatch a payment.
const state=F(['getNetwork','getLedgerEntries','getLedgers','horizonPoint']);
const identity=F(['isConnected','isAllowed','getNetwork:wallet','getAddress']);
const actions=F({
 clock:F(['getNetwork','getLatestLedger','getLedgers','horizonPoint']),
 'check-state':state,retire:state,lookup:F(['getTransaction',...state]),
 access:identity,connect:F([...identity,'requestAccess']),
 quote:F([...identity,...state,'simulateTransaction']),
 sign:F([...identity,...state,'signTransaction']),
 send:F([...identity,...state,'sendTransaction'])
});
function permitted(w,task){
 if(!canonical(w)||typeof task!=='string'||!Object.hasOwn(actions,task))return false;
 if(typeof w.navigator?.userActivation?.isActive!=='boolean')return false;
 if(task!=='clock'&&typeof w.navigator.locks?.request!=='function')return false;
 return !actions[task].includes('isConnected')||typeof w.crypto?.getRandomValues==='function';
}
function allows(w,task,method){
 return permitted(w,task)&&actions[task].includes(method);
}
const LAST='roundclose/last-saved-testnet-round/v1';
function canonical(w){
 return w.isSecureContext===true&&w.top===w&&w.location.origin===ORIGIN&&
  (w.location.pathname==='/round/'||w.location.pathname==='/round')&&w.location.search===''&&
  ['','#main'].includes(w.location.hash)&&w.document.visibilityState==='visible'&&w.document.prerendering!==true;
}
function boot(w){
 const doc=w.document,enabled=task=>permitted(w,task);
 const now=()=>Date.now(),monotonic=()=>w.performance.now();
 const store=F({getItem:k=>w.localStorage.getItem(k),setItem:(k,v)=>w.localStorage.setItem(k,v)});
 const records=createRecovery({deriveRound:tx.deriveRound,storage:store,isObservation:observation.isObservation,isQuote:tx.isQuote});
 const statements=createStatements();
 let flow,api;
 function requireAction(method){
  if(!allows(w,flow?.activeAction(),method))throw Error('UNAVAILABLE');
 }
 const request=browserRequest({fetcher:(...args)=>{
  const [url,opts]=args;
  if(opts.method==='POST'){
   const method=JSON.parse(opts.body).method;
   if(url!=='https://soroban-testnet.stellar.org/'||![...state.slice(0,3),'getLatestLedger','getTransaction','simulateTransaction','sendTransaction'].includes(method))throw Error('UNAVAILABLE');
   requireAction(method);
  }else{
   if(opts.method!=='GET'||!/^https:\/\/horizon-testnet\.stellar\.org\/ledgers\/[1-9]\d{0,9}$/.test(url))throw Error('UNAVAILABLE');
   requireAction('horizonPoint');
  }
  return w.fetch(...args);
 },active:()=>flow.active()});
 const transport=createTransport({request,observation,now,monotonic,statements});
 const wallet=createWallet({provider(){
  requireAction('isConnected');
  if(!api){
   const {isConnected,isAllowed,getNetwork,getAddress,requestAccess,signTransaction}=require('@stellar/varial-sdk');
   const scoped=(method,fn)=>(...args)=>{
    requireAction(method);
    return fn(...args);
   };
   api=F({isConnected:scoped('isConnected',isConnected),isAllowed:scoped('isAllowed',isAllowed),
    getNetwork:scoped('getNetwork:wallet',getNetwork),getAddress:scoped('getAddress',getAddress),
    requestAccess:scoped('requestAccess',requestAccess),signTransaction:scoped('signTransaction',signTransaction)});
  }
  return api;
 }});
 async function lock(id,execute){
  if(!w.navigator.locks?.request)throw Error('STORAGE_LOCK');
  return w.navigator.locks.request('roundclose:'+id,{mode:'exclusive',ifAvailable:true},async acquired=>{
   if(!acquired)throw Error('OTHER_TAB');
   return execute();
  });
 }
 flow=createWorkflow({tx,observation,records,transport,wallet,lock,now,monotonic,enabled});
 const remember=round=>{store.setItem(LAST,round);if(store.getItem(LAST)!==round)throw Error('STORAGE_LOCK')};
 const last=()=>store.getItem(LAST);
 mount({w,doc,records,flow,statements,remember,last,enabled,limit:LIMIT});
}
module.exports=F({boot,canonical,permitted,allows});
