'use strict';

const {createRecovery,recoveryData}=require('./round-recovery.cjs');
const {createIndependentRecovery,SCHEMA,COMMITTEE,LAST,LOCAL}=require('./round-independent-files.cjs');
const {isIndependent}=require('./round-independent.cjs');
const {MODE,canOpen,canStart}=require('./round-independent-mode.cjs');
const LEGACY_LAST='roundclose/last-saved-testnet-round/v1';
const need=(ok,key)=>{if(!ok)throw Error(key)};

// Choose one journal. Never reinterpret an unsupported handoff as another path.
// A remembered address is only a shortcut, never evidence of contract state.
function createRecords(deps,mode=MODE){
 const {storage}=deps;
 const old=createRecovery(deps),pilot=createIndependentRecovery(deps);
 function start(inputs,salt){
  if(inputs?.path!=='independent')return old.start(inputs,salt);
  need(canStart(mode),'INDEPENDENT_START_OFF');
  return pilot.start(inputs,salt);
 }
 function reopen(raw){
  const schema=recoveryData.parse(raw)?.schema;
  if(schema===SCHEMA||schema===COMMITTEE){
   need(canOpen(mode),'INDEPENDENT_DISABLED');
   return pilot.reopen(raw);
  }
  need(['roundclose/round-handoff/v1','roundclose/round-handoff/v2'].includes(schema),'RECOVERY_SCHEMA');
  return old.reopen(raw);
 }
 function load(round){
  if(!recoveryData.contract(round))throw Error('EMPTY');
  if(storage.getItem(LOCAL+'/'+round)!==null){
   need(canOpen(mode),'INDEPENDENT_DISABLED');
   return pilot.load(round);
  }
  return old.load(round);
 }
 function remember(round,s){
  need(round===s.round,'RECOVERY_STALE');
  const key=isIndependent(s.plan)?LAST:LEGACY_LAST;
  storage.setItem(key,round);
  need(storage.getItem(key)===round,'STORAGE_LOCK');
 }
 const last=independent=>{
  if(independent)need(canOpen(mode),'INDEPENDENT_DISABLED');
  return storage.getItem(independent?LAST:LEGACY_LAST);
 };
 const result={start,reopen,load,remember,last,reviewClose:old.reviewClose};
 for(const method of ['assertSession','assertCurrent','serialize','save','original','markSent',
  'append','expireNeverSent','guidance','select','reconcile']){
  result[method]=(session,...args)=>{
   if(!isIndependent(session?.plan))return old[method](session,...args);
   need(canOpen(mode),'INDEPENDENT_DISABLED');
   return pilot[method](session,...args);
  };
 }
 return Object.freeze(result);
}
module.exports=Object.freeze({createRecords});
