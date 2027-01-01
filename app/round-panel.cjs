'use strict';
const {review,proposeDates,salt}=require('./round-start.cjs');
const {isIndependent,pickId}=require('./round-independent.cjs');
const {MODE,canOpen,canStart}=require('./round-independent-mode.cjs');
const {LOCAL}=require('./round-independent-files.cjs');
const {view}=require('./round-views.cjs');
const hints=Object.freeze({
 INDEPENDENT_START_OFF:'New independent rounds are paused in this build. Keep your existing file.',
 INDEPENDENT_DISABLED:'Independent review is unavailable in this build. Keep your latest file and the original browser record.',
 RECOVERY_SCHEMA:'Unsupported round file. Open a RoundClose handoff in its original mode.',
 RECOVERY_UNRESOLVED:'Resolve the original transaction in the browser that reserved it. Do not start another transfer.',
 RECOVERY_OBSERVATION:'Check the current round against the full saved receipt history before continuing.',
 STATE_REQUIRED:'Save this record and check the latest state before choosing a new action.',
 INELIGIBLE_ACTION:'This choice is no longer available. Check the latest state.',
 IDENTITY:'Confirm the complete round identity from your teammate in a separate channel.',
 RECEIPT_WRITES:'A contract or balance write differs from your file. Ask for the latest confirmed round file before continuing.',
 SIGNING_THRESHOLD:'This fee payer cannot approve alone at the observed account threshold.',
 FILE:'Choose a complete JSON file within the size limit.',
 PLAN_FILE:'Choose a validated Workspace plan and select both fee payers.',
 CHANGED:'The selection changed. Review the current file again.',
 CLAIM_MODES:'Choose who will pay each claim fee.',
 CONFIRM:'Check the terms above and tick the confirmation before continuing.',
 ROUND:'Confirm the full matching contract address from a separate record.',
 POLICY:'Confirm the full policy digest from your independently reviewed plan. A planned address cannot establish these terms.',
 ROUTE:'Check the sequence code with your teammate. The same policy can support different votes, claim orders and fee payers.',
 BONUSES:'This sequence needs two positive bonuses. For one bonus, choose Committee review and check the allocation before funding.',
 EMPTY:'No matching saved round was found. Open your latest round file instead.',
 WALLET_CANCELLED:'The wallet did not complete the request. No new request will open automatically.',
 WALLET_ACCOUNT:'Select the exact fee payer in Varial. Check the full public address.',
 WALLET_NETWORK:'Switch Varial to Stellar Testnet and check the account again.',
 WALLET_PERMISSION:'The site no longer has permission to read this address. Check Varial access again.',
 PROVIDER_CHANGED:'Varial changed while you were reviewing. Check the account again.',
 VARIAL:'Varial was unavailable. You can still review files in this browser.',
 STALE_LEDGER:'The ledger check is too old or moved backwards. Check the balance again before acting.',
 STALE_OBSERVATION:'The ledger response was too old. No fresh state could be confirmed.',
 EXPECTED_ENTRY_COUNT:'The ledger entries differ from the selected step. Confirm that all seven accounts exist on Testnet and use the latest round file.',
 MISSING_KEY:'The account or contract data was incomplete. Check the public roster and last successful transaction.',
 BATCH:'Testnet returned incomplete account or contract data. Check that all seven public addresses exist on Testnet.',
 SPONSOR_PRINCIPAL:'The sponsor cannot cover the full pool after the account reserve and liabilities.',
 ACTOR_THRESHOLD:'A planned fee payer cannot approve alone under the account thresholds. This path requires one signing key per action.',
 RECIPIENT_CAPACITY:'A recipient lacks room for a possible capped award. Review the plan before funding.',
 DESTINATION_CAPACITY:'The recipient cannot receive the full amount at this ledger.',
 INSTANCE_POLICY_OR_STATE:'The contract state differs from the planned sequence. Check the latest receipt file and use Inspect for other outcomes.',
 BALANCE_WRITE:'The receipt and contract balance did not match. Check the round in Inspect before continuing.',
 INSTANCE_WRITE:'The latest contract write did not match the last receipt. Ask for a newer round file.',
 DIFFERENT_LEDGERS:'Stellar advanced during the check. No matching observation was available.',
 CLOCK_MISMATCH:'The Testnet clock records did not agree. No deadlines have changed.',
 LATEST_LEDGER:'The latest Testnet ledger could not be verified. Keep your existing plan.',
 LIFETIMES:'The code and instance must both remain available through the claim cutoff plus 120,960 ledgers. Stop before funding.',
 CHECKPOINT_LEDGER:'The ledger snapshot and header could not be matched. The check stopped.',
 SEQUENCE_CHANGED:'The fee payer account changed after the review. Check the original transaction before continuing.',
 STATE_CHANGED:'The observed balance, sequence or terms changed. This review is closed.',
 PUBLIC_READ_UNAVAILABLE:'The Testnet response could not be confirmed. The app made no automatic retry.',
 PUBLIC_RESPONSE:'The public Testnet service did not return a usable response.',
 REQUEST_WINDOW:'The public check took too long. No automatic retry was made.',
 SIGNER:'The signer did not match this fee payer. Nothing was sent.',
 SIGNATURE:'The signed transaction did not match your review. Nothing was sent.',
 STORAGE_LOCK:'This browser cannot confirm exclusive access to your saved record. Keep the round file.',
 OTHER_TAB:'This round is in use in another tab. Reopen the latest record when it is free.',
 CONFIRM_FEE:'Confirm the exact address, amount, hash and fee before opening Varial.',
 CLOCK:'The review timer changed or expired. Start a new check.',
 QUOTE_EXPIRED:'The safety window ended. This review is closed.',
 STALE_REVIEW:'This review changed. Only the selected original can be checked.',
 PLAN_AHEAD:'The plan starts after the observed ledger. Check the dates before creating the round.',
 WAIT_FOR_CLAIM_END:'Wait for a verified ledger after the claim cutoff, then recheck the unclaimed balance.',
 REFUND_CHANGED:'The unclaimed amount or refund destination changed. Check the latest round file and Testnet state.',
 REVIEW_ENDED:'There is too little time to review this action before the cutoff.',
 CUTOFF:'This step cannot run at the observed ledger. Check the decision and claim deadlines.',
 LOW_BALANCE:'The fee payer lacks spendable test XLM after reserves, liabilities and the planned payment.',
 CODE_AND_INSTANCE_LIFETIME:'Both contract code and instance must last through the claim cutoff plus 120,960 ledgers. Funding is blocked.',
 FEE_LIMIT:'Enter a positive test XLM ceiling with no more than seven decimal places and within the displayed limit.',
 FEE_CAP:'The current estimate exceeds your ceiling. Nothing was signed.',
 SIMULATION:'The estimate could not be verified. No fee was approved.',
 RECOVERY_CONFLICT:'This browser has a different or newer record. Reopen it and check the original transaction.',
 RECOVERY_EXPIRY:'Wait for both the ledger and time limits to pass before checking this unused transaction again.',
 RECOVERY_STALE:'A saved record changed. Reopen the latest one before continuing.',
 RECOVERY_STORAGE:'The browser could not confirm a durable save. Keep a copy of your original round file.',
 RECOVERY_RECEIPT:'The original receipts do not match this round in the required order.',
 RECOVERY_PACKET:'Choose a complete RoundClose round file. A Workspace plan goes in Start from a plan.',
 BAD_PLAN:'Use your own validated plan with native test XLM, three recipients, the second held and seven distinct public addresses.'
});
function estimateMessage(issue){
 const why={
  ADVANCED:'Testnet advanced between the balance check and the estimate. Keep the same fee payer. Choose “Check Varial access” again, then request a fresh estimate.',
  BEHIND:'The estimate came from an earlier ledger than the balance check. Wait for Testnet to catch up. Choose “Check Varial access” again before requesting another estimate.',
  RESTORE:'Testnet requested a storage restore. This page cannot restore entries. Check the contract in Inspect.',
  REFUSED:'Testnet returned a simulation error. Check the current round state before continuing.',
  INCOMPLETE:'Testnet returned an incomplete or unexpected estimate. Check the current round state before continuing.'
 };
 return typeof issue==='string'&&Object.hasOwn(why,issue)?why[issue]+' No fee was approved.':hints.SIMULATION;
}
const guards=new Set(['clock','access','connect','quote','sign','send','lookup','retire','check-state']);
const progress={clock:'Checking the Testnet clock…',access:'Checking existing access in Varial…',
 connect:'Review the public address request in Varial.',quote:'Checking the round, fee payer and unsigned estimate…',
 sign:'Allow a few seconds for the ledger check. Review the exact transaction when Varial opens.',
 send:'Allow a few seconds for the last ledger check before one send…',lookup:'Checking the original receipt and resulting state…',
 retire:'Checking expiry, the original fee payer sequence and the award…','check-state':'Checking Testnet state…'};
const must=(x,k)=>{if(!x)throw Error(k)};
async function readFile(file,limit){
 must(file&&file.size>0&&file.size<=limit,'FILE');
 const bytes=await file.arrayBuffer();must(bytes.byteLength===file.size,'FILE');
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
function mount({w,doc,records,flow,statements,remember,last,enabled,limit}){
 const $=name=>doc.getElementById('rc-'+name);
 const entry=$('entry'),out=$('stage'),notice=$('message'),app=$('app');
 let draft=null,proposal=null,received=false,busy=false,cycle=0,screen=0,timer=null,shownOnline=false,marked=null;
 const notify=(text='',bad=false,focus=false)=>{
  notice.className=bad?'rc-error':'';
  notice.textContent=text;
  if(focus&&text)notice.focus();
 };
 // A missing local confirmation is not a failed chain check. Keep that form
 // intact, mark the exact control, and let a keyboard/screen-reader user fix it.
 function clearMarked(event){
  if(!marked)return;
  const {field,described,invalid}=marked;marked=null;
  if(event?.currentTarget===field&&isIndependent(flow.snapshot().session?.plan))notify();
  field.removeEventListener('input',clearMarked);
  field.removeEventListener('change',clearMarked);
  if(described===null)field.removeAttribute('aria-describedby');else field.setAttribute('aria-describedby',described);
  if(invalid===null)field.removeAttribute('aria-invalid');else field.setAttribute('aria-invalid',invalid);
 }
 function markField(field){
  clearMarked();
  const described=field.getAttribute('aria-describedby'),invalid=field.getAttribute('aria-invalid');
  marked={field,described,invalid};
  field.setAttribute('aria-invalid','true');
  const ids=(described||'').split(/\s+/).filter(Boolean);
  field.setAttribute('aria-describedby',[...new Set([...ids,notice.id])].join(' '));
  field.addEventListener('input',clearMarked);
  field.addEventListener('change',clearMarked);
  field.focus();
 }
 const visible=()=>w.top===w&&doc.visibilityState==='visible';
 const clockStop=()=>{if(timer!==null){w.clearInterval(timer);timer=null}};
 function show(){
  clearMarked();clockStop();const id=++screen,v=flow.snapshot();
  const selected=!!(draft||v.session);
  entry.hidden=selected;$('jump').hidden=selected;out.hidden=!selected;
  out.replaceChildren();
  shownOnline=enabled('clock');
  if(selected)out.append(view({doc,snapshot:v,draft,proposal,received,online:shownOnline,can:enabled,
   canSave:typeof w.navigator?.locks?.request==='function',canCreate:typeof w.crypto?.getRandomValues==='function',
   on:(key,e)=>{if(screen===id)void act(key,e)}}));
  if(v.quote)timer=w.setInterval(()=>{
   if(!busy&&flow.checkExpiry()){
    show();
    notify(flow.snapshot().session?.pending?'The review ended. Check only the original hash.':hints.QUOTE_EXPIRED,true);
   }
  },1000);
 }
 function updatePath(){
  const path=$('path').value,reject=path!=='approve';
  const pilot=canStart(MODE)&&(path==='independent'||path==='committee');
  if($('payers'))$('payers').hidden=pilot;
  $('first').value='';$('held').value='';
  if(pilot){
   if(path==='committee'){
    $('path-note').textContent='Any two matching votes decide. Each reviewer may vote once, relay claims and close. A recipient already at the cap keeps their clear award and has no bonus to claim. Use the same round file format throughout.';
    return;
   }
   $('path-note').textContent='A votes first, then B. C votes only on a tie. Leaving without voting keeps the same reviewer next. Each voter pays their own fee. Reviewer A relays every claim and closes the round. Both clear awards must qualify for a positive bonus if the held award is rejected.';
   return;
  }
  $('payer-label').textContent=reject?'Third award · clear':'Second award · held';
  $('held').querySelector('option[value="recipient"]').textContent=reject?'Third recipient':'Second recipient';
  $('path-note').textContent=!reject?'The first award is claimed before review. Two approvals unlock the second. The third recipient can still claim through the cutoff. Only an unclaimed award returns to the sponsor.':
   'Both clear awards are claimed before review. Two rejections split the held award into bonuses. '+
   (path==='reject-all'?'Each recipient claims their bonus separately. Closing then transfers nothing.':
    'Only the third recipient claims a bonus in this sequence. The first bonus returns to the sponsor only if it remains unclaimed at close.');
 }
 function reset(){
  cycle++;flow.forget();draft=null;proposal=null;received=false;
  for(const x of ['plan','first','held','file','local-id'])$(x).value='';
  $('path').value='approve';updatePath();
  show();$('plan').focus();
 }
 function clearTransient(message){
  const v=flow.snapshot();
  if(!busy&&!v.identity&&!v.quote&&!v.signed&&!proposal&&!v.session?.deadlineClose&&!(isIndependent(v.session?.plan)&&v.observation))return;
  cycle++;flow.invalidate();proposal=null;
  if(!busy)show();
  notify(message,true);
 }
 function download(name,raw,html=false){
  must(typeof raw==='string'&&raw.length>0,'FILE');
  const url=w.URL.createObjectURL(new w.Blob([raw],{type:(html?'text/html':'application/json')+';charset=utf-8'}));
  const a=doc.createElement('a');
  a.href=url;a.download='roundclose-'+name+(html?'.html':'.json');
  doc.body.append(a);a.click();a.remove();w.setTimeout(()=>w.URL.revokeObjectURL(url),30000);
 }
 function offer(id,s,v){
  const title=(s?s.round.slice(-8)+'-'+s.completed+'-':'')+id;
  if(isIndependent(s?.plan)&&['handoff','state'].includes(id)){
   must(v.saved&&s.reconciled&&v.observation&&!s.pending&&!s.selection&&!v.quote,'STATE_REQUIRED');
   records.assertCurrent(s);
  }
  if(id==='handoff')download(title,records.serialize(s));
  else if(id==='plan-export')download(title,(s||draft).inputs.manifestRaw);
  else if(id==='policy-export')download(title,(s||draft).inputs.artifactRaw);
  else if(id==='receipts')download(title,statements.receipts(s));
  else if(id==='state'||id==='statement'){
   const result=statements.exportData(s,v.observation);
   download(title,id==='state'?result.report:result.statement,id==='statement');
  }else return false;
  return true;
 }
 function selectable(id){
  if(id==='review'){
   const path=$('path').value;
   if(path==='independent'||path==='committee'){
    must(canStart(MODE),'INDEPENDENT_START_OFF');
    const relay=path==='committee'?'committee-relay':'reviewer-a-relay';
    return [$('plan').files[0],relay,relay,'independent'];
   }
   return [$('plan').files[0],$('first').value,$('held').value,path];
  }
  return [$('file').files[0]];
 }
 async function act(id,e){
  if(!e.isTrusted||busy||!visible())return;
  clearMarked();
  if((guards.has(id)||id==='review-close')&&(!enabled(id==='review-close'?'access':id)||w.navigator.userActivation?.isActive!==true)){
   if(isIndependent(flow.snapshot().session?.plan))clearTransient('');
   notify('This browser could not confirm your click in the active round tab. No request was started.',true,true);
   return;
  }
  const token=++cycle,v=flow.snapshot(),s=v.session;
  function fresh(){must(visible()&&token===cycle,'CHANGED')}
  if(id==='back'||id==='leave'){notify();reset();return}
  busy=true;
  const target=e.currentTarget;
  let update=false,message='',bad=false,invalidField=null;
  function checkField(name,ok,code){if(!ok){invalidField=$(name);throw Error(code)}}
  const confirm=name=>checkField(name,$(name)?.checked===true,name==='confirm-fee'?'CONFIRM_FEE':'CONFIRM');
  try{
   if(offer(id,s,v))return;
   if(id==='choose')confirm('agree-plan');
   if(id==='persist'){
    if(received)checkField('expected',$('expected').value.trim()===s.round,'ROUND');
    if(received&&(s.completed===0||isIndependent(s.plan)))checkField('digest',$('digest').value.trim()===s.plan.policyDigest,'POLICY');
    if(received&&isIndependent(s.plan))checkField('route',$('route').value.trim()===s.roundIdentitySha256,'IDENTITY');
    else if(received&&s.plan.path)checkField('route',$('route').value.trim()===s.routeSha256,'ROUTE');
    confirm('agree-local');
   }
   if(id==='quote')confirm('approve-estimate');
   if(id==='sign')confirm('confirm-fee');
   if(id==='send')confirm('confirm-send');
   if(id==='review'||id==='open'){
    const [file,a,b]=selectable(id);
    checkField(id==='review'?'plan':'file',file&&file.size>0&&file.size<=(id==='review'?32768:limit),'FILE');
    if(id==='review'){checkField('first',!!a,'CLAIM_MODES');checkField('held',!!b,'CLAIM_MODES');}
   }
   target.disabled=true;
   app.setAttribute('aria-busy','true');
   app.inert=true;
   notify(progress[id]||'Checking the selected files…');
   if(id==='review'||id==='open'){
    const selection=selectable(id);
    const [file,a,b,path]=selection;
    const raw=await readFile(file,id==='review'?32768:limit);
    fresh();must(selectable(id).every((f,i)=>f===selection[i]),'CHANGED');
    if(id==='review'){
     must(a&&b,'CLAIM_MODES');
     try{draft=review(raw,[a,b],path==='approve'?undefined:path);}
     catch(error){throw Error(error.code==='BONUSES'?'BONUSES':'BAD_PLAN')}
    }else{
     flow.select(records.reopen(raw));received=true;
    }
    $('file').value='';$('plan').value='';
   }else if(id==='last'||id==='load'||id==='independent-last'){
    const round=id==='load'?$('local-id').value.trim():last(id==='independent-last');
    must(typeof round==='string'&&/^C[A-Z2-7]{55}$/.test(round),'EMPTY');
    const record=records.load(round);must(record,'EMPTY');
    if(id!=='load')must(isIndependent(record.plan)===(id==='independent-last'),'EMPTY');
    flow.select(record,true);received=false;
   }else if(id==='clock'){
    const found=await flow.clock();fresh();
    proposal=proposeDates(draft,found);
   }else if(id==='dates'){
    must(proposal&&proposal.previous.plan.reviewSha256===draft.plan.reviewSha256,'CHANGED');
    draft=proposal.next;proposal=null;
    message='New dates applied. Review the updated terms and download the updated policy.';
   }else if(id==='cancel-dates'){proposal=null;}
   else if(id==='choose'){
    must(!proposal&&draft,'CHANGED');
    flow.select(records.start(draft.inputs,salt()));draft=null;received=false;
    message=isIndependent(flow.snapshot().session.plan)?'Round identity assigned. Save the terms here before creating the contract. No test XLM has moved.':
     'Round file ready. Keep this contract address. No test XLM has moved.';
   }else if(id==='persist'){
    const round=await flow.persist();fresh();received=false;remember(round,flow.snapshot().session);
    message=isIndependent(s.plan)?'Saved here. Check the state against your file before choosing an action or passing the file on.':
     'Saved here. Reopen this round from this browser or download its round file.';
   }else if(id.startsWith('pick-')||id==='reselect'){
    const pick=v.options?.find(t=>pickId(t)===id);
    must(isIndependent(s?.plan)&&(id==='reselect'||pick),'INELIGIBLE_ACTION');
    flow.choose(pick?.actionKey??null);
   }else if(id==='review-close'){
    await flow.reviewClose();
    message='Review the remaining amount and fixed sponsor address. No wallet request was made.';
   }else if(id==='access'||id==='connect'){
    const state=await flow.access(id==='connect');
    message=state==='match'?'Fee payer address matched. No transaction has been signed.':'Varial needs your permission to share this address.';
   }else if(id==='quote'){
    await flow.estimate($('cap').value);
    message='Unsigned estimate ready. Check the exact amounts and transaction hash below.';
   }else if(id==='sign'){
    await flow.sign(v.quote);
    message='Signature matched the exact transaction. It has not been sent.';
   }else if(id==='send'){
    const status=await flow.send(v.quote);
    message='The service returned '+status+'. Check the original receipt before moving on.';
   }else if(id==='lookup'){
    const status=await flow.lookup();
    message=status==='RECONCILED'?'Receipt and resulting state match. Download the updated round file.':
     status==='FAILED'?'The service reported failure. Keep this hash and review the outcome separately.':
     'No receipt was found for this hash. The action stays locked.';
   }else if(id==='retire'){
    await flow.retire();message='The unsent transaction expired. The payer sequence and round state matched. Any new review needs a fresh estimate.';
   }else if(id==='check-state'){
    const observed=await flow.checkState();
    if(s.completed===0){
     message='Checked the seven public accounts and contract code. No deployed instance or funded pool was observed. This does not establish funding readiness.';
     if(observed.ledger<s.plan.planningLedger)message+=' The plan begins later than this ledger. Check its dates.';
     else if(s.plan.decisionThrough-observed.ledger<=37)message+=' The decision window is too short or has expired. Review a new plan before creation.';
    }else message='The saved receipt sequence and contract state agreed at ledger '+observed.ledger.toLocaleString('en-US')+'.';
   }else if(id==='discard'){flow.invalidate();message='Review cleared. Any reserved transaction remains locked.';}
   else throw Error('CHANGED');
   fresh();update=true;
  }catch(error){
   const x=flow.snapshot(),key=error?.code||error?.message;
   bad=true;
   message=Object.hasOwn(hints,key)?hints[key]:'The selected terms or response could not be verified. Review the original files before continuing.';
   if(id==='quote'&&key==='SIMULATION')message=estimateMessage(error.issue);
   if(x.session?.pending){
    const localUnsent=x.session.locallyReserved===true&&x.session.pending.sent===false;
    message+=localUnsent?' This browser recorded no send. Keep the original hash. Once both limits below have passed, check the original receipt. Do not send again.':
     ' Keep the original hash. Check the original receipt. Do not send again.';
   }else if(key==='CHECKPOINT_LEDGER'&&id==='sign'){
    message+=' Varial was not asked to sign. Check wallet access and request a fresh estimate.';
   }
   if(id==='lookup'&&x.outcome==='RECEIPT')message='The original receipt is saved. A separate state check is still needed.';
   update=!invalidField&&(guards.has(id)||id==='review-close'||id.startsWith('pick-')||id==='reselect'||!!x.saved&&id==='persist');
  }finally{
   busy=false;app.inert=false;app.removeAttribute('aria-busy');
   if(target.isConnected)target.disabled=false;
   if(token!==cycle){show();notify('The page or selection changed. Any original transaction stays recorded. Reopen your saved file before continuing.',true);}
   else{
    if(update)show();
    if(message){
     const key=id==='review-close'||isIndependent(flow.snapshot().session?.plan)&&['lookup','check-state','persist'].includes(id)?'phase':
      ['quote','sign'].includes(id)?'transaction':
      ['persist','access','connect'].includes(id)?'wallet-heading':
      ['send','retire'].includes(id)?'lookup':null;
     const focus=key&&!bad&&update?$(key):null;
     notify(message,bad,!focus&&!invalidField);
     if(invalidField?.isConnected)markField(invalidField);
     else if(focus)focus.focus();
    }else if(update){notify();$('phase')?.focus();}
   }
  }
 }
 $('jump').addEventListener('click',()=>{
  $('handoff-title').focus({preventScroll:true});$('handoff-title').scrollIntoView({block:'start'});
 });
 for(const k of ['review','open','last','load'])$(k).addEventListener('click',e=>void act(k,e));
 if(canOpen(MODE))$('independent-last')?.addEventListener('click',e=>void act('independent-last',e));
 $('path').addEventListener('change',updatePath);
 if($('path').value!=='approve')updatePath();
 entry.addEventListener('change',()=>{if(busy)cycle++;else notify()});
 const offlineMessage=$('mode').textContent;
 function refreshMode(){
  $('mode').textContent=enabled('access')?'Stellar Testnet only. You choose when to check the public ledger, use Varial, sign and send. Public checks share addresses or hashes with Stellar.':
   enabled('check-state')?'Public Testnet checks are available. Use a browser with secure randomness for wallet actions.':
   enabled('clock')?'You can review files and check the Testnet clock. Saving, checking a round and using Varial require a browser with Web Locks.':offlineMessage;
 }
 doc.addEventListener('visibilitychange',()=>{
  if(!visible()){
   const s=flow.snapshot().session;
   clearTransient(isIndependent(s?.plan)&&!s.pending?
    'Review cleared while the page was hidden. Check the state again before choosing an action.':
    'Review cleared while the page was hidden. Check the original hash before continuing.');
  }
  else{
   refreshMode();
   if(!busy&&!out.hidden&&shownOnline!==enabled('clock'))show();
  }
 });
 for(const event of ['hashchange','popstate'])w.addEventListener(event,()=>{
  const s=flow.snapshot().session;
  if(!isIndependent(s?.plan)&&!s?.deadlineClose)return;
  clearTransient('Review cleared after navigation. Reopen the round page directly to continue.');
  refreshMode();if(!busy)show();
 });
 w.addEventListener('pagehide',()=>{clockStop();cycle++;flow.invalidate();proposal=null});
 w.addEventListener('pageshow',e=>{if(e.persisted){refreshMode();show();notify('Page restored. Recheck your original record before continuing.')}});
 w.addEventListener('storage',e=>{
  const id=flow.snapshot().session?.round;
  if(id&&(!e.key||e.key==='roundclose/browser-recovery/v1/'+id||e.key===LOCAL+'/'+id)){
   cycle++;flow.invalidate();proposal=null;
   flow.forget();draft=null;received=false;
   if(!busy)show();
   notify('Another tab changed this round. Reopen the latest saved record.',true);
  }
 });
 refreshMode();
 app.hidden=false;show();
}
module.exports=Object.freeze({mount,estimateMessage});
