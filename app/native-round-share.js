'use strict';

// Receipt references are public routing data, not an attestation or a login.
// A participant's account is never copied into the share URL.
(()=>{
 const form=document.getElementById('round-share-form');
 if(!form)return;
 const locator=document.getElementById('locator'),account=document.getElementById('account');
 const status=document.getElementById('round-link-status'),alt=document.getElementById('round-manual-link');
 const sample=document.getElementById('round-rehearsal');
 const submit=form.querySelector('[type="submit"]');
 const sampleAddress=form.getAttribute('data-sample-address');
 const mode=form.getAttribute('data-link-mode');
 const starter=account.value;
 const main=document.getElementById('main');
 document.getElementById('round-skip')?.addEventListener('click',event=>{
  if(!main)return;
  // The fragment stores the round. Move focus and scroll without consuming it.
  event.preventDefault();
  main.focus({preventScroll:true});
  main.scrollIntoView({block:'start'});
 });
 const fragment=/^#round-v1=(live|fixture)\.(C[A-Z2-7]{55})\.([a-f0-9]{64})\.([1-9]\d{0,9})\.([a-f0-9]{64})\.([1-9]\d{0,9})$/;
 function hydrate(){
  const hash=window.location.hash;
  const match=fragment.exec(hash);
  locator.value='';locator.readOnly=false;
  submit.disabled=false;alt.hidden=true;
  if(account.value===sampleAddress)account.value=starter===sampleAddress?'':starter;
  if(!hash){
   status.textContent='Open a shared link or paste the public locator below.';
   return;
  }
  if(!match||match[1]!==mode||match[3]===match[5]||Number(match[4])>Number(match[6])||Number(match[6])>0xffffffff){
   status.textContent='This round link is not valid. Open a different link or use the manual check.';
   submit.disabled=true;alt.hidden=false;
   return;
  }
  locator.value=hash.slice('#round-v1='.length);locator.readOnly=true;
  const isSample=sample?.hash===hash;
  if(isSample)account.value=sampleAddress;
  status.textContent=isSample?'Public Testnet rehearsal loaded. Verify it to see the actual result.':
   'Shared round details loaded. Enter a public address to verify the round and its assignment.';
 }
 hydrate();
 window.addEventListener('hashchange',()=>{
  // Hide a previously verified result immediately on link changes. Never
  // place a success from an earlier check next to a different incoming link.
  document.getElementById('participant-result')?.remove();
  document.getElementById('participant-error')?.remove();
  hydrate();
 });
})();
