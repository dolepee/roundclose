'use strict';
// Message proof for the selected plan and address only. Never an authentication
// service, live ledger check, award approval, authorization or payment route.
const Policy=require('./organizer-policy-artifact.cjs');
const {Keypair,Networks}=require('@stellar/stellar-sdk');
const {Buffer}=require('buffer');
const ORIGIN='https://roundclose.dolepee.com';
const network=Networks.TESTNET;
const methods=['isConnected','isAllowed','requestAccess','getNetwork','getAddress','signMessage'];
const maxMs=120000;
const freeze=Object.freeze;
const errors=new WeakMap();
function deny(code){const e=Error(code);errors.set(e,code);throw e;}
const must=(ok,code)=>{if(!ok)deny(code)};
const codes=new Set(['CONTEXT','PLAN','PROVIDER','CONNECTED','NOT_ALLOWED','ACCESS_DENIED','NETWORK','ACCOUNT','EXPIRED','CHANGED','DISMISSED','UNVERIFIED','CANCELLED','INPUT','CLOCK']);
function scope(raw,selection){
 const p=Policy.parseArtifact(raw);
 must(p.origin==='practice-manifest'&&p.policy.asset===Policy.NATIVE&&p.policy.recipients.length===3&&
  p.policy.dispute===1&&BigInt(p.branches.pool)<=(1n<<63n)-1n&&p.network==='Stellar Testnet','PLAN');
 const role=Policy.checkRole(raw,selection.address);
 must(role.artifactSha256===selection.artifactSha256&&role.role===selection.role&&
   Object.is(role.index,selection.index)&&['sponsor','reviewer','recipient'].includes(role.role),'PLAN');
 return freeze({account:selection.address,policy:p.artifactSha256,network,role:role.role,index:role.index,
  label:role.role==='sponsor'?'Sponsor':(role.role==='reviewer'?'Reviewer ':'Recipient ')+(role.index+1)});
}
function message(s,bytes,created){
 must(bytes instanceof Uint8Array&&bytes.length===24&&Number.isSafeInteger(created)&&created>0,'INPUT');
 const challenge=Buffer.from(bytes).toString('hex');
 return ['RoundClose wallet check','Verify this address only. No payment, vote, transaction or contract authorization.',
  'Origin: '+ORIGIN,'Network: '+network,'Account: '+s.account,'Listed role: '+s.label,
  'Intended policy SHA-256: '+s.policy,'Challenge: '+challenge,
  'Issued: '+new Date(created).toISOString(),'Expires: '+new Date(created+maxMs).toISOString()].join('\n');
}
function verifyMessage(address,text,value){
 // Varial 7 documents a base64 signature. Some supported extension versions
 // return the 64 bytes directly, as in the original local wallet integration.
 try{
  let b;
  if(value instanceof Uint8Array&&value.length===64)b=Buffer.from(value);
  else if(typeof value==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(value)){
   b=Buffer.from(value,'base64');if(b.toString('base64')!==value)return false;
  }else if(typeof value==='string'&&/^[a-fA-F0-9]{128}$/.test(value))b=Buffer.from(value,'hex');
  else return false;
  return b.length===64&&Keypair.fromPublicKey(address).verifyMessage(text,b)===true;
 }catch{return false}
}
function contextOk(e){
 return e?.origin===ORIGIN&&e.secure===true&&e.top===true&&e.visible===true&&
   e.path==='/policy/'&&e.search===''&&['','#open-plan'].includes(e.hash);
}
function createCheck({selection,environment,provider,wall,monotonic,random,notify,delay,cancelDelay}){
 let ticket=null,version=0;
 const status=(phase,info={})=>freeze({phase,...info,paymentAuthority:false,currentEligibilityVerified:false,
   currentAccountVerified:false,authenticatedSession:false,mayQuote:false,maySignTransaction:false,maySend:false,mayAdvance:false});
 function invalidate(reason='CANCELLED'){
  const t=ticket;ticket=null;version++;
  if(!t)return;
  if(t.timer!==undefined)cancelDelay(t.timer);t.message=null;t.wallet=null;t.calls=null;
  notify(status('ended',{reason:codes.has(reason)?reason:'CANCELLED'}));
 }
 function clock(t){
  const now=wall(),dt=monotonic();
  must(Number.isSafeInteger(now)&&now>=t.last&&Number.isFinite(dt)&&dt>=t.tick,'CLOCK');
  must(now-t.begin<maxMs&&dt-t.start<maxMs,'EXPIRED');
  t.last=now;t.tick=dt;return now;
 }
 function guard(t){
  must(ticket===t&&version===t.version,'CANCELLED');
  must(contextOk(environment()),'CONTEXT');
  const s=selection();
  must(s===t.binding&&s.selection===t.key&&s.raw===t.raw,'CHANGED');
  must(ticket===t&&version===t.version,'CANCELLED');
  const sdk=provider();
  must(t.wallet===sdk&&methods.every(k=>sdk[k]===t.calls[k]),'PROVIDER');
  return clock(t);
 }
 async function invoke(t,k,...args){
  guard(t);
  const r=await t.calls[k].call(t.wallet,...args);
  guard(t);must(r&&!r.error,k==='signMessage'?'DISMISSED':k==='requestAccess'?'ACCESS_DENIED':'PROVIDER');
  return r;
 }
 async function access(t){
  must((await invoke(t,'isConnected')).isConnected===true,'CONNECTED');
  const allowed=(await invoke(t,'isAllowed')).isAllowed;
  must(typeof allowed==='boolean','PROVIDER');
  return allowed;
 }
 async function account(t){
  const n=await invoke(t,'getNetwork');
  must(n.network==='TESTNET'&&n.networkPassphrase===network,'NETWORK');
  must((await invoke(t,'getAddress')).address===t.scope.account,'ACCOUNT');
 }
 async function stable(t){
  must(await access(t),'NOT_ALLOWED');
  await account(t);
 }
 function review(t){
  guard(t);
  t.message=message(t.scope,random(),t.begin);
  t.phase='review';
  notify(status('review',{text:t.message,expiresAt:t.begin+maxMs}));
  return true;
 }
 const fail=(t,e)=>{
  if(t===ticket)invalidate(errors.get(e)||'UNVERIFIED');
  return false;
 };
 async function checkAccess(){
  // A second click cannot restart or replace a pending check.
  if(ticket)return false;
  const t={version:++version,phase:'checking'};ticket=t;
  try{
   const context=environment();must(contextOk(context),'CONTEXT');
   t.binding=selection();
   must(t.binding&&Object.isFrozen(t.binding)&&Object.isFrozen(t.binding.selection),'CHANGED');
   t.key=t.binding.selection;t.raw=t.binding.raw;
   try{t.scope=scope(t.raw,t.key)}catch{deny('PLAN')}
   t.begin=t.last=wall();t.start=t.tick=monotonic();
   must(Number.isSafeInteger(t.begin)&&t.begin>0&&Number.isFinite(t.start)&&t.start>=0,'CLOCK');
   t.wallet=provider();must(t.wallet&&methods.every(k=>typeof t.wallet[k]==='function'),'PROVIDER');
   t.calls=freeze(Object.fromEntries(methods.map(k=>[k,t.wallet[k]])));
   t.timer=delay(()=>{if(ticket===t)invalidate('EXPIRED')},maxMs);
   notify(status('checking'));
   if(!await access(t)){
    guard(t);t.phase='offer';
    notify(status('offer',{expiresAt:t.begin+maxMs}));
    return false;
   }
   await account(t);
   return review(t);
  }catch(e){return fail(t,e)}
 }
 // Only the separate Connect button can consume the offer. Lost access
 // during later verification always ends the check.
 async function connect(){
  const t=ticket;if(!t||t.phase!=='offer')return false;
  t.phase='connecting';
  try{
   guard(t);notify(status('connecting'));
   must(!(await access(t)),'CHANGED');
   const result=await invoke(t,'requestAccess');
   must(result.address===t.scope.account,'ACCOUNT');
   await stable(t);
   return review(t);
  }catch(e){return fail(t,e)}
 }
 async function confirm(){
  const t=ticket;if(!t||t.phase!=='review')return false;
  t.phase='confirming';
  try{
   guard(t);notify(status('confirming',{text:t.message,expiresAt:t.begin+maxMs}));await stable(t);guard(t);
   const text=t.message;
   const r=await invoke(t,'signMessage',text,freeze({address:t.scope.account,networkPassphrase:network}));
   must(r.signerAddress===t.scope.account,'ACCOUNT');
   must(verifyMessage(t.scope.account,text,r.signedMessage),'UNVERIFIED');
   t.message=null;
   await stable(t);
   const at=guard(t);t.phase='checked';
   notify(status('checked',{checkedAt:at,expiresAt:t.begin+maxMs}));
   return true;
  }catch(e){return fail(t,e)}
 }
 function revalidate(){
  const t=ticket;
  if(!t)return false;
  try {guard(t);return true}catch(e){return fail(t,e)}
 }
 return freeze({checkAccess,connect,confirm,invalidate,revalidate});
}
module.exports=freeze({createCheck,scope,contextOk,verifyMessage,maxMs});
