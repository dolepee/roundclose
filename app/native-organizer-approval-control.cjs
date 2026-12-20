'use strict';

// Staged UI, mounted by the isolated browser fixture only. Existing runtime
// organizer routes must not import this module or expose the signed result.
const {Networks}=require('@stellar/stellar-sdk');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function quote(v){
 const n=BigInt(v), part=(n%10000000n).toString().padStart(7,'0').replace(/0+$/,'');
 return String(n/10000000n)+(part?'.'+part:'');
}
function renderOrganizerApprovalControl(envelope){
 return '<section aria-labelledby="native-approval-title" data-approval-result="not-requested" data-organizer-approval-fixture>'+
  '<p>Isolated Stellar Testnet fixture. No transaction can be submitted from this control.</p>'+
  '<h1 id="native-approval-title">Review exact organizer approval</h1>'+
  '<dl><dt>Action</dt><dd>'+esc(envelope.phase==='deploy'?'Deploy round':'Fund round')+'</dd>'+
  '<dt>Organizer</dt><dd><code>'+esc(envelope.source)+'</code></dd>'+
  '<dt>Round</dt><dd><code>'+esc(envelope.round)+'</code></dd>'+
  '<dt>Native grant pool</dt><dd>'+esc(quote(envelope.poolBaseUnits))+' test XLM</dd>'+
  '<dt>Maximum transaction fee</dt><dd>'+esc(quote(envelope.feeStroops))+' test XLM</dd>'+
  '<dt>Valid until</dt><dd>'+esc(envelope.expires)+' or before ledger '+esc(envelope.expiresBeforeLedger)+', whichever is earlier</dd>'+
  '<dt>Exact fingerprint</dt><dd><code>'+esc(envelope.hash)+'</code></dd></dl>'+
  '<p><label><input type="checkbox"> I checked the organizer, action, amount, fee and expiry.</label></p>'+
  '<button type="button" aria-describedby="fixture-approval-explanation" disabled>Request fixture wallet signature</button>'+
  '<p id="fixture-approval-explanation">Requests a simulated signature only. Nothing is sent to Stellar.</p>'+
  '<h2>Approval status</h2><p id="fixture-approval-state" role="status">Not requested.</p>'+
  '<h2>Submission status</h2><p id="fixture-submission-state">Not submitted. No receipt and no funds moved.</p>'+
  '</section>';
}
const failure=Object.freeze({
 'declined':'Fixture wallet approval was canceled. No signature was accepted.',
 'expired':'This preview expired. Check the same draft again before asking for a new signature.',
 'wallet-network':'Fixture wallet is not on Stellar Testnet. No signature was accepted.',
 'wallet-account':'Fixture wallet does not match the exact organizer. No signature was accepted.',
 'wallet-response':'The wallet result did not match the exact preview. No signature was accepted.',
 'account-sequence':'The organizer sequence changed. Check the same draft again.',
 'wallet-timeout':'No signature was confirmed. Close the outstanding wallet prompt before preparing a new request.',
});
function wireOrganizerApprovalControl({root,envelope,feeCapStroops,approval}){
 if(!root?.hasAttribute('data-organizer-approval-fixture')||typeof approval?.approve!=='function')
  throw new TypeError('Use an isolated organizer approval fixture.');
 const gate=root.querySelector('input[type=checkbox]'), button=root.querySelector('button');
 const status=root.querySelector('#fixture-approval-state');
 let attempted=false;
 function changed(){button.disabled=attempted||!gate.checked;}
 gate.addEventListener('change',changed);changed();
 button.addEventListener('click',async event=>{
  if(!event.isTrusted||!gate.checked||attempted)return;
  attempted=true;changed();gate.disabled=true;
  root.dataset.approvalResult='waiting';
  root.setAttribute('aria-busy','true');
  status.textContent='Waiting for the fixture wallet. No transaction is being sent.';
  let code,text;
  try{
   const value=await approval.approve(envelope,{confirmed:true,feeCapStroops});
   if(value?.kind!=='signed-only-not-submitted'||value.network!==Networks.TESTNET||
      value.source!==envelope.source||value.phase!==envelope.phase||value.round!==envelope.round||
      value.hash!==envelope.hash||value.feeStroops!==envelope.feeStroops)
    throw Error();
   // Do not persist, display or transfer signed bytes. A later submitted
   // transaction would be a separate product action and is not available here.
   code='signed-only-not-submitted';text='Test signature verified. This transaction was not submitted.';
  }catch(error){
   code=typeof error?.code==='string'&&Object.hasOwn(failure,error.code)?error.code:'unverified';
   text=failure[code]??'No exact signature could be verified. Nothing was submitted.';
  }finally{
   root.removeAttribute('aria-busy');root.dataset.approvalResult=code;status.textContent=text;
  }
 });
}
module.exports={renderOrganizerApprovalControl,wireOrganizerApprovalControl};
