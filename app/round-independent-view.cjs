'use strict';

const {receiptUrl}=require('./product-evidence.cjs');
const {expectedRole}=require('./round-start.cjs');
const {initialState,transition,isCommittee,pickId}=require('./round-independent.cjs');
const {canAct}=require('./round-independent-mode.cjs');
const {closedLedgerWindows}=require('./operator-state-reconciliation.cjs');

const isVote=t=>t.method==='approve'||t.method==='reject';
const bit=(mask,i)=>!!(mask&(1<<i));
const count=mask=>[0,1,2].filter(i=>bit(mask,i)).length;
const actionName=t=>{
 switch(t.method){
 case 'deploy':return 'Create the round';
 case 'fund':return 'Fund the pool';
 case 'approve':return 'Approve';
 case 'reject':return 'Reject';
 case 'claim_base':return 'Clear award '+(t.index+1);
 case 'claim_tranche':return t.index===1?'Approved award 2':'Bonus for recipient '+(t.index+1);
 case 'close':return t.amountStroops==='0'?'Close the paid round':'Close and return the balance';
 default:throw Error('INELIGIBLE_ACTION');
 }
};

function independentView({s,p,n,q,o,v,proposal,received,online,can,canSave,canCreate},ui){
 const {create,para,hint,button,check,field,detail,data,buttons,role,utc,label,xlm,describe,terms,
  proposedDates,walletControls,quoteReview,pendingReview}=ui;
 const roster=p.policy,proof=s?.proof,state=proof?.state??initialState(),last=proof?.stages.at(-1);
 const chosen=s?.selection,pending=s?.pending,decision=state.decision[0];
 const committee=isCommittee(p);
 const split=decision==='Pending'&&count(state.approvals)===1&&count(state.rejections)===1;
 const confirmed=!!(v.saved&&s?.reconciled&&o&&!pending);
 // Receipts may include a transaction at the cutoff. A new action cannot
 // enter a ledger that has already closed. Never treat a file as a live check.
 const windows=confirmed?closedLedgerWindows(o.ledger,p.decisionThrough,p.claimThrough):null;
 const afterVoting=windows?.decisionEnded;
 const options=confirmed?v.options.filter(t=>t.allowed.through===null||t.allowed.through>o.ledger):[];
 const hasTime=t=>t.allowed.through===null||t.allowed.through-o.ledger>36;
 const root=create('div',undefined,'rc-independent'),columns=create('div',undefined,'rc-columns');
 const lead=create('section',undefined,'panel'),side=create('section',undefined,'panel');
 const h=t=>create('h3',t);
 const heading=chosen?role(chosen)+' · '+actionName(chosen):!s?'Review the agreement':
  state.closed?'Round closed':!n?'Create the round':!state.funded?'Fund the pool':
  split&&!afterVoting?(confirmed?'The vote is split':'Recorded split vote'):decision==='Pending'?
   afterVoting?'Voting has ended':'The second award is on hold':decision==='Approved'?'Award approved':'Award rejected';
 const phase=create('h2',heading);
 phase.id='rc-phase';phase.tabIndex=-1;lead.setAttribute('aria-labelledby',phase.id);
 const stats=create('dl',undefined,'rc-funds');
 const figures=state.funded?[['Paid',state.total_paid],['Returned',state.total_refunded],['In the pool',proof.remainingStroops]]:
  [['Planned pool',p.poolStroops],['Held award',roster.baseline[1]],['Per recipient cap',p.capStroops]];
 for(const [key,amount] of figures){
  const pair=create('div');pair.append(create('dt',key),create('dd',xlm(amount)));stats.append(pair);
 }
 const source=o?'State checked at ledger '+label(o.ledger)+' · '+utc(o.closedAtMs):
  last?'From '+n+' supplied receipt'+(n===1?'':'s')+' through ledger '+label(last.ledger)+'. Check Testnet for a current match.':
  'Planned terms · no confirmed deployment';
 root.append(hint(source),stats,columns);columns.append(lead,side);
 lead.append(create('p',(committee?'Committee review':'Independent review')+' · '+(state.closed?'Closed':!state.funded?'Plan':decision),'eyebrow'),phase);
 const timings=()=>data([['Vote through ledger',label(p.decisionThrough)],['Claim through ledger',label(p.claimThrough)],
  ['First closing ledger',label(p.claimThrough+1)],['Required storage through ledger',label(p.requiredLiveUntil)]]);
 const rejection=()=>[0,2].map(i=>'Recipient '+(i+1)+(p.bonusStroops[i]==='0'?
  ' keeps the clear award with no extra claim.':' can claim an extra '+xlm(p.bonusStroops[i])+'.')).join(' ');
 const effects=()=>data([
  ['Two approvals',xlm(roster.baseline[1])+' can go to recipient 2 in a separate claim.'],
  ['Two rejections','Recipient 2 receives zero. '+(committee?rejection():'The bonuses are '+xlm(p.bonusStroops[0])+' for recipient 1 and '+xlm(p.bonusStroops[2])+' for recipient 3.')],
  ['No majority','Clear awards stay available through the claim cutoff. The held amount returns to the sponsor at close.'],
  ['At close',(committee?'Any reviewer can call close':'Reviewer A calls close')+' after the claim cutoff. Any unclaimed balance goes only to the original sponsor.']
 ]);
 const explanation=()=>hint(committee?
  'Any reviewer can vote first. Two matching public votes decide. If you leave without voting, another reviewer can continue. Each reviewer may relay a claim or close after the cutoff. The caller pays the fee. Recipients and the refund address stay fixed.':
  'Votes are public. A votes first, then B. C votes only if they disagree. Leaving without voting keeps the same reviewer next. Each voter pays their own fee. Reviewer A must relay all claims and close. No recipient signature is needed.');
 const contract=()=>data([[n?'Contract':'Planned contract',s.round,true],['Policy digest',p.policyDigest,true],
  ['Round identity',s.roundIdentitySha256,true]]);
 const policies=()=>buttons(button('plan-export','Download plan'),button('policy-export','Download policy'));
 if(!s){
  lead.append(para('The sponsor funds once. The first and third awards can be paid in either order, even during a tie. Only the second award needs a vote.'),explanation(),
   h('What each decision means'),effects(),h('Deadlines'),timings(),hint('Practice dates may be far from the current Testnet ledger.'),
   button('clock','Check Testnet deadlines',false,can('clock')));
  if(!online)lead.append(hint('You can review a plan here. Updating the dates requires the official round page.'));
  proposedDates(lead);
  lead.append(check('agree-plan','I checked the roster, amounts, cap, deadlines, voting order and fee payers.'),
   button('choose','Assign a contract address',true,!proposal&&canCreate),
   hint('Assigning an address is local. Save the plan and policy now. The first round file becomes available after the creation receipt and state match.'));
  side.append(create('h2','Who gets paid'),terms(),data([['Policy digest',p.policyDigest,true],['Contract code hash',p.wasmHash,true]]),policies());
  root.append(button('back','Back to files'));return root;
 }

 if(state.funded){
  const tally=create('ul',undefined,'rc-ballots');
  for(const [i,name] of ['A','B','C'].entries()){
   const text=bit(state.approvals,i)?'Approved':bit(state.rejections,i)?'Rejected':
    state.closed||afterVoting?'No vote':decision!=='Pending'?'Not needed':!committee&&i===2&&!split?'If tied':'No vote yet';
   const item=create('li');item.append(create('span','Reviewer '+name),create('strong',text));tally.append(item);
  }
  lead.append(tally);
  if(split&&!state.closed&&!afterVoting){
   if(!confirmed)lead.append(para('The supplied receipts show a split vote. Check the contract and voting deadline before proceeding.'));
   else if(options.some(t=>isVote(t)&&hasTime(t)))lead.append(para('One vote each. The award is still held. '+role(options.find(isVote))+' can decide.'));
   else lead.append(para('One vote each. The award is still held.'));
  }
  if(!state.closed&&afterVoting&&decision==='Pending')lead.append(para('No majority was reached. The held award will return to the sponsor when the round closes.'));
  if(!state.closed&&windows&&!windows.claimEnded&&options.some(t=>t.method==='claim_base'&&hasTime(t)))
   lead.append(hint('Unpaid clear awards remain available during review. '+(committee?'The reviewer you select pays the claim fee.':'Reviewer A pays each claim fee.')));
  if(!state.closed&&windows?.claimAtCutoff)
   lead.append(para('The claim cutoff ledger has closed. Check Testnet state at ledger '+label(p.claimThrough+1)+' or later to review closing.'));
  if(state.closed)lead.append(para(state.total_refunded==='0'?'The closing call moved no funds.':
   xlm(state.total_refunded)+' returned to the fixed sponsor.'),data([['Sponsor',roster.sponsor,true]]));
 }
 if(!v.saved){
  if(received){
   lead.append(h('Check the handoff'),para('Ask the sender for these three values in a separate channel. A file alone cannot prove the latest balance or who sent it.'),
    field('expected','Full contract address'),field('digest','Reviewed policy digest'),field('route','Independent round identity'));
  }else lead.append(contract(),hint('Keep these identifiers. Share them separately from the round file.'));
  lead.append(check('agree-local','Save the public terms, receipt history and recovery record in this browser.'),
   button('persist','Save in this browser',true,canSave),
   hint('This saves public addresses and amounts. Names, wallet access and unsubmitted signatures stay out of your saved record.'));
  if(!canSave)lead.append(hint('This browser needs Web Locks to save a round. Keep your original file.'));
 }else if(pending&&!v.signed){
  pendingReview(lead,pending);
 }else if(chosen){
  const actor=expectedRole(s),target=chosen.method==='fund'?s.round:chosen.destination;
  const rows=[['Fee payer · '+role(chosen),actor.account,true]];
  if(isVote(chosen)){
   const next=transition(p,state,n,chosen,q?.ledger??o.ledger);
   rows.push(['Held for recipient 2',roster.recipients[1],true],['Held amount',xlm(roster.baseline[1])],
    ['After this vote',next.decision[0]],['Vote through ledger',label(p.decisionThrough)]);
  }else if(target)rows.push([n===1?'Pool contract':chosen.method==='close'?'Refund to sponsor':'Recipient '+(chosen.index+1),target,true]);
  rows.push(['Transfer',describe(chosen)],['Contract',s.round,true]);
  lead.append(para(chosen.condition),data(rows));
  if(isVote(chosen))lead.append(detail('Review the payout rules',effects()));
  if(!q)walletControls(lead);
  else quoteReview(lead);
  if(!pending)lead.append(button('reselect',isVote(chosen)?'Change my vote selection':'Choose a different action'));
  if(isVote(chosen)&&!pending)lead.append(button('leave','Leave without voting'));
 }else{
  if(!confirmed){
   if(v.outcome==='RECEIPT'||(n&&!s.reconciled))lead.append(h('Confirm the saved receipts'),
    hint('Compare them to the contract and its balance before taking the next action or handing off.'));
   else lead.append(hint('Check the public state without connecting a wallet. No action is selected.'));
  }
  if(v.mode==='inspect')lead.append(para('This build only checks records and looks up original receipts. Signing and new rounds are paused.'));
  else if(!canAct(v.mode,s,'access'))lead.append(para('New creation and funding are paused. Keep the original round record.'));
  if(confirmed&&!state.closed&&canAct(v.mode,s,'access')){
   const ballots=options.filter(isVote),money=options.filter(t=>!isVote(t));
   const buttonFor=t=>{
    const id=pickId(t);
    const ok=hasTime(t);
    const amount=t.amountStroops==='0'?'':' · '+xlm(t.amountStroops);
    const b=button(id,actionName(t)+amount,!ballots.length&&money.length===1,ok);
    if(committee&&n>=2)b.setAttribute('aria-label',actionName(t)+amount+' · '+role(t));
    return b;
   };
   if(committee&&n>=2&&options.length){
    lead.append(h('Who is taking this step?'),hint('Open your reviewer account to see its actions. Each choice needs its own fee review and signature.'));
    for(const [i,id] of roster.reviewers.entries()){
     const actions=options.filter(t=>t.actor===id);
     if(!actions.length)continue;
     const votes=actions.filter(isVote),payouts=actions.filter(t=>!isVote(t));
     const section=detail('Reviewer '+'ABC'[i]+' · '+id.slice(0,5)+'…'+id.slice(-5),data([['Fee payer',id,true]]));
     if(votes.length)section.append(hint('Vote on the held award. The vote moves no funds.'),buttons(...votes.map(buttonFor)));
     if(payouts.length)section.append(hint(payouts[0].method==='close'?'Close the round after the cutoff.':'Relay one claim to its fixed recipient.'),buttons(...payouts.map(buttonFor)));
     lead.append(section);
    }
    if(ballots.length)lead.append(button('leave','Leave without voting'));
   }else if(ballots.length){
    lead.append(h(role(ballots[0])+' · '+xlm(roster.baseline[1])+' held'),data([['Voter and fee payer',ballots[0].actor,true]]),
     hint(hasTime(ballots[0])?'The vote is public and moves no funds. Choose a ballot to review it.':
      'There is too little time to start a new vote in the guide.'),
     buttons(...ballots.map(buttonFor)),button('leave','Leave without voting'));
   }
   if(money.length&&(!committee||n<2))lead.append(h(n<2?'Sponsor action':money[0].method==='close'?'Reviewer A · close':'Reviewer A · separate claims'),
    buttons(...money.map(buttonFor)));
   if(!options.length&&!(state.funded&&windows.claimAtCutoff))lead.append(hint(o.ledger<p.planningLedger?'The plan starts after this ledger.':
    n<2?'The creation or funding window has ended.':'No further claims are open. Check again after ledger '+label(p.claimThrough)+' to close.'));
   if(options.some(t=>!hasTime(t)))
    lead.append(hint('A disabled option is inside the signing safety margin. The guide needs more than 36 ledgers remaining.'));
  }
  if(!q)lead.append(button('check-state',confirmed?'Refresh Testnet state':'Check Testnet state',!confirmed,can('check-state')));
  if(!can('check-state'))lead.append(hint('State checks and wallet actions require the official round page in a supported browser.'));
  if(confirmed&&n){
   lead.append(h(state.closed?'Keep a final record':'Hand off this round'),
    hint(state.closed?'The confirmed file contains the complete receipt history. The report records the separate balance check.':
     'Pass this one file to the next person. Share the identifiers separately. Wait for the updated file before continuing.'),
    buttons(button('handoff','Download round file',true),button('state','Download state report')));
  }
 }
 if(o)lead.append(detail('Last check · ledger '+label(o.ledger),data([['Checked header',o.hash,true],
  ['Closed at',utc(o.closedAtMs)],['Code valid through',label(o.codeUntil)],['Instance valid through',o.instanceUntil?label(o.instanceUntil):'No instance observed']]),
  hint('This is a dated check. Another transaction can change the state.')));
 side.append(create('h2','Round terms'));
 if(state.funded)side.append(data([['Funded pool',xlm(p.poolStroops)],['Per recipient cap',xlm(p.capStroops)]]));
 side.append(terms(),timings(),detail('How voting works',explanation(),effects()));
 if(received&&!v.saved)side.append(detail('Identifiers in the supplied file',
  hint('Compare these with the values you received separately. Copying them from this file cannot confirm the intended round.'),contract()));
 if(v.saved)side.append(detail('Identifiers for the next person',contract(),
  data([['History digest',s.historySha256,true],['Contract code hash',p.wasmHash,true]])));
 if(proof){
  const list=create('ol',undefined,'rc-step-list');
  for(const [i,r] of proof.stages.entries()){
   const step=proof.history[i],item=create('li');
   const link=create('a','Receipt at ledger '+label(r.ledger)+' ↗');
   link.href=receiptUrl(r.txHash);link.target='_blank';link.rel='noopener noreferrer';
   link.setAttribute('aria-label',actionName(step)+' receipt on Horizon at ledger '+label(r.ledger)+' (new tab)');
   item.append(create('strong',(i+1)+'. '+actionName(step)),create('span',role(step)+' · '+describe(step)),
    create('br'),link,hint('Fee paid · '+xlm(r.feeChargedStroops)));list.append(item);
  }
  side.append(detail(n+' receipt'+(n===1?'':'s')+' in order',list),
   hint('The file records earlier actions. It cannot prove ledger inclusion, wallet control or current eligibility.'));
 }
 if(v.saved)side.append(detail('Plan and policy',policies()));
 root.append(button('back','Leave this round'));return root;
}
module.exports=Object.freeze({independentView});
