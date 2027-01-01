'use strict';
const {format,receiptUrl}=require('./product-evidence.cjs');
const {expectedRole}=require('./round-start.cjs');
const {TESTED_WASM}=require('./organizer-testnet-identity.cjs');
const {isIndependent}=require('./round-independent.cjs');
const {independentView}=require('./round-independent-view.cjs');
const {canEnd,currentStep,recordedSteps,shortened}=require('./round-deadline.cjs');
const approvalNames=['Create the round','Fund the pool','Release the first award','Cast the first approval','Cast the second approval','Release the held award','Return the unclaimed balance'];
const label=x=>x===null?'None':x.toLocaleString('en-US');
const xlm=n=>format(n)+' test XLM';
const utc=n=>new Date(n).toISOString().slice(0,19).replace('T',' ')+' UTC';
const role=s=>s.ordinal<2?'Sponsor':s.role==='recipient'?'Recipient '+(s.index+1):
 'Reviewer '+['A','B','C'][s.role==='reviewer'?s.index:s.relayIndex??0];
const describe=s=>s.amountStroops==='0'?'No transfer':xlm(s.amountStroops);
const short=a=>a.slice(0,5)+'…'+a.slice(-5);
function view({doc,snapshot:v,draft,proposal,received,online,can,canSave,canCreate,on}){
 const s=v.session,p=s?.plan||draft.plan,n=s?.completed??0,q=v.quote,o=v.observation;
 const create=(tag,text,classes)=>{
  const el=doc.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(classes)el.className=classes;
  return el;
 };
 const para=t=>create('p',t),hint=t=>create('p',t,'rc-muted');
 function button(id,text,primary=false,ok=true){
  const b=create('button',text,'button '+(primary?'primary':'secondary'));
  b.type='button';b.id='rc-'+id;b.disabled=!ok;
  b.addEventListener('click',e=>on(id,e));return b;
 }
 function check(id,text){
  const wrap=create('label',undefined,'rc-check'),input=create('input');
  input.type='checkbox';input.id='rc-'+id;
  wrap.append(input,create('span',text));return wrap;
 }
 function field(id,text,initial=''){
  const box=create('div'),l=create('label',text,'rc-field'),input=create('input');
  input.type='text';input.id='rc-'+id;input.value=initial;input.autocapitalize='off';input.spellcheck=false;input.autocomplete='off';
  if(id==='expected'){input.maxLength=56;input.placeholder='C…'}
  if(id==='digest'||id==='route'){input.maxLength=64;input.placeholder='64 hexadecimal characters'}
  if(id==='cap'){input.maxLength=9;input.inputMode='decimal'}
  l.htmlFor=input.id;box.append(l,input);return box;
 }
 function detail(title,...nodes){
  const D=create('details');D.append(create('summary',title),...nodes);return D;
 }
 function data(rows){
  const list=create('dl',undefined,'rc-data');
  for(const [key,val,isCode] of rows){
   const dd=create('dd');
   if(isCode)dd.append(create('code',val));else dd.textContent=val;
   list.append(create('dt',key),dd);
  }
  return list;
 }
 function buttons(...nodes){const el=create('div',undefined,'rc-inline');el.append(...nodes);return el}
 function proposedDates(lead){
  if(proposal){
   const r=proposal.next.plan,box=create('div',undefined,'rc-review-box');
   box.append(create('h3','Proposed new deadlines'),para('At ledger '+label(proposal.ledger)+' · '+utc(proposal.closedAtMs)),
    data([['New decision cutoff',label(r.decisionThrough)],['New claim cutoff',label(r.claimThrough)]]),
    para('The decision window is 2,400 ledgers and the claim window is 3,600. At five seconds per ledger, that is about 3 hours 20 minutes and 5 hours. The ledger numbers control. Applying these dates creates a new policy with the same amounts and addresses.'),
    buttons(button('dates','Apply new dates',true),button('cancel-dates','Keep original dates')));
   lead.append(box);
  }
 }
 function walletControls(lead){
   const controls=create('h3','Use Varial on Testnet');
   controls.id='rc-wallet-heading';controls.tabIndex=-1;lead.append(controls);
   if(!can('access'))lead.append(hint('Wallet actions are disabled. Opening this file does not check account control or eligibility.'));
   else lead.append(hint('Use the fee payer address above. Checking access does not request a signature.'));
   if(v.identity==='permission')lead.append(para('You can share your public address with this site. Varial can remember access until you revoke it.'),button('connect','Connect Varial',true,can('connect')));
   else if(v.identity==='match'){
    lead.append(para('The current public address matches this step. You still review and sign the specific transaction.'),
     field('cap','Maximum fee to consider in test XLM','0.1'),
     hint(n===0?'The default limit is 0.1 test XLM. SBWD, JDBS and O3E3 each cost more to create. Creation may cost more than the pool. Only creation lets you set a higher limit, up to 1.5 test XLM. Review the exact maximum before signing.':'Maximum fee limit of 0.1 test XLM. Review the estimate for this action.'),
     check('approve-estimate','Check the current ledger and estimate the fee for this action only.'),
     button('quote','Get unsigned estimate',true,can('quote')));
   }else lead.append(button('access','Check Varial access',true,can('access')));
 }
 function quoteReview(lead){
  if(q){
   const box=create('div',undefined,'rc-review-box');
   const maxDebit=String(BigInt(q.feeStroops)+(n===1?BigInt(q.amountStroops):0n));
   box.tabIndex=-1;box.id='rc-transaction';box.setAttribute('role','group');
   box.setAttribute('aria-label',v.signed?'Send decision':'Fee and transaction review');
   box.append(create('h3',v.signed?'Ready for your send decision':'Review one transaction'),
    data([['Testnet action',q.method],['Maximum fee',xlm(q.feeStroops)],['Maximum debit to fee payer',xlm(maxDebit)],
     ['Review before',utc(q.expiresAtMs-180000)],['Last ledger for review',label(q.maxLedger-37)],
     ['Transaction valid before ledger',label(q.maxLedger)],['Original hash',q.txHash,true]]),
    hint('The earlier of the ledger and time safety limits applies. The selected wallet and state will be checked again.'));
   if(!v.signed)box.append(check('confirm-fee','I reviewed this action, address, amount, hash and maximum fee.'),button('sign','Review and sign in Varial',true,can('sign')));
   else box.append(check('confirm-send','Send this exact signed transaction once on Stellar Testnet.'),button('send','Send once',true,can('send')));
   box.append(button('discard','Clear this review'));
   lead.append(box);
  }
 }
 function pendingReview(lead,pending){
  if(pending)lead.append(create('h3',v.signed?'Signature checked':pending.sent?'Check the original submission':'Original transaction reserved'),
    data([['Original hash',pending.txHash,true],['Last valid ledger',label(pending.maxLedger-1)],['Expires before',utc(pending.expiresAtMs)]]));
  if(v.saved&&pending&&!v.signed){
   lead.append(para('Keep this action locked until the original outcome is clear. A missing response is not evidence of failure.'),
    button('lookup','Check original receipt and balance',true,can('lookup')));
   if(v.canRetire)lead.append(hint('This browser recorded no dispatch. After both limits pass, verify the payer sequence and the round again.'),
    button('retire','Check and retire expired original',false,can('retire')));
   return true;
  }
  return false;
 }
 if(isIndependent(p))return independentView({s,p,n,q,o,v,proposal,received,online,can,canSave,canCreate},
  {create,para,hint,button,check,field,detail,data,buttons,role,utc,label,xlm,describe,terms,
   proposedDates,walletControls,quoteReview,pendingReview});
 const full=p.path==='reject-all',closedShort=shortened(p,s?.proof?.stages);
 const reviewing=!!(s?.deadlineClose||s?.pending?.deadlineClose);
 const stages=reviewing?[...p.stages.slice(0,n),currentStep(s)]:recordedSteps(p,s?.proof?.stages);
 const total=stages.length,done=n===total,late=reviewing||closedShort;
 const missed=!late&&!s?.pending&&canEnd(p,n)&&o?.ledger>=stages[n].allowed.through;
 const ready=missed&&o.ledger>p.claimThrough;
 const recheck=!!(s&&v.saved&&!done&&!s.pending&&!q&&v.needsFreshState);
 const names=p.path?p.stages.map(t=>{
  if(t.method==='claim_base')return 'Release clear award '+(t.index+1);
  if(t.method==='claim_tranche')return 'Pay the bonus to recipient '+(t.index+1);
  if(t.method==='reject')return t.index===0?'Cast the first rejection':'Cast the second rejection';
  if(t.method==='close')return full?'Close the fully paid round':'Return the unclaimed bonus';
  return approvalNames[t.ordinal];
 }):approvalNames.slice();
 const plannedAction=names[n];
 if(late)names[total-1]='Close after the claim cutoff';
 const lead=create('section',undefined,'panel'),side=create('section',undefined,'panel');
 const root=create('div'),columns=create('div',undefined,'rc-columns');
 const heading=create('h2',!s?'Review the terms':done?(p.path||late?n:'Seven')+' receipts recorded':
  recheck?'Check the round before continuing':
  missed?ready?'Review the unclaimed balance':'This step missed its deadline':names[n]);
 heading.id='rc-phase';heading.tabIndex=-1;lead.setAttribute('aria-labelledby',heading.id);
 lead.append(create('p',!s?'Plan only':done?'Recorded close':missed?'Planned action unavailable':
  recheck?'Review paused':reviewing?'Close review · Reviewer A':'Step '+(n+1)+' of '+total+' · '+role(stages[n]),'eyebrow'),heading);
 const stats=create('dl',undefined,'rc-funds');
 const figures=o?.state?.funded?[['Paid',xlm(o.state.total_paid)],[done?'Sponsor refund':'Returned so far',xlm(o.state.total_refunded)],['In the pool',xlm(o.remainingStroops)]]:
  [['Planned pool',xlm(p.poolStroops)],['Held award',xlm(p.policy.baseline[1])],['Recipient cap',xlm(p.capStroops)]];
 for(const [a,b] of figures){const pair=create('div');pair.append(create('dt',a),create('dd',b));stats.append(pair)}
 if(o?.state?.funded)root.append(hint('Amounts at ledger '+label(o.ledger)+' · '+utc(o.closedAtMs)));
 root.append(stats,columns);columns.append(lead,side);
 function terms(){
  const a=p.policy,items=[];
  for(const [i,id] of a.recipients.entries())items.push(['Recipient '+(i+1)+' · '+(i===1?'held':'clear')+' · '+xlm(a.baseline[i]),id,true]);
  items.push(['Sponsor and refund address',a.sponsor,true]);
  for(const [i,id] of a.reviewers.entries())items.push(['Reviewer '+['A','B','C'][i],id,true]);
  return data(items);
 }
 const timing=()=>data([['Decision through ledger',label(p.decisionThrough)],['Claims through ledger',label(p.claimThrough)],
  ['Earliest close',label(p.claimThrough+1)],['Required storage through ledger',label(p.requiredLiveUntil)]]);
 const roles=()=>data([[p.path?'First recipient’s claim fees':'First claim fee',role(p.stages[2])],[p.path?'Third recipient’s claim fees':'Second claim fee',role(p.stages[p.path?3:5])],
  ['Votes', 'Reviewer A, then reviewer B'],['Close fee','Reviewer A']]);
 function rejectionSummary(){
  const first=full?p.stages.find(t=>t.stage==='bonus-1').amountStroops:p.conditionalRefundStroops;
  const third=p.stages.find(t=>t.stage==='bonus-3').amountStroops;
  const row=(i,bonus)=>['Recipient '+(i+1),!full&&i===0?
   xlm(p.policy.baseline[i])+' clear. The '+xlm(bonus)+' bonus remains open in this plan.':
   xlm(p.policy.baseline[i])+' + '+xlm(bonus)+' bonus = '+xlm(String(BigInt(p.policy.baseline[i])+BigInt(bonus)))];
  return data([['Maximum per recipient',xlm(p.capStroops)],row(0,first),['Recipient 2','No payout if rejected'],row(2,third)]);
 }
 const pathLabel=full?'Rejection · both bonuses claimed':'Rejection · first bonus unclaimed';
 const effect=full?'After both bonus claims, closing moves no funds.':
  'The first bonus stays claimable through the cutoff. Only an unclaimed bonus returns to the sponsor at close.';
 const links=()=>buttons(button('plan-export','Download plan'),button('policy-export','Download policy'));
 if(!s){
  lead.append(para('Only the second award waits for review. The first and third are claimable after funding.'),
   timing(),hint('These ledger numbers come from the plan. A practice clock can be far from Testnet.'),
   button('clock','Check Testnet deadlines',false,can('clock')));
  if(!online)lead.append(hint('New deadlines require a public Testnet clock check. You can still review or share the original plan.'));
  proposedDates(lead);
  if(p.path)lead.append(create('h3',pathLabel),para('Both clear recipients would claim before the votes. If both reviewers reject, each clear recipient can claim a separate bonus.'),
   rejectionSummary(),para(effect),hint('This sequence is a plan. It cannot force a vote or prevent a claim. A different outcome stops the guide.'));
  lead.append(roles(),p.path?hint('Each claim has its own fee. A relayer pays the fee and cannot redirect the award.'):para('The third award is a clear award that remains claimable through the cutoff. This guided sequence expects it to remain unclaimed, then returns it to the sponsor only when someone closes the round after the deadline.'),
   check('agree-plan','I checked the addresses, fee payers, amounts and deadlines.'),
   button('choose','Make a round file',true,!proposal&&canCreate),
   hint('This assigns a new contract address locally. It does not deploy or charge a fee. Keep using the same file to avoid creating a duplicate.'));
  if(!canCreate)lead.append(hint('Creating a new round file requires secure randomness. You can still download your plan.'));
  side.append(create('h2','Who gets paid'),terms(),detail('Policy and contract code',
   data([['Policy digest',p.policyDigest,true],['Contract code hash',TESTED_WASM,true]])),links());
 }else{
  const stage=stages[n],pending=s.pending;
  // A receipt may survive an unavailable subsequent state read. Present the
  // missing reconciliation as the next task rather than a new wallet action.
  const needsState=(v.outcome==='RECEIPT'||v.needsFreshState)&&!pending&&!q;
  if(recheck){
   lead.append(data([['Contract',s.round,true],['Claim cutoff',label(p.claimThrough)]]));
  }else if(missed){
   lead.append(para('The planned action “'+names[n]+'” was not recorded. Only completed claims count as payments.'),
    data([['Claim cutoff',label(p.claimThrough)],['Checked ledger',label(o.ledger)],['Contract',s.round,true]]));
   if(ready){
    lead.append(para('Reviewer A can pay the network fee to close this round. Closing returns the remaining pool to the sponsor fixed in the contract.'),
     data([['Remaining pool',xlm(o.remainingStroops)],['Refund to sponsor',p.policy.sponsor,true],['Fee payer · Reviewer A',p.policy.reviewers[0],true]]));
    if(o.state.decision[0]==='Pending')lead.append(para('The held award will expire at close because there were no two matching votes.'));
    if(v.saved)lead.append(button('review-close','Review closing this round',true,can('access')),
     hint('This opens a separate review. Nothing is signed or sent.'));
   }else lead.append(para('Closing requires a ledger strictly after '+label(p.claimThrough)+'. Check Testnet state again then.'));
  }else if(stage){
   const payer=expectedRole(s);
   const to=n===1?s.round:stage.destination;
   const rows=[['Fee payer · '+role(stage),payer.account,true]];
   if(to)rows.push([n===1?'Pool contract':stage.method==='close'?'Refund to sponsor':'Recipient '+(stage.index+1),to,true]);
   else if(stage.method==='approve'||stage.method==='reject'){
    rows.push(['Held for recipient 2',p.policy.recipients[1],true],['Held policy amount',xlm(p.policy.baseline[1])],
     ['Decision through ledger · inclusive',label(p.decisionThrough)],['Claims through ledger · inclusive',label(p.claimThrough)]);
   }
   rows.push([stage.method==='close'&&to?reviewing?'Return at close':'If still unclaimed':'Amount',describe(stage)]);
   if(n!==1)rows.push([n===0?'Planned contract':'Contract',s.round,true]);
   lead.append(data(rows));
   const notes=[
    'Creation charges a network fee. Funding is a separate decision after both storage lifetimes pass.',
    'The sponsor locks the full pool. Amounts, cap and deadlines stay fixed. This workflow supports two approval votes and the third award left unclaimed. Other contract outcomes need separate handling.',
    'A claim sends the award directly to the first recipient. No review vote is needed.',
    'One approval leaves the second award on hold. No money moves. If you disagree, leave without signing; this guided path does not submit a reject vote.',
    'A second approval lets someone claim the second award separately at the fixed amount above. The vote moves no funds. If you disagree, leave without signing; this guided path does not submit a reject vote.',
    'The receipts record two approvals. This claim sends the held amount to the second recipient.',
    'Only after ledger '+label(p.claimThrough)+' can an external caller return the residual pool. The check stops if the third award has been claimed.'
   ];
   if(reviewing){
    lead.append(para(stage.condition),hint('No receipt records “'+plannedAction+'”. This review is for close only.'));
    if(!pending&&!q)lead.append(button('discard','Clear close review'));
   }else if(p.path){
    lead.append(para(n===0?notes[0]:stage.condition));
    if(stage.method==='reject'||n<=1)lead.append(create('h3','If two reviewers reject'),rejectionSummary(),
     hint('Reviewers decide independently. If you disagree, leave without signing.'));
   }else lead.append(para(notes[n]));
   if(stage.method==='claim_base'||stage.method==='claim_tranche')lead.append(hint(stage.role==='recipient'?'The recipient pays the network fee from their own account.':'Reviewer A pays the network fee. The award goes to the fixed recipient above.'));
   if(!reviewing&&!pending&&!q&&canEnd(p,n))lead.append(hint('Missed a vote or claim? Check Testnet state after ledger '+
    label(p.claimThrough)+' to review returning the unclaimed balance to the sponsor.'));
  }else if(s.proof?.count===total&&s.proof.stages.length===total){
   const paid=s.proof.stages.filter(t=>t.method==='claim_base'||t.method==='claim_tranche')
    .reduce((a,t)=>a+BigInt(t.amountStroops),0n);
   const refund=s.proof.stages.at(-1).amountStroops;
   lead.append(para('The '+(p.path||late?n:'seven')+' supplied receipts record '+xlm(String(paid))+
    (refund==='0'?' paid. Closing transferred nothing.':' paid and '+xlm(refund)+' returned to the sponsor.')),data([['Contract',s.round,true]]));
   if(closedShort)lead.append(hint('The round closed after the cutoff with planned actions left incomplete. The list shows only the recorded transactions.'));
  }else lead.append(hint('Check the original receipts before relying on a settlement total.'));
  if(n===0)lead.append(create('h3','Before creating this contract'),terms(),timing(),roles(),
   data([['Policy digest',p.policyDigest,true]]),
   hint('The planned address depends on the sponsor and deployment salt. It cannot confirm the payout terms by itself.'));
  if(!v.saved){
   if(received)lead.append(field('expected','Confirm the contract from an independent record'),
     hint('Ask the organizer separately for the full contract address before you continue.'));
   if(received&&n===0)lead.append(field('digest','Independently reviewed policy digest'),
    hint('For an undeployed round, compare the digest with your own reviewed Workspace plan. Do not rely only on this file.'));
   if(received&&p.path)lead.append(field('route','Sequence code from your teammate'),
    hint('Ask separately for the code. It covers the contract, claim order, fee payers and intended votes. It does not authenticate the sender.'));
   lead.append(check('agree-local','Save this public round, transaction hashes and receipts in this browser for recovery.'),
    button('persist','Save in this browser',true,canSave),
    hint('Storage includes the public roster and amounts. It excludes names, wallet access and unsubmitted signatures. Anyone using this browser can read the saved record.'));
  }
  if(!canSave)lead.append(hint('Keep a copy of your round file. Saving in this browser requires Web Locks.'));
  if(v.saved)lead.append(hint('Saved in this browser. Download the latest round file before handing over to another person.'));
  lead.append(button('handoff','Download round file',!v.saved||done));
  const lookupOnly=pendingReview(lead,pending);
  if(!lookupOnly&&v.saved&&needsState&&v.outcome!=='RECEIPT'){
   lead.append(hint('Check Testnet state again before choosing an action. The previous observation cannot authorize a close.'));
  }else if(!lookupOnly&&v.saved&&needsState){
   lead.append(create('h3','Receipt saved; state check needed'),
    para('The original receipt is in your saved round. The separate balance and contract-state check is not yet reconciled. '+(stage?'Check Testnet state before starting another wallet action.':'Check Testnet state before sharing this as a reconciled close.')),
    hint('You can still download the saved receipt and round file. Do not resend the original transaction.'));
  }else if(!lookupOnly&&v.saved&&stage&&!q&&!missed){
   walletControls(lead);
  }
  quoteReview(lead);
  if(!pending&&!q&&!reviewing)lead.append(button('check-state','Check Testnet state',needsState,can('check-state')));
  if(o){
   const lines=[['Ledger',label(o.ledger)],['Closed at',utc(o.closedAtMs)],['Ledger hash',o.hash,true],
    ['Code valid through',label(o.codeUntil)],['Instance valid through',o.instanceUntil?label(o.instanceUntil):'No instance observed']];
   lead.append(detail('Last state check · ledger '+label(o.ledger),data(lines),
    hint('Stellar Testnet RPC and Horizon agreed on this ledger header. A later action can change the state.')));
  }
  side.append(create('h2','Round activity'),para(n+(late?'':' of '+total)+' receipts checked.'),hint('Files record earlier actions. A file alone cannot prove ledger inclusion, wallet control or current eligibility.'));
  if(p.path){
   if(!late&&!missed&&!recheck)side.append(create('h3','Planned sequence'),para(pathLabel),hint(effect));
   else side.append(hint('The sequence code still identifies the original rejection plan. It does not establish how reviewers voted.'));
   if(!received||v.saved)side.append(data([['Sequence code',s.routeSha256,true]]),hint('Share this code separately with the next fee payer.'));
  }else if(received&&!v.saved&&!late){
   side.append(create('h3','Planned sequence'),para('Approval · third award unclaimed'),
    hint('If your teammate gave you a rejection sequence code, stop and ask for the corresponding round file.'));
  }
  const steps=create('ol',undefined,'rc-step-list');
  for(const [i,a] of stages.entries()){
   if((missed||recheck)&&i>=n)break;
   const row=create('li'),r=s.proof?.stages[i];
   if(n===i)row.setAttribute('aria-current','step');
   row.append(create('strong',(i+1)+'. '+names[i]),create('span',role(a)+' · '+describe(a)));
   if(r){
    const link=create('a','Receipt at ledger '+label(r.ledger)+' ↗');link.href=receiptUrl(r.txHash);link.target='_blank';link.rel='noopener noreferrer';
    link.setAttribute('aria-label',names[i]+' receipt on Horizon at ledger '+label(r.ledger)+' (new tab)');
    row.append(create('br'),link,hint('Fee paid · '+xlm(r.feeChargedStroops)));
   }else if(n===i)row.append(hint(pending?'Outcome pending':needsState?'Awaiting state reconciliation':
    reviewing?'Selected for review':'Next planned action'));
   steps.append(row);
  }
  side.append(steps,detail('Addresses and fee payers',terms(),roles()),
   detail('Deadlines and policy',timing(),data([['Policy digest',p.policyDigest,true],['Contract code hash',TESTED_WASM,true]]),links()));
  if(n){
   const downloads=buttons(button('receipts','Download receipts'));
   if(o&&!pending&&!q)downloads.append(button('statement','Download statement'),button('state','Download state report'));
   const compareLink=create('a','Compare saved reports');compareLink.href='/compare/';
   const recordHint=hint(o&&!pending&&!q?'The statement compares your receipts with the dated state check.':'A statement also needs a separate matching state check.');
   side.append(create('h3','Keep a record'),downloads,recordHint,compareLink);
  }
  side.append(hint(pending?'Keep this round file for reference. Resolve the original hash in the sending browser before handing the round to anyone else.':
   'Only the public terms, transaction references and receipts travel in the round file. Share it with the next fee payer. Keep the original hash if a response is lost.'));
 }
 root.append(button('back',s?'Leave this round':'Back to files'));
 return root;
}
module.exports=Object.freeze({view});
