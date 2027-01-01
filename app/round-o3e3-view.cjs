'use strict';
// Public, no-script record. The builder verifies the inputs before rendering.
const {shell} = require('./product-view.cjs');
const {format,receiptUrl} = require('./product-evidence.cjs');
const money = v => format(v)+' test XLM';
const ledger = n => n.toLocaleString('en-US');
const when = iso => '<time datetime="'+iso+'">'+iso.slice(0,10)+' · '+iso.slice(11,19)+' UTC</time>';
const link = (href,label) => '<a class="button secondary" href="'+href+'">'+label+'</a>';
const jump = (step,label) => link('#action-'+step,label);
const compare = (name,label) => link('/compare/#change-preset-o3e3-'+name,label);
const download = (file,label) => '<a class="button secondary" href="/reports/o3e3/'+file+'" download>'+label+'</a>';
const actions = [
  'NO2R created the round','NO2R funded the pool','Reviewer A voted to approve',
  'Reviewer B voted to reject','DJBF received the first clear award','RTIM received the other clear award',
  'Reviewer C broke the tie by rejecting','DJBF reached the cap','RTIM received the other bonus',
  'Reviewer A closed the empty pool'
];
function receipt(r,q,file) {
  const i = r.ordinal+1, title = actions[i-1], url = receiptUrl(r.txHash);
  const paid = r.amountStroops!=='0';
  const detail = paid ? '/effects' : '/operations';
  const what = paid ? 'Transfer effects' : 'Operation';
  return '<li class="receipt" id="action-'+i+'" tabindex="-1"><div><strong>'+i+'. '+title+'</strong>'+
    '<small>Ledger '+ledger(r.ledger)+' · '+when(r.closedAtUtc)+'</small>'+
    '<small>Fee payer '+r.feePayer.slice(-4)+' · '+money(r.feeChargedStroops)+'</small>'+
    '<code>'+r.txHash+'</code><div class="actions">'+download(file,'Report at ledger '+ledger(q.ledger))+'</div></div>'+
    '<div class="receipt-action"><b>'+(paid?money(r.amountStroops):'No transfer')+'</b>'+
    '<a class="button secondary" href="'+url+'" aria-label="View receipt '+i+' for '+title+'">View receipt</a>'+
    '<a class="button secondary" href="'+url+detail+'" aria-label="'+what+' for '+title+'">'+what+'</a></div></li>';
}

function render({doc,reports,names}) {
  const tx = doc.receipts, q = reports.at(-1), t = q.totals;
  const stats = [['Funded',t.committedPoolStroops],['Paid out',t.paidStroops],
    ['To sponsor',t.sponsorRefundStroops],['Remaining',t.remainingCommittedStroops]]
    .map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+format(v)+'</dd></div>').join('');
  const rows = [
    ['DJBF · Clear award','0.4 during the tie plus a 0.1 bonus. That reached the 0.5 cap.',
      jump(5,'DJBF payment')+jump(8,'DJBF bonus')],
    ['EREN · Held award','A approved. B and C rejected. No transaction paid this address.',
      jump(3,'A’s vote')+jump(4,'B’s vote')+jump(7,'C’s vote')],
    ['RTIM · Clear award','0.2 during the tie plus a 0.2 bonus, bringing the total to 0.4.',
      jump(6,'RTIM payment')+jump(9,'RTIM bonus')]
  ];
  const awards = q.rows.map((r,i)=>{
    const [title,note,links] = rows[i];
    return '<li class="receipt" id="award-'+(i+1)+'" tabindex="-1"><div><strong>'+title+'</strong><p>'+note+'</p>'+
      '<code>'+r.recipient+'</code><div class="actions">'+links+'</div></div>'+
      '<div class="receipt-action"><b>'+money(r.paidStroops)+' paid</b>'+
      download('notice-'+(i+1)+'.json',r.recipient.slice(-4)+' notice')+'</div></li>';
  }).join('');
  const close = doc.closed ?
    'The final claim was at ledger '+ledger(tx[8].ledger)+'. After the claim cutoff at ledger '+ledger(q.policy.claim_end)+', A closed the round at ledger '+ledger(tx[9].ledger)+'. The closing call moved no funds.' :
    'The pool was empty at this check. The round is still open. Closing requires a separate call after ledger '+ledger(q.policy.claim_end)+'.';
  return shell('/evidence','O3E3 · Payments during a split vote',
    '<section class="pagehead"><div><a href="/evidence/">← All evidence</a>'+
    '<p class="eyebrow">O3E3 · Stellar Testnet · Saved record</p>'+
    '<h1>Two awards paid during a 1–1 tie.</h1>'+
    '<p>Reviewer A approved the disputed award. B rejected it. While the vote stood at 1–1, DJBF and RTIM received 0.6 test XLM between them. Only EREN’s 0.3 stayed on hold.</p></div></section>'+
    '<section class="panel proof-panel featured-proof" aria-labelledby="accounting"><p class="eyebrow">'+
    'Observed at ledger '+ledger(q.ledger)+' · '+when(q.closedAt)+'</p>'+
    '<h2 id="accounting">Where the 0.9 test XLM went</h2>'+
    '<dl class="proof-stats" aria-label="Round totals in test XLM">'+stats+'</dl>'+
    '<p>Reviewer C cast the deciding rejection. The contract applied the 0.5 cap. Two separate claims paid both bonuses. '+close+'</p>'+
    '<div class="actions"><a class="button primary" href="#split">Follow the vote</a>'+
    link('#awards','Find an award')+link('#actions','See '+tx.length+' receipts')+'</div>'+
    '<p class="contract"><strong>Testnet contract</strong><code>'+doc.round+'</code></p></section>'+
    '<section class="panel proof-panel" id="split" tabindex="-1" aria-labelledby="decisions">'+
    '<p class="eyebrow">One operator · Three reviewer accounts</p>'+
    '<h2 id="decisions">What changed when C voted?</h2>'+
    '<p>One operator used Varial on the public round page to test the sponsor and three reviewer roles. The sponsor signed creation and funding only. Reviewer A relayed all four claims. No recipient signed.</p>'+
    '<ol class="receipts">'+
     '<li class="receipt"><div><strong>1. A approved and B rejected</strong><p>At ledger '+ledger(tx[3].ledger)+', the vote was split. All 0.9 remained in the pool. The two clear awards were available.</p></div><div class="receipt-action">'+jump(3,'A’s approval')+jump(4,'B’s rejection')+'</div></li>'+
     '<li class="receipt"><div><strong>2. Both clear awards were paid during the tie</strong><p>DJBF received 0.4 at ledger '+ledger(tx[4].ledger)+'. RTIM received 0.2 at ledger '+ledger(tx[5].ledger)+'. The disputed 0.3 stayed in the pool.</p></div><div class="receipt-action">'+compare('split','Compare the two payments')+'</div></li>'+
     '<li class="receipt"><div><strong>3. Reviewer C · Tie-breaker ('+q.policy.reviewers[2].slice(0,4)+'…'+q.policy.reviewers[2].slice(-4)+')</strong><p>C rejected at ledger '+ledger(tx[6].ledger)+'. That made two rejections. The vote unlocked the bonuses and moved zero funds.</p></div><div class="receipt-action">'+jump(7,'C’s deciding vote')+compare('vote','Check eligibility changes')+'</div></li>'+
     '<li class="receipt"><div><strong>4. The cap limited DJBF’s bonus</strong><p>DJBF already had 0.4. The 0.5 cap left room for 0.1, so RTIM could receive the other 0.2. A relayed each payment to its fixed address.</p></div><div class="receipt-action">'+compare('bonuses','Compare bonus payments')+'</div></li>'+
    '</ol><div class="actions">'+download('intended-policy.json','O3E3 policy')+link('/workspace/#policy-comparison','Compare caps on your own plan')+'</div></section>'+
    '<section class="panel proof-panel" id="awards" tabindex="-1" aria-labelledby="recipients"><h2 id="recipients">Awards by recipient</h2>'+
    '<p>The notices reflect the saved balance check at ledger '+ledger(q.ledger)+'. Each transaction has a separate receipt.</p>'+
    '<ul class="receipts">'+awards+'</ul><div class="actions">'+link('/policy/#o3e3','Check an O3E3 role')+link('/evidence/jdbs/#awards','What if a bonus goes unclaimed?')+'</div></section>'+
    '<section class="panel proof-panel" id="actions" tabindex="-1" aria-labelledby="transactions"><h2 id="transactions">Transactions in order</h2>'+
    '<p>Fees totaled '+money(doc.feeTotalStroops)+' across these '+tx.length+' transactions, excluding code upload and account setup. Each report records a separate state check.</p>'+
    '<div class="actions">'+download('receipt-index.json','Transaction index')+'</div>'+
    '<ol class="receipts">'+tx.map((r,i)=>receipt(r,reports[i],names[i])).join('')+'</ol>'+
    '<p>Saved reports cannot establish ledger inclusion or current eligibility. Check the original hashes while Stellar Testnet history is available.</p>'+
    '<div class="actions">'+link('/evidence/sbwd/','See an approved award')+link('/round/','Run a Testnet round')+'</div></section>');
}
module.exports = {render};
