'use strict';
const {navigation}=require('./navigation.cjs');
const h=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum=l=>l.reduce((a,b)=>a+BigInt(b),0n);
const amount=u=>{
 const v=BigInt(u),w=v/10000000n,f=String(v%10000000n).padStart(7,'0').replace(/0+$/,'');
 return w.toString()+(f?'.'+f:'');
};
const has=(mask,i)=>Boolean(mask&(1<<i));
const short=id=>id.slice(0,7)+'…'+id.slice(-6);
const count=bits=>Number(bits).toString(2).replace(/0/g,'').length;
function render(m,{example=false}={}){
 const {id,policy:p,state:s,asset,bonuses,pool,ledger,receipts}=m;
 const status=Array.isArray(s.decision)?s.decision[0]:s.decision;
 const pending=status==='Pending', approved=status==='Approved', rejected=status==='Rejected';
 const contested=Number(p.dispute);
 const base=p.baseline.map(BigInt),remaining=BigInt(pool)-s.total_paid-s.total_refunded,held=base[contested];
 const cleared=base.length-1,basePaid=count(s.base_paid);
 const locked=pending && s.funded && !s.closed;
 const tranchePaid=count(s.tranche_paid);
 const holds=!s.funded?'Awaiting sponsor funding.':locked?'Only this award waits.':approved?(tranchePaid?'Paid to the original recipient.':'The original payee can collect.'):rejected?(remaining===0n?'Only this amount was redistributed.':'Only this amount can be redistributed.'):'Review ended without a majority.';
 const mid=example?'Example ledger '+Number(ledger).toLocaleString('en-US'):ledger?'Latest read: ledger '+Number(ledger).toLocaleString('en-US'):'Read directly from Stellar testnet';
 const headline=basePaid===cleared?cleared+' cleared teams paid.':basePaid+' of '+cleared+' cleared teams paid.';
 const tag=!s.funded?'Not funded':rejected?'Rejected':approved?'Approved':status==='Expired'?'Expired':'Under review';
 const eligible=base.map((_,i)=>i).filter(i=>i!==contested);
 const byStatus=eligible.map(i=>{
   const allotted=base[i],fix=has(s.base_paid,i),extra=rejected?BigInt(bonuses[i]):0n,bonusPaid=has(s.tranche_paid,i);
   return '<tr><th scope="row" title="'+h(p.recipients[i])+'">Recipient '+String(i+1).padStart(2,'0')+'<small>'+h(short(p.recipients[i]))+'</small></th><td>'+amount(allotted)+'</td><td>'+(extra>0n?amount(extra)+(bonusPaid?' <small>paid</small>':s.closed?' <small>closed</small>':' <small>claimable</small>'):'<small>None</small>')+'</td><td><span class="badge '+(fix?'paid':'available')+'">'+(fix?'Paid':s.closed?'Closed':!s.funded?'Awaiting funding':'Claimable')+'</span></td></tr>';
 }).join('');
 const proof=receipts.map(x=>'<li><a href="https://horizon-testnet.stellar.org/transactions/'+h(x.hash)+'">'+h(x.label==='fund A'?'Round funded':x.label)+'</a><span>'+x.ledger+'</span></li>').join('');
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RoundClose – Stellar testnet case</title><link rel="stylesheet" href="/style.css"><body><header class="round-app-header"><a class="brand" href="/" aria-label="RoundClose home"><span class="mark" aria-hidden="true">R</span>RoundClose</a>'+navigation('board')+(example?'<span class="network">Practice round</span>':'<a class="network" href="https://stellar.expert/explorer/testnet/contract/'+h(id)+'">Stellar testnet <span aria-hidden="true">↗</span></a>')+'</header><main>'+(example?'<p class="round-sample-label">Fictional practice board. Paid and held labels describe the example, not actual transactions.</p>':'')+'<div class="eyebrow"><span>GRANT ROUND 01</span> · '+h(mid)+'</div><h1>'+h(headline)+'</h1><p class="lead">'+h(pending?'One grant is disputed. The others can collect without waiting.':rejected?'Reviewers settled one disputed grant. The other awards stayed fixed.':holds)+'</p><div class="overview"><section class="cleared"><div class="metric-label"><span class="dot"></span> Cleared allocations</div><strong>'+amount(sum(eligible.map(i=>base[i])))+' <small>RCUSD</small></strong><p>'+basePaid+' of '+cleared+' fixed payments sent.</p></section><section class="dispute"><div class="metric-label"><span class="dot"></span> '+h(tag)+' · Recipient '+String(contested+1).padStart(2,'0')+'</div><strong>'+amount(held)+' <small>RCUSD</small></strong><p>'+h(holds)+'</p></section></div><section class="subrow"><div><b>'+h(count(s.approvals)+count(s.rejections))+' reviewer votes recorded</b><br>Two matching votes settle this one grant.</div><div><b>'+amount(remaining)+' RCUSD in escrow</b><br>Decision cutoff: ledger '+p.decision_end.toLocaleString('en-US')+'.</div></section><section class="recipients"><div class="section-head"><h2>Cleared recipients</h2><p>Review does not reduce any of these fixed amounts.</p></div><div class="tableframe"><table><thead><tr><th scope="col">Recipient</th><th scope="col">Fixed award</th><th scope="col">Extra after review</th><th scope="col">Fixed award status</th></tr></thead><tbody>'+byStatus+'</tbody></table></div></section>'+(example?'<section class="proof"><h2>Try the two roles</h2><p>The worksheet prepares a separate draft. In reviewer practice, inspect what happens after one vote and after two matching votes.</p><p><a href="/organizer">Prepare a draft round</a> · <a href="/review/practice">Try reviewer practice</a></p></section>':'<section class="proof"><h2>Read the proof</h2><p>This preview reads contract state directly. Test-only RCUSD has no value and is not USDC. No payment or wallet connection is requested by this dashboard.</p><dl><dt>Round contract</dt><dd><code>'+h(id)+'</code></dd><dt>Exact asset issuer</dt><dd><code>'+h(asset.issuer)+'</code></dd><dt>Claim cutoff</dt><dd>Ledger '+p.claim_end.toLocaleString('en-US')+'</dd></dl><ul>'+proof+'</ul></section>')+'</main><footer><span>RoundClose</span><span>'+(example?'Fictional practice, no ledger activity':'Read-only private preview')+'</span></footer></body></html>';
}
module.exports={render};
