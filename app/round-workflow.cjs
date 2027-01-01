'use strict';
// The controller is instance-local. A signed envelope exists only between two
// separate user gestures. Neither a saved file nor a prior account check can
// stand in for the fresh checks at the end of either gesture.
const {compare,available,checkQuote,recheck}=require('./round-match.cjs');
const {isIndependent,choices,initialState}=require('./round-independent.cjs');
const {MODE,canAct,canOpen}=require('./round-independent-mode.cjs');
const {ceiling}=require('./round-start.cjs');
const {currentStep,canEnd}=require('./round-deadline.cjs');
const F=Object.freeze;
const need=(x,k)=>{if(!x)throw Error(k)};
// A request crossing a ledger boundary may produce a newer RPC tip than
// the exact point requested. Use the last checked close only as a scheduling
// hint for the two user-initiated rechecks. The next read must still validate
// independently. This neither predicts a ledger nor retries a failed call.
function readDelay(nowMs,closedAtMs,expiresAtMs){
 const age=nowMs-closedAtMs;
 if(![nowMs,closedAtMs,expiresAtMs].every(Number.isSafeInteger)||
    closedAtMs<=0||age<0||age>420000)return 0;
 const phase=age%5000;
 // A five-second cadence is a Testnet observation, never a contract rule.
 // Prefer the start of a cycle. Leave room for the full bounded read and
 // the unchanged signature safety margin. No waiting near the deadline.
 if(phase<=1250)return 0;
 const wait=5250-phase;
 return expiresAtMs-nowMs>180000+15000+wait?wait:0;
}
function pauseBeforeRead(ms,signal){
 if(signal.aborted)return Promise.reject(Error('CANCELLED'));
 if(ms===0)return Promise.resolve();
 need(Number.isInteger(ms)&&ms>0&&ms<4000,'CLOCK');
 return new Promise((resolve,reject)=>{
  const cancel=()=>{clearTimeout(timer);reject(Error('CANCELLED'));};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms);
  signal.addEventListener('abort',cancel,{once:true});
 });
}
function createWorkflow({tx,observation,records,transport,wallet,lock,now,monotonic,enabled,mode=MODE}){
 let session=null,saved=false,run=null,revision=0,ticket=null,identity=null,wire=null;
 let seen=null,outcome=null,canRetire=false,needsFreshState=false;
 function clearReview(){ticket=null;identity=null;wire=null;}
 const pilot=()=>isIndependent(session?.plan);
 function clearChoice(){
  if(!pilot()){
   if(session?.deadlineClose&&!session.pending){
    try{session=records.reviewClose(session,null);}
    catch{session=null;saved=false;outcome=null;}
    needsFreshState=true;
   }
   return;
  }
  seen=null;
  if(!session.pending&&session.selection){
   // Another tab can replace a record while the original review is open.
   // Never resurrect an old choice when the stored prefix has moved.
   try{session=records.select(session,null);}
   catch{session=null;saved=false;outcome=null;}
  }
 }
 function invalidate(){
  revision++;clearReview();canRetire=false;
  if(run)run.cancel.abort();
  clearChoice();
 }
 function forget(){invalidate();session=null;saved=false;seen=null;outcome=null;needsFreshState=false;}
 function select(s,local=false){
  need(!run,'BUSY');
  if(isIndependent(s?.plan)){
   need(canOpen(mode)&&(!s.selection||s.pending&&local),'RECOVERY_SELECTION');
   records.assertSession(s);
  }else{
   need(!s?.deadlineClose||s.pending,'RECOVERY_SELECTION');
   records.serialize(s);
  }
  if(local)records.assertCurrent(s);
  forget();session=s;saved=local;
 }
 function options(){
  if(!pilot()||!saved||!seen||!session.reconciled||session.pending||session.proof?.state.closed||
   !canAct(mode,session,'access')||seen.ledger<session.plan.planningLedger)return F([]);
  return choices(session.plan,session.proof?.state??initialState(),session.completed,seen.ledger);
 }
 // This is a local, unreserved choice. The next estimate independently
 // rechecks the same history, action, caller, destination and deadline.
 function choose(key){
  need(!run&&pilot()&&saved&&!session.pending,'ORIGINAL_ONLY');
  revision++;clearReview();canRetire=false;
  try{
   if(key===null){session=records.select(session,null);return;}
   need(seen&&session.reconciled,'STATE_REQUIRED');
   compare(session,seen,now(),observation.isObservation);
   const step=options().find(t=>t.actionKey===key);
   need(step,'INELIGIBLE_ACTION');
   const next=records.select(session,step,seen.ledger);
   available(next,seen);
   session=next;outcome=null;
  }catch(e){clearChoice();throw e;}
 }
 function snapshot(){
  return F({session,saved,busy:!!run,identity,observation:needsFreshState?null:seen,
   ...(needsFreshState?{needsFreshState:true}:{}),quote:ticket?.quote??null,
   signed:wire!==null,outcome,canRetire,revision,...(pilot()?{options:options(),mode}:{})});
 }
 function active(){return run?.cancel.signal??null}
 function activeAction(){return run&&!run.cancel.signal.aborted?run.capability:null}
 async function action({online=true,capability='transaction',stored=true,exclusive=true},perform){
  need(!run,'BUSY');
  if(online){
   try{
    need(enabled(capability)===true,'UNAVAILABLE');
    if(pilot())need(canAct(mode,session,capability),'INDEPENDENT_DISABLED');
   }catch(error){invalidate();throw error;}
  }
  if(exclusive)need(session&&(!stored||saved),'SAVE_FIRST');
  const marker=++revision,round=session?.round,started=now(),start=monotonic();
  let last=started,previous=start;
  const control={cancel:new AbortController(),capability:online?capability:null};
  run=control;
  const guard=()=>{
   need(run===control&&!control.cancel.signal.aborted&&marker===revision&&
    (!exclusive||round===session?.round),'CANCELLED');
   if(online)need(enabled(capability)===true,'UNAVAILABLE');
   const time=now(),mono=monotonic();
   need(Number.isSafeInteger(time)&&time>=last&&Number.isFinite(mono)&&mono>=previous&&
    Math.abs(time-started-(mono-start))<=2000&&time-started<=120000,'CLOCK');
   last=time;previous=mono;
   if(exclusive&&stored)records.assertCurrent(session);
   return time;
  };
  async function execute(){
   guard();
   const signal=control.cancel.signal;
   let timer,release;
   const interrupted=new Promise((resolve,reject)=>{
    release=()=>reject(Error('CANCELLED'));
    signal.addEventListener('abort',release,{once:true});
    timer=setTimeout(()=>{reject(Error('CLOCK'));control.cancel.abort();},120000);
   });
   try{
    const result=await Promise.race([interrupted,perform(guard)]);
    guard();return result;
   }finally{clearTimeout(timer);signal.removeEventListener('abort',release);}
  }
  try{return exclusive?await lock(round,execute):await execute();}
  catch(e){clearReview();canRetire=false;clearChoice();throw e;}
  finally{if(run===control){run=null;control.cancel.abort();}}
 }
 async function persist(){
  return action({online:false,stored:false},()=>{
   clearReview();session=records.save(session);saved=true;seen=null;
   records.assertCurrent(session);return session.round;
  });
 }
 async function clock(){
  need(!session,'ROUND_SELECTED');
  return action({exclusive:false,stored:false,capability:'clock'},guard=>transport.clock(guard));
 }
 async function read(guard){
  const current=session;
  // Keep the last ledger as a rollback guard. If the new check fails,
  // its predecessor can no longer be selected as a close observation.
  const fixed=canEnd(current.plan,current.completed);
  if(fixed)needsFreshState=true;
  const x=await transport.read(current,guard,activeAction()==='quote');
  const at=guard();
  need(session===current,'CHANGED');
  compare(current,x,at,observation.isObservation);
  if(seen&&seen.round===session.round)need(x.ledger>=seen.ledger&&
   (x.ledger===seen.ledger?x.hash===seen.hash:x.closedAtMs>seen.closedAtMs),'STALE_LEDGER');
  if((pilot()||fixed)&&seen?.ledger===x.ledger)need(seen.entrySetSha256===x.entrySetSha256,'STATE_CHANGED');
  seen=x;needsFreshState=false;
  return x;
 }
 async function checkState(){
  return action({stored:false,capability:'check-state'},async guard=>{
   clearReview();
   if(saved)records.assertCurrent(session);
   if(session.deadlineClose&&!session.pending)clearChoice();
   if(pilot()){
    need(!session.pending,'ORIGINAL_ONLY');
    if(session.selection)session=records.select(session,null);
   }
   const x=await read(()=>{if(saved)records.assertCurrent(session);return guard();});
   guard();
   if(pilot()&&saved)session=records.reconcile(session,x,guard());
   if(outcome==='RECEIPT')outcome='RECONCILED';
   return x;
  });
 }
 // A new user gesture chooses close only from the current matched state.
 // This does not contact the wallet, reserve a hash or edit the saved plan.
 async function reviewClose(){
  return action({online:false},guard=>{
   need(!pilot()&&!session.pending&&!session.deadlineClose&&!ticket&&
    canEnd(session.plan,session.completed)&&currentStep(session),'ORIGINAL_ONLY');
   need(seen&&!needsFreshState&&outcome!=='RECEIPT','STATE_REQUIRED');
   clearReview();canRetire=false;
   needsFreshState=true;
   session=records.reviewClose(session,seen,guard());
   needsFreshState=false;
   return session.deadlineClose;
  });
 }
 function actionable(){
  if(pilot()){
   need(!session.pending&&!session.proof?.state.closed,'ORIGINAL_ONLY');
   need(session.selection&&session.reconciled&&seen,'STATE_REQUIRED');
  }else{
   need(session&&!session.pending&&currentStep(session),'ORIGINAL_ONLY');
   need(!needsFreshState,'STATE_REQUIRED');
   if(!session.deadlineClose&&seen&&canEnd(session.plan,session.completed))
    need(seen.ledger<currentStep(session).allowed.through,'REVIEW_ENDED');
  }
 }
 async function access(connect=false){
  return action({capability:connect?'connect':'access'},async guard=>{
   actionable();
   need(!connect||identity==='permission','PERMISSION_CHANGED');
   clearReview();
   const value=await wallet.access(session,guard,connect);
   guard();need(value==='permission'||value==='match','WALLET_ACCOUNT');
   identity=value;
   return value;
  });
 }
 async function estimate(capText){
  return action({capability:'quote'},async guard=>{
   actionable();
   need(identity==='match'&&!ticket,'ADDRESS_FIRST');
   const s=session,n=s.completed,cap=ceiling(s,capText);
   await wallet.verify(s,guard);
   const first=await read(guard),actor=available(s,first);
   const input=F({plan:s.plan,saltHex:s.saltHex,ordinal:n,ledger:first.ledger,
    sequence:actor.sequence,nowMs:guard(),...(pilot()||s.deadlineClose?{session:s,observation:first}:{})});
   const unsigned=tx.prepare(input);
   const simulationRaw=await transport.simulate(unsigned,guard);
   guard();
   const quote=tx.assemble({...input,...cap,simulationRaw});
   await wallet.verify(s,guard);
   const at=guard();compare(s,first,at,observation.isObservation);
   checkQuote(s,quote,tx.isQuote,at,first);
   need(quote.ledger===first.ledger&&quote.feeCapStroops===cap.feeCapStroops&&
    BigInt(quote.feeStroops)<=BigInt(cap.feeCapStroops),'FEE_LIMIT');
   ticket=F({quote,first,created:at,tick:monotonic()});
   return quote;
  });
 }
 function review(q,at,o){
  need(ticket&&ticket.quote===q&&identity==='match'&&
   at>=ticket.created&&monotonic()>=ticket.tick&&
   Math.abs((at-ticket.created)-(monotonic()-ticket.tick))<=2000,'STALE_REVIEW');
  checkQuote(session,q,tx.isQuote,at,o);
 }
 async function fresh(q,guard){
  const start=guard();
  review(q,start,ticket.first);
  const delay=readDelay(start,seen.closedAtMs,q.expiresAtMs);
  if(delay){
   await pauseBeforeRead(delay,active());
   // The same tab, active action, saved record and review must still hold.
   review(q,guard(),ticket.first);
  }
  await wallet.verify(session,guard);
  const x=await read(guard);
  recheck(ticket.first,x,q.actor);
  review(q,guard(),x);
  return x;
 }
 async function sign(q){
  return action({capability:'sign'},async guard=>{
   actionable();
   need(wire===null&&q&&q===ticket?.quote,'STALE_REVIEW');
   const head=await fresh(q,guard);
   // Persist hash and terms before asking the extension. No raw signature,
   // signed envelope or generic signing API is saved in browser storage.
   session=pilot()?records.original(session,q,ticket.first,guard(),head):records.original(session,q,ticket.first);
   const check=()=>{
    const at=guard();
    review(q,at,head);
    return at;
   };
   // A fresh ledger is required when the wallet request starts. Do not
   // pretend that reading a long prompt keeps the prior ledger fresh.
   const beforePrompt=()=>compare(session,head,check(),observation.isObservation);
   beforePrompt();
   const result=await wallet.sign(session,q,check,beforePrompt);
   check();
   need(tx.checkSigned(q,result)===true,'SIGNATURE');
   wire=result;
   return q.txHash;
  });
 }
 async function send(q){
  return action({capability:'send'},async guard=>{
   need(q&&q===ticket?.quote&&wire&&session.pending?.txHash===q.txHash&&
    session.pending.sent===false,'ORIGINAL_ONLY');
   const head=await fresh(q,guard);
   await wallet.verify(session,guard);
   const at=guard();
   compare(session,head,at,observation.isObservation);
   review(q,at,head);
   need(tx.checkSigned(q,wire)===true,'SIGNATURE');
   const candidate=wire;
   session=records.markSent(session);
   clearReview();outcome='UNKNOWN';
   // A timeout, hidden tab or any other uncertain response leaves exactly
   // this hash locked. There is no resubmit, even after reloading the page.
   const status=await transport.send(q,candidate,guard);
   guard();outcome=status;return status;
  });
 }
 async function lookup(){
  return action({capability:'lookup'},async guard=>{
   need(session.pending&&!wire,'ORIGINAL_ONLY');
   clearReview();canRetire=false;
   const {txHash,sent}=session.pending;
   const r=await transport.receipt(txHash,guard);guard();
   if(r.status!=='SUCCESS'){
    need(['NOT_FOUND','FAILED'].includes(r.status),'RECEIPT_MISMATCH');
    outcome=r.status;
    canRetire=session.locallyReserved===true&&!sent&&r.status==='NOT_FOUND'&&(!pilot()||canAct(mode,session,'retire'));
    return r.status;
   }
   session=records.append(session,r.raw);
   outcome='RECEIPT';seen=null;
   // A successful receipt stays durable even if the next independent balance
   // check is unavailable. A claim or refund is never inferred from a timeout.
   const observed=await read(guard);
   if(pilot())session=records.reconcile(session,observed,guard());
   outcome='RECONCILED';return outcome;
  });
 }
 async function retire(){
  return action({capability:'retire'},async guard=>{
   need(canRetire&&!wire&&session.pending?.sent===false&&outcome==='NOT_FOUND','ORIGINAL_ONLY');
   canRetire=false;
   const o=await read(guard);
   session=records.expireNeverSent(session,o,guard());
   clearReview();seen=null;outcome='RETIRED';return outcome;
  });
 }
 function checkExpiry(){
  if(!ticket||run)return false;
  try{review(ticket.quote,now(),ticket.first);return false}
  catch{invalidate();return true}
 }
 return F({select,choose,reviewClose,snapshot,forget,invalidate,active,activeAction,persist,clock,checkState,access,estimate,
  sign,send,lookup,retire,checkExpiry});
}
module.exports=F({createWorkflow,readDelay,pauseBeforeRead});
