'use strict';
const {NATIVE}=require('./organizer-policy-artifact.cjs');
const {format}=require('./product-evidence.cjs');
const {pretty}=require('./organizer-round-progress.cjs');
const {fromSelection}=require('./organizer-round-files.cjs');
const {recordedSteps,shortened}=require('./round-deadline.cjs');
const money=v=>format(v)+' test XLM';
const ledger=v=>v.toLocaleString('en-US');
const short=v=>v.slice(0,4)+'…'+v.slice(-4);
const names=['Create the round','Fund the pool','Release the clear award','First approval','Second approval','Release the held award','Return any unclaimed balance'];
const statuses={
 PLAN_ONLY:'Plan only. No deployment or payment has been observed.',
 CHECK_CURRENT_STATE:'These files agree. Check the latest on-chain state before acting.',
 WINDOW_ENDED_IN_FILES:'This sequence had reached its deadline at the saved ledger. Inspect the round for the actual outcome.',
 CLAIM_WINDOW_IN_FILES:'The third recipient could still claim at the saved ledger. A refund needs a later ledger and an unclaimed balance.',
 RECHECK_UNCLAIMED_BALANCE:'The claim deadline had passed. Check the current balance and whether someone has already closed the round.',
 CLOSED_IN_FILES:'The supplied close receipt and state agree. The unclaimed balance returned to the sponsor.'
};
function statusText(plan,progress){
 const key=progress.next.status;
 if(key==='WINDOW_ENDED_IN_FILES'&&progress.observation?.funded)
  return 'A planned action missed its deadline. In Run a round, open the saved round file and check Testnet state after ledger '+
    ledger(plan.claimThrough)+' to review closing the round. A matching state and the original receipts are required.';
 if(!plan.path)return statuses[key];
 if(key==='CLOSED_IN_FILES'&&progress.observation.refundToSponsorStroops==='0')
  return 'The close receipt and state agree. The full pool was paid to recipients. Closing moved no funds.';
 if(key==='CLAIM_WINDOW_IN_FILES'||key==='RECHECK_UNCLAIMED_BALANCE'){
  const open=key==='CLAIM_WINDOW_IN_FILES';
  if(plan.path==='reject-all')return open?
   'The full pool was paid. Closing still requires a fee-paying caller after the claim cutoff. No sponsor transfer is expected.':
   'The full pool was paid and the claim window has ended. Check whether the round has already closed.';
  return open?'Recipient 1 could still claim the bonus at the saved ledger. Only an unclaimed bonus can return to the sponsor after the cutoff.':
   'The claim window has ended. Check whether recipient 1 collected the bonus or the round already closed.';
 }
 return statuses[key];
}
function role(stage){
 return stage.role==='sponsor'?'Sponsor':stage.role==='recipient'?'Recipient '+(stage.index+1):
  stage.role==='reviewer'&&stage.index===1?'Reviewer B':'Reviewer A';
}
function action(stage,plan){
 if(stage.method==='close'&&stage.ordinal<plan.stages.length-1)return 'Close after the claim cutoff';
 if(!plan.path)return names[stage.ordinal];
 if(stage.method==='claim_base')return 'Clear award · recipient '+(stage.index+1);
 if(stage.method==='reject')return stage.index===0?'First rejection vote':'Second rejection vote';
 if(stage.method==='claim_tranche')return 'Bonus · recipient '+(stage.index+1);
 if(stage.method==='close')return stage.amountStroops==='0'?'Close the fully paid round':'Return the unclaimed bonus';
 return names[stage.ordinal];
}
function label(stage,plan){
 return (stage.conditionalRefund?'Conditional refund':action(stage,plan))+' · '+(stage.amountStroops==='0'?'No transfer':money(stage.amountStroops));
}
function html(){
 return `
  <div class="pagehead">
   <div><p class="eyebrow">Stellar Testnet · Read-only review</p>
    <h1 tabindex="-1" id="round-title">Review a round</h1>
    <p>See who pays each fee and who receives each award. Match saved receipts to the plan to see where the round stopped.</p>
   </div>
   <div class="actions"><button class="button secondary" type="button" id="round-back">Back to practice</button></div>
  </div>
  <div class="round-columns">
   <section class="panel policy-panel round-files" aria-labelledby="round-plan-title">
    <h2 id="round-plan-title">Start with a plan</h2>
    <p class="subtle" id="round-file-help">Use a native test XLM plan with three recipients, the second award held and three reviewers. Choose a workspace plan up to 32 KB.</p>
    <div id="round-draft" hidden><p id="round-draft-label"></p>
     <button class="button secondary" type="button" id="round-change">Choose a different plan</button>
    </div>
    <div id="round-file-box"><label for="round-plan">Saved plan JSON</label>
     <input id="round-plan" type="file" accept="application/json,.json" aria-describedby="round-file-help">
    </div>
    <details class="practice-detail" id="round-independent"><summary>Compare an intended policy</summary>
     <p>If you already saved a policy, add it to check the exact terms. Otherwise this review derives the policy from the plan.</p>
     <label for="round-policy">Intended policy JSON · optional, up to 32 KB</label>
     <input id="round-policy" type="file" accept="application/json,.json">
    </details>
    <fieldset class="round-payers"><legend>Which sequence?</legend>
     <label for="round-path">Expected outcome</label>
     <select id="round-path" aria-describedby="round-path-help round-status">
      <option value="approve">Approval</option>
      <option value="reject-all">Reject · both bonuses</option>
      <option value="reject-residual">Reject · one unclaimed</option>
     </select>
     <p id="round-path-help" aria-live="polite"></p>
    </fieldset>
    <fieldset class="round-payers"><legend>Who pays the claim fees?</legend>
     <p id="round-fee-help">A reviewer can cover a fee while the recipient still gets the award. For past claims, match the actual fee payer.</p>
     <label for="round-clear">Clear award · recipient 1</label>
     <select id="round-clear" aria-describedby="round-fee-help round-status" required>
      <option value="">Choose a fee payer</option><option value="recipient">Recipient 1</option><option value="reviewer-a-relay">Reviewer A</option>
     </select>
     <label for="round-held" id="round-second-label">Held award · recipient 2</label>
     <select id="round-held" aria-describedby="round-fee-help round-status" required>
      <option value="">Choose a fee payer</option><option value="recipient">Recipient 2</option><option value="reviewer-a-relay">Reviewer A</option>
     </select>
    </fieldset>
    <details class="practice-detail" id="round-resume">
     <summary>Resume from receipts</summary>
     <p>Enter the contract from your own records. Use every successful transaction from creation onward, followed by a separate state report. Closing is an extra call after the claim cutoff.</p>
     <label for="round-contract">Testnet contract address</label>
     <input type="text" id="round-contract" placeholder="C…" autocapitalize="off" autocomplete="off" spellcheck="false" aria-describedby="round-contract-help">
     <p class="subtle" id="round-contract-help">Public C address, 56 characters. Never enter a secret key.</p>
     <label for="round-receipts">Original receipt files</label>
     <input type="file" multiple id="round-receipts" accept="application/json,.json" aria-describedby="round-order round-status">
     <p class="subtle" id="round-order">Choose up to <span id="round-max">7</span> original getTransaction JSON files in order (1 MB each), or one receipt set. Limit 8 MB total. A receipt index alone is insufficient.</p>
     <p id="round-chosen" class="subtle" role="status"></p>
     <label for="round-report">State-only report JSON · up to 128 KB</label>
     <input type="file" id="round-report" accept="application/json,.json">
     <p class="subtle">Use a report from <a href="/inspect/" target="_blank" rel="noopener noreferrer">Inspect an existing round (new tab)</a> at or after the last receipt. A file alone cannot prove inclusion on Stellar.</p>
    </details>
    <p id="round-status" role="status" tabindex="-1"></p>
    <div class="actions"><button type="button" class="button primary" id="round-check">Review plan</button>
     <button type="button" class="button secondary" id="round-clear-all">Clear files</button></div>
    <p class="subtle">Files stay in this tab. This review never connects to a wallet, signs or sends a transaction.</p>
   </section>
   <section class="panel policy-panel round-assessment" id="round-result" aria-labelledby="round-result-title"></section>
  </div>`;
}
function mount(document,main,source){
 const $=id=>document.getElementById(id);
 const node=(tag,text,cls)=>{
  const x=document.createElement(tag);
  if(text!==undefined)x.textContent=text;
  if(cls)x.className=cls;
  return x;
 };
 const button=(id,title,fn)=>{
  const b=node('button',title,'button secondary');b.type='button';b.id=id;
  b.addEventListener('click',e=>{if(e.isTrusted&&b.isConnected)fn(b)});
  return b;
 };
 const go=el=>{el.focus({preventScroll:true});el.scrollIntoView({block:'start'})};
 const review=node('section');review.id='round-review';review.hidden=true;review.innerHTML=html();
 const note=main.querySelector('.practice-note');
 const open=button('round-open','Review a Testnet round',b=>start(b,null));
 open.setAttribute('aria-controls','round-review');
 const current=button('round-current','Review this plan',b=>{
  const raw=source();
  if(raw!==null)start(b,raw);
 });
 current.setAttribute('aria-controls','round-review');
 $('manifest-save').parentNode.append(current);
 note.querySelector('div').append(open);
 note.after(review);
 const asset=main.querySelector('form.draft-form input[name=asset]');
 if(asset){
  const native=button('round-native','Use native test XLM',()=>{
   if(asset.value===NATIVE)return;
   asset.value=NATIVE;
   asset.dispatchEvent(new Event('input',{bubbles:true}));
   asset.focus();
  });
  native.setAttribute('aria-describedby','round-native-help');
  const help=node('p','Sets the Testnet asset address only. Validate the edited draft to apply it.','subtle');
  help.id='round-native-help';
  const box=node('div',undefined,'round-asset');box.append(native,help);
  asset.closest('label').after(box);
 }
 const plan=$('round-plan'),policy=$('round-policy'),clear=$('round-clear'),held=$('round-held'),resume=$('round-resume');
 const route=$('round-path'),feeHelp=$('round-fee-help'),approvalHelp=feeHelp.textContent;
 const address=$('round-contract'),receipts=$('round-receipts'),report=$('round-report'),out=$('round-result'),check=$('round-check'),status=$('round-status');
 let workspace=null,origin=null,version=0,last=null,observing=false;
 const visible=()=>review.isConnected&&!review.hidden&&main.classList.contains('round-mode');
 const title=text=>{const el=node('h2',text);el.id='round-result-title';el.tabIndex=-1;return el};
 function syncRoute(){
  const rejection=route.value!=='approve',full=route.value==='reject-all';
  $('round-path-help').textContent=!rejection?'Two approvals would release the held award. Recipient 3 may still claim until the cutoff.':
   full?'After two rejections, recipients 1 and 3 would both collect bonuses. Closing would move no funds.':
   'After two rejections, only recipient 3 collects a bonus in this plan. Recipient 1 can still claim the other bonus until the cutoff.';
  feeHelp.textContent=rejection?'Match one fee payer per recipient for the clear award and any bonus claimed. Reviewer A can cover fees without receiving the award.':approvalHelp;
  $('round-max').textContent=!rejection?'7':full?'9':'8';
  $('round-second-label').textContent=rejection?'Clear award · recipient 3':'Held award · recipient 2';
  held.options[1].textContent=rejection?'Recipient 3':'Recipient 2';
  clear.value='';held.value='';
 }
 const blank=()=>{
  out.replaceChildren(title('What the review checks'),
    node('p','The plan sets the sponsor, three reviewers, three fixed recipients, amounts and ledger deadlines. The fee choices never change the destination.'),
    node('p',route.value==='approve'?'In the planned approval sequence, only the third award remains unclaimed. If a vote or claim is missed, any unpaid balance returns to the original sponsor at close after the claim cutoff.':
     'Both clear awards come before the votes. Rejection splits the held award into two capped bonuses. Only an unclaimed amount can return to the sponsor.'),
    node('p','Reviewers choose how to vote. Each vote costs a network fee and moves no award funds.'),
    node('p','For another outcome or a different roster size, use the practice workspace or inspect the actual contract.','subtle'));
 };
 function invalidate(){
  ++version;last=null;
  out.removeAttribute('aria-busy');check.disabled=false;
  clear.removeAttribute('aria-invalid');held.removeAttribute('aria-invalid');
  status.className='';status.textContent='';
  blank();
 }
 function clearHistory(){
  address.value='';receipts.value='';report.value='';$('round-chosen').textContent='';
 }
 function mode(){
  if(observing===resume.open)return;
  observing=resume.open;clearHistory();invalidate();
  check.textContent=observing?'Check receipts and state':'Review plan';
 }
 function clearAll(){
  route.value='approve';syncRoute();
  invalidate();workspace=null;
  for(const el of [plan,policy])el.value='';
  $('round-independent').open=false;resume.open=false;mode();clearHistory();
  $('round-draft').hidden=true;$('round-draft-label').textContent='';$('round-file-box').hidden=false;
 }
 function start(b,raw){
  clearAll();origin=b;workspace=raw;
  if(workspace!==null){
   $('round-draft').hidden=false;$('round-file-box').hidden=true;
   $('round-draft-label').textContent='Validated workspace plan · '+JSON.parse(raw).draft.fields.title;
  }
  review.hidden=false;main.classList.add('round-mode');go($('round-title'));
 }
 function back(move=true){
  const target=origin;clearAll();origin=null;review.hidden=true;main.classList.remove('round-mode');
  if(move)go(target?.isConnected&&!target.closest('[hidden]')?target:open);
 }
 function changed(e){
  const v=e.target;
  if(v===route)syncRoute();
  invalidate();
  if(v===plan){policy.value='';clear.value='';held.value='';clearHistory()}
  if(v===receipts)$('round-chosen').textContent=receipts.files.length?(receipts.files.length===1?'1 file selected.':receipts.files.length+' files selected. The review checks their order.'):'';
  if(v===address&&(/S[A-Z2-7]{55}/i.test(address.value)||address.value.length>100)){address.value='';status.textContent='Enter a public C address only.'}
 }
 for(const el of [plan,policy,route,clear,held,address,receipts,report]){
  el.addEventListener('input',changed);el.addEventListener('change',changed);
 }
 resume.addEventListener('toggle',mode);
 $('round-independent').addEventListener('toggle',()=>{
  if(!$('round-independent').open&&policy.files.length){policy.value='';invalidate()}
 });
 $('round-change').addEventListener('click',()=>{clearAll();go(plan)});
 $('round-clear-all').addEventListener('click',()=>{clearAll();go(plan)});
 $('round-back').addEventListener('click',()=>back());
 // Selection identity is re-checked after async reads and before every export.
 function selection(){
  return {manifestRaw:workspace,manifestFile:plan.files[0]??null,policyFile:policy.files[0]??null,claimModes:[clear.value,held.value],
   ...(route.value==='approve'?{}:{path:route.value}),
   history:resume.open?{round:address.value.trim(),receipts:Array.from(receipts.files),report:report.files[0]??null}:null};
 }
 function same(s){
  const t=selection(),h=s.history,k=t.history;
  return visible()&&s.manifestRaw===t.manifestRaw&&s.manifestFile===t.manifestFile&&s.policyFile===t.policyFile&&
    (workspace===null||source()===workspace)&&s.path===t.path&&s.claimModes.every((mode,i)=>t.claimModes[i]===mode)&&
    (h===null?k===null:k!==null&&h.round===k.round&&h.report===k.report&&h.receipts.length===k.receipts.length&&h.receipts.every((file,i)=>k.receipts[i]===file));
 }
 function fileButton(name,label,raw,revision,record){
  return button('round-save-'+name,label,()=>{
   if(revision!==version||record!==last||!same(record.source)){invalidate();return}
   const page=name==='statement';
   const a=node('a'),url=URL.createObjectURL(new Blob([raw],{type:page?'text/html;charset=utf-8':'application/json'}));
   a.href=url;a.download='roundclose-'+name+'-'+(page?record.progress.round.slice(-4)+'-'+record.progress.observation.ledger+'.html':record.plan.reviewSha256.slice(0,10)+'.json');
   document.body.append(a);
   try{a.click();status.textContent='Download requested. Keep the original files for independent checks.'}
   finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  });
 }
 function present(record,revision){
  const {plan:p,progress:g}=record,q=g.observation;
  const count=p.stages.length;
  const heading=title(q?(q.closed?'Closed in the supplied records':g.receiptCount+' of '+count+' steps recorded'):
   p.path?'Your '+count+'-step plan':'Your seven-step plan');
  out.replaceChildren(node('p',q?'File review · ledger '+ledger(q.ledger):'Plan only · No transaction record','eyebrow'),heading,node('p',p.title,'round-name'));
  const metrics=node('dl',undefined,'proof-stats');
  const add=(label,value)=>{const x=node('div');x.append(node('dt',label),node('dd',format(value)));metrics.append(x)};
  if(q){
   add('Funded',q.committedStroops);add('Paid',q.paidStroops);add('To sponsor',q.refundToSponsorStroops);add('Remaining',q.remainingStroops);
  }else{
   add('Pool',p.poolStroops);add('Clear 1',p.policy.baseline[0]);add('Held 2',p.policy.baseline[1]);add('Clear 3',p.policy.baseline[2]);
  }
  out.append(node('p','Amounts in test XLM · Per-recipient cap '+format(p.capStroops),'subtle'),metrics);
  const late=shortened(p,g.receiptStages);
  if(late)out.append(node('p','Held award · '+q.decision+'. Only completed actions are shown. The earlier plan remains unchanged.'));
  else if(p.path&&q)out.append(node('p','Held award · '+q.decision+' · '+g.receiptStages.filter(s=>s.method==='reject').length+' of 2 rejection votes recorded.'));
  if(!q||q.decision==='Pending')out.append(node('p','This is an expected sequence. Reviewers decide independently and pay a network fee to vote.','subtle'));
  const next=node('div',undefined,'round-next'),step=g.next.step;
  if(step){
   next.append(node('h3',step.method==='close'?'After the claim cutoff':'Next in the plan'),node('strong',label(step,p)));
   next.append(node('p','Fee payer · '+role(step)+' '+short(step.feePayer)));
   if(step.destination)next.append(node('p','Destination · '+short(step.destination)));
  }
  next.append(node('p',statusText(p,g)));
  if(step?.method==='fund')next.append(node('p','Confirm both storage lifetimes through ledger '+ledger(p.requiredLiveUntil)+' before funding.'));
  out.append(next);
  out.append(node('p','Vote through ledger '+ledger(p.decisionThrough)+'. Claim through ledger '+ledger(p.claimThrough)+'. Close strictly after the claim cutoff.'));
  const actions=node('div',undefined,'actions');
  actions.append(fileButton('review','Download review JSON',pretty(p),revision,record));
  if(q){
   actions.append(fileButton('progress','Download progress JSON',pretty(g),revision,record));
   actions.append(fileButton('statement','Save round statement',record.statement,revision,record));
  }
  out.append(actions);
  if(q){
   out.append(node('p','Open the saved HTML statement offline to check a full transaction hash or print the fee breakdown. It contains public addresses and recorded amounts.','subtle'));
   const obs=node('p',undefined,'contract');
   obs.append(node('strong','Contract checked against your files'),node('code',g.round));
   out.append(obs,node('p','Fees in supplied receipts · '+money(g.reportedFeesStroops)+'. Award amounts exclude network fees.','subtle'));
   if(q.uncommittedSurplusStroops!==null&&q.uncommittedSurplusStroops!=='0')out.append(node('p','Separate native surplus · '+money(q.uncommittedSurplusStroops)+'. This is outside the committed pool.'));
   out.append(node('p','Source signatures cover transaction bodies. The supplied results do not establish ledger inclusion, current balances or authority.','subtle'));
  }
  const roster=node('details',undefined,'practice-detail');
  roster.append(node('summary','All seven public addresses and file checks'));
  [p.policy.sponsor,...p.policy.reviewers,...p.policy.recipients].forEach((v,i)=>{
   const line=node('p');line.append(node('strong',['Sponsor','Reviewer A','Reviewer B','Reviewer C','Recipient 1','Recipient 2 · held','Recipient 3'][i]),node('code',v));roster.append(line);
  });
  roster.append(node('p',record.policySource==='selected'?'Separately selected policy matches the plan.':'Intended policy derived from this plan. No independent policy file selected.'),
   node('p','Policy digest'),node('code',p.policyDigest),node('p','Review digest'),node('code',p.reviewSha256),
   node('p','The plan contains participant names. Keep it private. The review includes the round title, public addresses and amounts.','subtle'));
  const files=node('div',undefined,'actions');
  files.append(fileButton('plan','Save original plan',record.manifestRaw,revision,record),fileButton('policy','Save intended policy',record.artifactRaw,revision,record));roster.append(files);
  out.append(roster);
  const list=node('ol',undefined,'round-steps');
  for(const s of recordedSteps(p,g.receiptStages)){
   const row=node('li'),line=node('details'),summary=node('summary'),r=g.receiptStages[s.ordinal],j=s.ordinal+1;
   const dst=s.method==='fund'?g.round:s.destination;
   summary.append(node('span',j+'. '+action(s,p)),node('small',r?'Recorded':step&&s.ordinal===step.ordinal?'Next in plan':'Planned'));
   line.append(summary);
   if(!r)line.append(node('p',s.condition));
   if(s.method==='fund')line.append(node('p','Before funding, verify the code and contract instance are both live through ledger '+ledger(p.requiredLiveUntil)+'. A saved report cannot establish their current lifetime.'));
   line.append(node('p','Fee payer · '+role(s)),node('code',s.feePayer));
   if(dst)line.append(node('p',(s.method==='close'&&!r?'Conditional amount · ':'Amount · ')+money(s.amountStroops)+' to'),node('code',dst));
   else if(s.method==='fund')line.append(node('p',money(s.amountStroops)+' to the future round contract.'));
   else line.append(node('p','No award transfer.'));
   if(r){
    line.append(node('p','Reported fee · '+money(r.feeChargedStroops)+' at ledger '+ledger(r.ledger)),node('p','Original transaction hash'),node('code',r.txHash));
   }
   row.append(line);list.append(row);
  }
  out.append(node('h3',late?'Recorded actions':p.path?'Rejection sequence':'Approval sequence'),list);
  go(heading);
 }
 check.addEventListener('click',async e=>{
  if(!e.isTrusted||!visible())return;
  mode();invalidate();
  const at=version,selected=selection();check.disabled=true;out.setAttribute('aria-busy','true');
  status.textContent='Checking the selected files in this tab…';
  try{
   const result=await fromSelection(selected);
   if(at!==version)return;
   if(!same(selected)){invalidate();status.textContent='The selection changed. Review the new files again.';return}
   const record=Object.freeze({...result,source:selected});
   last=record;
   present(record,at);status.textContent='';
  }catch(error){
   if(at!==version||!visible())return;
   const safe=['FILE_SELECTION','INVALID_MANIFEST','INVALID_ARTIFACT','POLICY_MISMATCH','UNSUPPORTED_PLAN','CLAIM_MODES','INTAKE_INPUTS','INTAKE_PATH','RECEIPT_MISMATCH','STATE_MISMATCH','ROUND_MISMATCH','BAD_REPORT','OLDER_REPORT','HISTORY_INPUTS','ROUND'];
   status.textContent=selected.path&&error.code==='CLAIM_MODES'?'Choose a claim fee payer for recipient 1 and recipient 3.':
    safe.includes(error.code)?error.message:'Cannot open these files. Use the exact plan and complete original records in UTF-8 JSON.';
   if(error.code==='CLAIM_MODES')for(const el of [clear,held])if(!el.value)el.setAttribute('aria-invalid','true');
   status.className='feedback bad';go(status);
  }finally{
   if(at===version){out.removeAttribute('aria-busy');check.disabled=false}
  }
 });
 const reset=()=>{if(visible())back(false);else invalidate()};
 return Object.freeze({open:()=>start(open,null),reset,destroy:()=>{reset();review.remove()}});
}
module.exports=Object.freeze({mount});
