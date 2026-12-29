'use strict';
// Dated, static evidence. The builder verifies the full policy, index and
// every state report before passing these fields to the renderer.
const {shell} = require('./product-view.cjs');
const {format,receiptUrl} = require('./product-evidence.cjs');
const money = n => format(n)+' test XLM';
const ledger = n => n.toLocaleString('en-US');
const when = iso => '<time datetime="'+iso+'">'+iso.slice(0,10).replaceAll('-','‑')+' · '+iso.slice(11,19)+' UTC</time>';
const link = (target,text) => '<a class="button secondary" href="'+target+'">'+text+'</a>';
const jump = (i,text) => link('#action-'+i,text);
const compare = (key,text) => link('/compare/#change-preset-jdbs-'+key,text);
const download = (file,label,aria=label) => '<a class="button secondary" download href="/reports/jdbs/'+file+
  '" aria-label="'+aria+'">'+label+'</a>';

function action(r,i,q,filename) {
  const title = [
    'NO2R created the round','NO2R funded the pool','DJBF received the first clear award',
    'RTIM received the other clear award','Reviewer A voted to reject','Reviewer B voted to reject',
    'RTIM collected the bonus','NO2R received the unclaimed bonus'
  ][i];
  const amount = r.amountStroops==='0' ? 'No transfer' : money(r.amountStroops);
  const url = receiptUrl(r.txHash);
  const detail = r.method==='reject' ? '/operations' : '/effects';
  const label = r.method==='reject' ? 'Vote operation' : 'Transfer effects';
  const ordinal = i+1;
  return '<li class="receipt" id="action-'+ordinal+'" tabindex="-1"><div><strong>'+ordinal+'. '+title+'</strong>'+
    '<small>Ledger '+ledger(r.ledger)+' · '+when(r.closedAtUtc)+'</small>'+
    '<small>Fee payer '+r.feePayer.slice(-4)+' · '+money(r.feeChargedStroops)+'</small><code>'+r.txHash+'</code>'+
    '<div class="actions">'+download(filename,'Report at ledger '+ledger(q.ledger),
      'Report at ledger '+ledger(q.ledger)+' after step '+ordinal)+'</div></div>'+
    '<div class="receipt-action"><b>'+amount+'</b>'+
    '<a class="button secondary" aria-label="View receipt '+ordinal+' for '+title+'" href="'+url+'">View receipt</a>'+
    (i===0?'':'<a class="button secondary" aria-label="'+label+' for '+title+'" href="'+url+detail+'">'+label+'</a>')+
    '</div></li>';
}

function render({doc,reports,names,comparison}) {
  const tx = doc.receipts, q = reports.at(-1), t = q.totals, closed = doc.closed;
  const summary = closed ? 'The sponsor received the unclaimed 0.1 after the claim window ended.' :
    'At the last check, 0.1 remained in the pool. No close or refund is recorded here.';
  const stats = [['Funded',t.committedPoolStroops],['Paid out',t.paidStroops],
    ['To sponsor',t.sponsorRefundStroops],['Remaining',t.remainingCommittedStroops]]
    .map(([title,value])=>'<div><dt>'+title+'</dt><dd>'+format(value)+'</dd></div>').join('');
  const {bonuses,alternative} = comparison;
  const lastBonus = closed ? 'The unclaimed 0.1 went back to NO2R.' :
    'The last report showed a 0.1 bonus available through ledger '+ledger(q.policy.claim_end)+'.';
  const notes = [
    ['DJBF · Clear award', 'Received 0.4 before review. '+lastBonus,
      jump(3,'DJBF payment')+(closed ? jump(8,'Sponsor refund') : '')],
    ['EREN · Held award', 'Received zero. The two votes rejected this award. Neither vote moved funds.',
      jump(5,'First vote')+jump(6,'Second vote')],
    ['RTIM · Clear award and bonus', 'Received 0.2 before review and 0.2 in a separate claim after rejection.',
      jump(4,'RTIM payment')+jump(7,'RTIM bonus')]
  ];
  const awards = q.rows.map((r,i)=>{
    const [title,note,actions] = notes[i];
    return '<li class="receipt" id="award-'+(i+1)+'" tabindex="-1"><div><strong>'+title+'</strong><p>'+note+
      '</p><code>'+r.recipient+'</code><div class="actions">'+actions+'</div></div>'+
      '<div class="receipt-action"><b>'+money(r.paidStroops)+' paid</b>'+
      download('notice-'+(i+1)+'.json',title.slice(0,4)+' notice')+'</div></li>';
  }).join('');
  return shell('/evidence','JDBS · Rejection and capped bonuses',
    '<section class="pagehead"><div><a href="/evidence/">← All evidence</a>'+
    '<p class="eyebrow">JDBS · Stellar Testnet · Saved record</p>'+
    '<h1>Two awards paid before either vote.</h1>'+
    '<p>DJBF and RTIM shared 0.6 test XLM before two reviewers rejected EREN’s 0.3 award. '+
    'The 0.5 cap split that award into two bonuses. RTIM claimed 0.2 more. '+summary+'</p></div></section>'+
    '<section class="panel proof-panel featured-proof" aria-labelledby="accounting">'+
    '<p class="eyebrow">Observed at ledger '+ledger(q.ledger)+' · '+when(q.closedAt)+'</p>'+
    '<h2 id="accounting">Where the 0.9 test XLM went</h2><dl class="proof-stats" aria-label="Round totals in test XLM">'+stats+'</dl>'+
    '<div class="actions"><a class="button primary" href="#awards">Find an award</a>'+
    link('#actions','See '+tx.length+' receipts')+link('#cap','Check the cap')+'</div>'+
    '<p class="contract"><strong>Testnet contract</strong><code>'+doc.round+'</code></p></section>'+
    '<section class="panel proof-panel" id="awards" tabindex="-1" aria-labelledby="recipients"><h2 id="recipients">Awards by recipient</h2>'+
    '<p>Reviewer A paid the fees for all three claims. The contract paid the addresses below. Each notice describes one award at the recorded ledger.</p>'+
    '<ul class="receipts">'+awards+'</ul><div class="actions">'+link('/policy/#jdbs','Check a JDBS role')+'</div></section>'+
    '<section class="panel proof-panel" id="cap" tabindex="-1" aria-labelledby="limit"><p class="eyebrow">Policy fixed before funding</p>'+
    '<h2 id="limit">Why RTIM could claim another '+format(bonuses[2])+'</h2>'+
    '<p>The cap was '+money(q.policy.recipient_cap)+' per recipient, including the original award. DJBF already had 0.4, '+
    'leaving room for only '+format(bonuses[0])+'. That left '+format(bonuses[2])+' of the rejected 0.3 for RTIM. '+
    'The second vote made those amounts eligible. A separate claim paid RTIM.</p>'+
    '<p><strong>What if the cap had been 0.6?</strong> Under the same roster and amounts, DJBF’s bonus would have been '+
    format(alternative[0])+' and RTIM’s '+format(alternative[2])+'. This is a hypothetical calculation. JDBS used only the 0.5 cap.</p>'+
    '<div class="actions">'+download('intended-policy.json','JDBS policy')+
    link('/workspace/#policy-comparison','Compare caps on your own plan')+'</div></section>'+
    '<section class="panel proof-panel" id="reports" aria-labelledby="changes"><h2 id="changes">Follow the balance changes</h2>'+
    '<p>Compare two dated reports. Check the original transactions separately below. The claim window included ledger '+
    ledger(q.policy.claim_end)+'. '+(closed?'Reviewer A called close at ledger '+ledger(tx[7].ledger)+'.':'Closing requires a caller after the cutoff.')+'</p>'+
    '<div class="actions">'+compare('votes','What the votes changed')+compare('bonus','RTIM’s bonus payment')+
    (closed ? compare('close','Unclaimed bonus refund') : '')+'</div></section>'+
    '<section class="panel proof-panel" id="actions" tabindex="-1" aria-labelledby="transactions"><h2 id="transactions">Transactions in order</h2>'+
    '<p>The sponsor signed creation and funding. Reviewers signed every later action. Fees totaled '+money(doc.feeTotalStroops)+
    ', excluding code upload and account setup. Each report reflects a separate state check after the transaction.</p>'+
    '<div class="actions">'+download('receipt-index.json','Transaction index')+'</div>'+
    '<ol class="receipts">'+tx.map((r,i)=>action(r,i,reports[i],names[i])).join('')+'</ol>'+
    '<p>One operator used Varial on the public round page with the sponsor and two reviewer accounts. This records relayed claims. '+
    'It does not establish independent human participation or recipient signing.</p>'+
    '<p>Saved reports cannot prove ledger inclusion or current eligibility. Check transaction hashes independently while Testnet history is available.</p>'+
    '<div class="actions">'+link('/evidence/sbwd/','See an approved award')+link('/round/','Run a Testnet round')+'</div></section>');
}
module.exports = {render};
