'use strict';
// Browser-local, optional check. No bearer token, backend, ledger read, payment,
// sign-in persistence or authority. Address matching remains independent of Varial.
const proof=require('./role-address-proof.cjs');
const explanations={
 PLAN:'Reopen a supported native Testnet policy and check the address again.',
 CONTEXT:'This check is available only on the RoundClose policy page in a visible tab. Address lookup still works here.',
 PROVIDER:'Varial is unavailable. Keep using the address lookup or check the extension in this browser.',
 CONNECTED:'No Varial extension was detected. Address lookup still works without a wallet.',
 NOT_ALLOWED:'Varial access is unavailable. The check ended. Your role lookup is unchanged.',
 ACCESS_DENIED:'The connection was declined or could not be verified. You can still use the role lookup.',
 NETWORK:'Select Stellar Testnet in Varial. The check stopped before accepting a result.',
 ACCOUNT:'The selected wallet address did not match this role. Check the full address shown here.',
 DISMISSED:'Varial did not approve the message. Your role lookup is unchanged.',
 UNVERIFIED:'The wallet response could not be verified. No account confirmation was saved.',
 EXPIRED:'The two-minute check expired. Ignore any remaining wallet prompt.',
 CHANGED:'The selection changed. Ignore any remaining wallet prompt.',
 CLOCK:'Time could not be confirmed. Ignore any remaining wallet prompt.',
 CANCELLED:'Check cleared. Ignore any remaining wallet prompt.'
};
// Load the pinned extension SDK only on explicit Check Varial access.
let varial;
function provider(){
 if(!varial){
  const {isConnected,isAllowed,requestAccess,getNetwork,getAddress,signMessage}=require('@stellar/varial-sdk');
  varial=Object.freeze({isConnected,isAllowed,requestAccess,getNetwork,getAddress,signMessage});
 }
 return varial;
}
function mount(doc,host,read){
 const win=doc.defaultView;
 let active=null;
 const tag=(t,v,cls='')=>{const n=doc.createElement(t);n.textContent=v;if(cls)n.className=cls;return n};
 function stop(reason='CANCELLED'){if(active)active.check.invalidate(reason)}
 function clear(){stop('CHANGED');active=null;host.replaceChildren();host.hidden=true;}
 function select(){
  clear();
  const binding=read();
  if(!binding)return;
  let bound;
  try{bound=proof.scope(binding.raw,binding.selection)}catch{return}
  const details=tag('details','','policy-more role-proof');
  const summary=tag('summary','Check this address with Varial');
  const account=tag('code',bound.account);
  const title=tag('p',bound.label+' · Stellar Testnet');
  title.append(account);
  const help=tag('p','Optional. Select this Testnet account in Varial. Check access first. Connecting and signing a message each require a separate choice. Decline unexpected requests and all transactions.','subtle');
  const scope=tag('p','This tab verifies a signature for the address and plan. It cannot approve the plan, check a balance, vote or release funds. The result clears within two minutes.','subtle');
  help.id='address-proof-help';
  const btn=(text,id)=>{const b=tag('button',text,'button secondary');b.type='button';b.id=id;b.setAttribute('aria-describedby',help.id);return b};
  const begin=btn('Check Varial access','address-proof-start');
  const connect=btn('Connect Varial','address-proof-connect');
  const confirm=btn('Verify one message','address-proof-confirm');
  const cancel=btn('Clear check','address-proof-clear');
  const screen=tag('div','','actions');
  const content=tag('pre','','role-proof-message');
  content.id='address-proof-message';content.tabIndex=0;
  confirm.setAttribute('aria-describedby',help.id+' '+content.id);
  const note=tag('p','','subtle');
  note.id='address-proof-status';note.tabIndex=-1;note.setAttribute('role','status');note.setAttribute('aria-atomic','true');
  connect.hidden=connect.disabled=confirm.hidden=confirm.disabled=cancel.hidden=content.hidden=true;
  screen.append(begin,connect,confirm,cancel);
  details.append(summary,title,help,scope,note,content,screen);
  host.append(details);host.hidden=false;
  const environment=()=>({origin:win.location.origin,path:win.location.pathname,hash:win.location.hash,
    search:win.location.search,secure:win.isSecureContext,visible:doc.visibilityState==='visible',top:win.top===win.self});
  const usable=proof.contextOk(environment());
  if(!usable){begin.disabled=true;note.textContent=explanations.CONTEXT}
  function display(s){
   if(!active||active.binding!==binding)return;
   const ended=s.phase==='ended',offer=s.phase==='offer',review=s.phase==='review',showText=review||s.phase==='confirming';
   // Keep focus only when the transition removes the focused control. The
   // live region announces expiry without interrupting readers elsewhere.
   const focused=doc.activeElement;
   const displaced=focused===begin&&!ended||focused===connect&&!offer||
    focused===confirm&&!review||focused===content&&!showText||focused===cancel&&ended;
   begin.hidden=!ended;begin.disabled=!ended||!usable;
   connect.hidden=!offer;connect.disabled=!offer||!usable;
   confirm.hidden=!review;confirm.disabled=!review;cancel.hidden=ended;
   content.hidden=!showText;content.textContent=showText?s.text:'';
   const toClock=n=>new Date(n).toISOString().slice(11,19)+' UTC';
   if(ended)note.textContent=explanations[s.reason]||explanations.UNVERIFIED;
   else if(offer)note.textContent='No site access yet. Connect Varial shares your selected public address with roundclose.dolepee.com. Varial can remember this permission after you clear this check. You can revoke it in Varial. Continue only if you want to share the address above.';
   else if(s.phase==='connecting')note.textContent='Review the site and account in Varial. Allow only the public address connection. No signature is needed to connect.';
   else if(review)note.textContent='The selected address matches. Read the exact message below before signing it. This check expires at '+toClock(s.expiresAt)+'.';
   else if(s.phase==='checked')note.textContent='Signature verified at '+toClock(s.checkedAt)+' for the address above. This dated check does not follow later wallet changes. It clears by '+toClock(s.expiresAt)+'.';
   else note.textContent=s.phase==='checking'?'Checking existing Varial access…':'Compare the message below with Varial before signing. Decline any new access request, transaction or different message.';
   if(displaced&&details.open&&doc.visibilityState==='visible'&&s.reason!=='CHANGED')note.focus();
  }
  const check=proof.createCheck({
   selection:()=>read()===binding&&details.open&&host.isConnected?binding:null,
   environment,provider,wall:()=>Date.now(),monotonic:()=>win.performance.now(),
   random:()=>win.crypto.getRandomValues(new Uint8Array(24)),notify:display,
   delay:(fn,ms)=>win.setTimeout(fn,ms),cancelDelay:id=>win.clearTimeout(id)
  });
  active={check,binding};
  const valid=e=>e.isTrusted&&details.open&&host.isConnected&&active?.binding===binding&&read()===binding;
  begin.addEventListener('click',e=>{if(valid(e)&&!begin.disabled&&!begin.hidden)void check.checkAccess()});
  connect.addEventListener('click',e=>{if(valid(e)&&!connect.disabled&&!connect.hidden)void check.connect()});
  confirm.addEventListener('click',e=>{if(valid(e)&&!confirm.disabled&&!confirm.hidden)void check.confirm()});
  cancel.addEventListener('click',e=>{if(e.isTrusted&&active?.binding===binding){check.invalidate();begin.focus()}});
  details.addEventListener('toggle',()=>{if(!details.open)check.invalidate()});
 }
 win.addEventListener('pagehide',clear);
 win.addEventListener('hashchange',clear);
 win.addEventListener('popstate',clear);
 doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState!=='visible')stop()});
 win.addEventListener('focus',()=>{if(active)active.check.revalidate()});
 return Object.freeze({select,clear,stop});
}
module.exports=Object.freeze({mount});
