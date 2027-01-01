'use strict';
// A portable statement is a view of a checked history. Never treat a
// statement, hash search, receipt list or progress export as a new input.
const {createHash}=require('node:crypto');
const {reviewProgress}=require('./organizer-round-progress.cjs');
const {format,receiptUrl}=require('./product-evidence.cjs');
const {branches}=require('./organizer-policy-artifact.cjs');
const {shortened,recordedSteps}=require('./round-deadline.cjs');
const digest=s=>createHash('sha256').update(s).digest('base64');
const ledger=n=>n.toLocaleString('en-US');
const time=t=>{guard(new Date(t).toISOString()===t);return t.slice(0,10)+' · '+t.slice(11,19)+' UTC'};
const label=s=>s.slice(0,4)+'…'+s.slice(-4);
const money=v=>format(v)+' test XLM';
const mask=/^[CG][A-Z2-7]{55}$/;
const pin=/^[a-f0-9]{64}$/;
function guard(ok){if(!ok)throw Error('Statement requires matched original receipts and a separate state report.')}
function id(s){guard(mask.test(s)||pin.test(s));return '<code>'+s+'</code>'}
// Search code and styles are constant across all rounds. No entered field
// or ledger data is interpolated into a script, style, event or URL query.
const client=String.raw`'use strict';
(()=>{
 const el=k=>document.getElementById(k),q=el('hash'),out=el('result');
 let hit=null;
 function reset(){
  if(hit)hit.classList.remove('matched');
  hit=null;out.replaceChildren();q.removeAttribute('aria-invalid');
 }
 function check(){
  reset();
  const key=q.value.trim();
  if(!/^[0-9a-fA-F]{64}$/.test(key)){
   q.setAttribute('aria-invalid','true');
   out.textContent='Use the full 64-character transaction hash. A shortened hash or wallet address cannot identify a transaction.';
   return;
  }
  hit=Array.from(document.querySelectorAll('article')).find(x=>x.querySelector('.hash').textContent===key.toLowerCase());
  if(!hit){
   out.textContent='No match in this statement. The outcome is unknown. Check the original hash and current contract state before acting. Do not resend.';
   return;
  }
  hit.classList.add('matched');
  const href=document.createElement('a');
  href.href='#'+hit.id;href.textContent='Go to the recorded action';
  const heading=document.createElement('strong');
  heading.textContent='Recorded in these files · '+hit.querySelector('h3').textContent;
  out.append(heading,document.createTextNode(hit.querySelector('.impact').textContent+' '+hit.querySelector('time').textContent+'. Do not resend.'),href);
 }
 q.addEventListener('input',reset);
 q.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();check()}});
 el('lookup').addEventListener('click',check);
 el('clear').addEventListener('click',()=>{q.value='';reset();q.focus()});
 window.addEventListener('pagehide',()=>{q.value='';reset()});
 el('finder').hidden=false;
})();`;
const css=`*{box-sizing:border-box}body{margin:0;color:#1c3025;background:#f6f3ea;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{margin:auto;width:min(880px,100% - 36px);padding:24px 0 52px}
h1,h2,h3,p,dl,dd{margin:0}h1{font-size:clamp(1.9rem,5vw,2.8rem);line-height:1.12;letter-spacing:-.035em;margin:18px 0 12px}
h2{font-size:1.28rem;letter-spacing:-.02em;margin:26px 0 6px}h3{font-size:1.04rem}p{margin-top:.36rem}
a{color:#24543c;text-underline-offset:.21em;font-weight:650}button,input{font:inherit;min-height:46px;border:1px solid #386149;border-radius:8px}
button{cursor:pointer;background:#163b2b;color:#fffdf7;padding:8px 16px;font-weight:650}
button+button{background:#fffdf7;color:#163b2b}
button:focus-visible,input:focus-visible,a:focus-visible,article:focus-visible{outline:3px solid #966214;outline-offset:3px}
input{color:inherit;padding:8px;background:#fffdf7;min-width:0;flex:1 1 230px}
header,.controls,.pair{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
header{border-bottom:1px solid #cccebf;padding-bottom:15px}
header strong{font-size:1.25rem;letter-spacing:-.025em}
header span,dt,small,time,.date{font-size:.91rem;color:#4a5c50}time{display:block}
code{display:block;font: .86rem/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;max-width:100%;margin:.2rem 0}
dl{background:#163b2b;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:18px 22px;margin:20px 0 14px;border-radius:12px;gap:16px}
dt{color:#e0ecd9;font-weight:550}dd{font-size:1.6rem;color:#fffdf7;font-weight:660;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#finder{border:1px solid #d6d7c7;background:#fffdf7;border-radius:12px;margin:20px 0;padding:18px}
label{font-size:1.13rem;font-weight:670}.controls{margin-top:12px}
#result:not(:empty){border-top:1px solid #d6d7c7;margin-top:14px;padding-top:12px}
#result strong{display:block;margin-bottom:5px}#result a,article a{display:flex;align-items:center;min-height:44px;width:fit-content}
article,.address{padding:14px 0;break-inside:avoid;border-top:1px solid #d1d5c8;scroll-margin-block:1rem}
article.matched{background:#edf1d9;outline:3px solid #285b41;outline-offset:6px}
.impact{font-weight:590}.aside{color:#43594a;font-size:.94rem}
footer{margin-top:20px;border-top:1px solid #cccebf;font-size:.92rem;color:#43594a}
@media(max-width:620px){dl{grid-template-columns:repeat(2,minmax(0,1fr));padding:14px;gap:12px}dd{font-size:1.35rem}#finder{padding:14px}.controls input{width:100%;flex-basis:100%}.controls button{flex:1 1 auto}code{font-size:.8rem}.pair{gap:4px}}
@media print{body{font-size:10pt;background:white}main{width:100%;padding:0}dl{background:none;border:1px solid;padding:10px}dt,dd{color:inherit}dd{font-size:13pt}#finder,article a,noscript{display:none}article.matched{background:none;outline:none}article,.address{padding:8px 0}h2,h3{break-after:avoid}code{font-size:9pt}h1{font-size:19pt}h2{font-size:13pt}}`;
function render({plan:p,progress:g}){
 const q=g.observation,v=g.receiptStages,n=g.receiptCount;
 const steps=recordedSteps(p,v),late=shortened(p,v),length=steps.length;
 guard(q&&n===v.length&&n>0&&n<=length&&q.round===g.round&&mask.test(q.round)&&Number.isSafeInteger(q.ledger)&&q.closed===(n===length)&&
    g.network==='Stellar Testnet'&&g.offlineOnly&&g.liveStateVerified===false&&g.maySend===false&&
    pin.test(g.progressSha256)&&mask.test(g.round));
 guard(BigInt(q.committedStroops)===BigInt(q.paidStroops)+BigInt(q.refundToSponsorStroops)+BigInt(q.remainingStroops));
 const roles=[p.policy.sponsor,...p.policy.reviewers,...p.policy.recipients];
 const names=['Sponsor','Reviewer A','Reviewer B','Reviewer C','Recipient 1','Recipient 2','Recipient 3'];
 const who=a=>{const i=roles.indexOf(a);guard(i>=0);return names[i]+' · '+a.slice(-4)};
 const action=p.path?steps.map(s=>{
  if(s.method==='claim_base')return 'Clear award for recipient '+(s.index+1);
  if(s.method==='claim_tranche')return 'Rejection bonus for recipient '+(s.index+1);
  if(s.method==='reject')return s.index===0?'First rejection':'Second rejection';
  if(s.method==='close')return s.amountStroops==='0'?'Closed with no transfer':'Unclaimed bonus returned';
  return s.method==='deploy'?'Round created':'Pool funded';
 }):['Round created','Pool funded','Clear award','First approval','Second approval','Held award','Unclaimed balance returned'];
 if(late)action[n-1]='Closed after the claim cutoff';
 const fees=new Map(),seen=new Set();
 const html=v.map((s,i)=>{
  guard(new Date(s.closedAtUtc).toISOString()===s.closedAtUtc&&i===s.ordinal&&!seen.has(s.txHash)&&s.ledger<=q.ledger&&steps[i].feePayer===s.source);
  seen.add(s.txHash);fees.set(s.source,(fees.get(s.source)||0n)+BigInt(s.feeChargedStroops));
  let impact;
  if(i===0)impact='The contract was created. No pool transfer.';
  if(i===1)impact=money(s.amountStroops)+' from the sponsor to this contract.';
  if(s.method==='claim_base'||s.method==='claim_tranche')impact=money(s.amountStroops)+' from the pool to '+who(s.destination)+'.';
  if(s.method==='approve'||s.method==='reject')impact=who(s.source)+' voted to '+s.method+'. No transfer.';
  if(s.method==='close'){
   if(s.amountStroops==='0')impact='All eligible amounts had been claimed. No transfer.';
   else impact=money(s.amountStroops)+' back to '+who(s.destination)+'. '+
    (late?'The unclaimed balance returned to the fixed sponsor.':
     p.path?'The first recipient’s unclaimed bonus returned to the sponsor.':'Recipient 3 received zero.');
  }
  guard(impact);
  return '<article id="step-'+(i+1)+'" tabindex="-1"><h3>'+(i+1)+'. '+action[i]+'</h3>'+
   '<p class="impact">'+impact+'</p><time datetime="'+s.closedAtUtc+'">Ledger '+ledger(s.ledger)+' · '+time(s.closedAtUtc)+'</time>'+
   '<p>Fee payer '+who(s.source)+' · '+money(s.feeChargedStroops)+'</p><code class="hash">'+s.txHash+'</code>'+
   '<a href="'+receiptUrl(s.txHash)+'" rel="noreferrer noopener" target="_blank" aria-label="Open Testnet record for '+action[i]+' in a new tab">Open Testnet record ↗</a></article>';
 }).join('');
 guard(String([...fees.values()].reduce((t,x)=>t+x,0n))===g.reportedFeesStroops);
 const metric=(k,v)=>'<div><dt>'+k+'</dt><dd>'+format(v)+'</dd></div>';
 const summary=metric('Funded',q.committedStroops)+metric('Paid out',q.paidStroops)+metric('To sponsor',q.refundToSponsorStroops)+metric('Remaining',q.remainingStroops);
 const rejected=q.decision==='Rejected';
 const allocations=rejected?branches(p.policy).rows:null;
 const rows=q.recipients.map((r,i)=>{
  const entitlement=rejected?allocations[i].rejection:p.policy.baseline[i];
  guard(r.index===i&&r.address===p.policy.recipients[i]&&BigInt(r.paidStroops)+BigInt(r.refundAttributionStroops)+BigInt(r.remainingStroops)===(q.funded?BigInt(entitlement):0n));
  const allocation=rejected?(i===1?'<p>The held award was rejected. It was split between the two clear awards.</p>':
   '<p>Clear amount '+money(p.policy.baseline[i])+' · allocated bonus '+money(allocations[i].rejectionBonus)+'</p>'):'';
  const status=r.refundAttributionStroops!=='0'?' · '+money(r.refundAttributionStroops)+' returned to the sponsor':
    r.remainingStroops!=='0'?' · '+money(r.remainingStroops)+' still in the pool':'';
  return '<div class="address"><strong>'+who(r.address)+(i===1?' · Held award':' · Clear award')+'</strong>'+allocation+'<p>'+money(r.paidStroops)+' paid to this recipient'+status+'</p>'+id(r.address)+'</div>';
 }).join('');
 const accounts=[...fees.entries()].map(([a,sum])=>'<div class="address"><div class="pair"><strong>'+who(a)+'</strong><span>'+money(String(sum))+'</span></div>'+id(a)+'</div>').join('');
 const later=n>2?'<p>Fees after funding · '+money(String(v.slice(2).reduce((sum,row)=>sum+BigInt(row.feeChargedStroops),0n)))+' across '+(n-2)+(n===3?' action.':' actions.')+'</p>':'';
 const headline=q.closed?'Closed in these records':rejected?'Held award rejected':n===6?'Two awards paid':n>1?'Pool funded':'Round created';
 const note=q.closed?(q.refundToSponsorStroops==='0'?'The closing receipt and saved state show no refund. All eligible awards were paid.':
  'The closing receipt and saved state agree on the sponsor refund.'):
  n===length-1?(q.remainingStroops==='0'?'All eligible amounts were paid. The close has not been recorded.':
   'No closing receipt is included. After ledger '+ledger(p.claimThrough)+', the sponsor can receive the remaining amount only if it is still unclaimed.'):
  n===1?'No funding receipt is included.':'The statement covers the recorded actions below. Later activity may exist.';
 const csp="default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; script-src 'sha256-"+digest(client)+"'; style-src 'sha256-"+digest(css)+"'";
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'">'+
  '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>RoundClose · '+label(g.round)+' · Ledger '+ledger(q.ledger)+'</title>'+
  '<style>'+css+'</style></head><body><main><header><strong>RoundClose</strong><span>Stellar Testnet · Saved statement</span></header>'+
  '<h1>'+headline+'</h1><p>'+note+'</p>'+
  (late?'<p>The round closed before all planned actions took place. '+
    (q.decision==='Expired'?'The held award expired without two matching votes.':
     'The decision was '+q.decision+'. Only completed claims count as payments.')+'</p>':'')+
  '<p class="date">Observation at ledger '+ledger(q.ledger)+' · '+time(q.closedAt)+'</p>'+
  '<dl aria-label="Amounts in test XLM">'+summary+'</dl><p>Amounts in test XLM. Fees are separate.</p>'+
  '<p class="aside">Contract</p>'+id(g.round)+
  '<section id="finder" hidden><label for="hash">Did my transaction appear here?</label>'+
  '<p id="hint" class="aside">Paste the full transaction hash from your review page. This searches only this file.</p>'+
  '<div class="controls"><input id="hash" autocomplete="off" spellcheck="false" autocapitalize="off" aria-describedby="hint" placeholder="64-character hash" maxlength="130"><button id="lookup" type="button">Check hash</button><button id="clear" type="button">Clear</button></div>'+
  '<div id="result" role="status" aria-live="polite" aria-atomic="true"></div></section><noscript><p>Use your browser’s Find command with a full transaction hash. A missing hash leaves the outcome unknown. Do not resend.</p></noscript>'+
  '<h2>Awards by recipient</h2>'+rows+'<h2>Fees by account</h2><p>'+money(g.reportedFeesStroops)+' in reported network fees. A fee payer can release an award to a different account.</p>'+later+accounts+
  '<h2>Recorded actions · '+n+(late?'':' of '+length)+'</h2><p class="aside">Receipt links open Horizon in a new tab and need an internet connection. Testnet records may expire.</p>'+html+
  '<footer><p>This statement summarizes the supplied receipts and state report. It cannot verify ledger inclusion, current eligibility or control of any account. Check the original hash and current contract state independently before acting.</p>'+
  '<p>Progress record digest (SHA-256)</p>'+id(g.progressSha256)+'<p>State report digest (SHA-256)</p>'+id(q.stateReportSha256)+'</footer></main><script>'+client+'<'+ '/script></body></html>\n';
}
function readStatement(inputs,history=null){
 const result=reviewProgress(inputs,history);
 return Object.freeze({...result,statement:history===null?null:render(result)});
}
module.exports=Object.freeze({readStatement});
