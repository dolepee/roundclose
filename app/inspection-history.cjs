'use strict';
// Only these closed historical provider observations can appear as examples.
// A public address on its own can never be promoted into a current observation.
const {verifyReport}=require('./operator-state-reconciliation.cjs');
const {format}=require('./product-evidence.cjs');
const archive=Object.freeze({
 approved:Object.freeze({
  round:'CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q',
  ledger:6450534,decision:'Approved',report:'6adf809c27f7034400bc2f76e4346eaef29edad8ac33b6c5e7da0e2bde4e67ba'
 }),
 '3gry':Object.freeze({
  round:'CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY',
  ledger:6490884,decision:'Approved',report:'dbed9cdbe932a6d68e1dfa18591cbc667f2053e9fb90c61326f26478d6cd8a21'
 }),
 timeout:Object.freeze({
  round:'CBDZTTTNPIRMOZMV3SQ4YTCXMCPVC5QKBPMUYIM4LTQL3VAMBVCPITOT',
  ledger:6458528,decision:'Expired',report:'ae01c5de174ca349da8da22070a109f62a79ca619b0a478b97137679c7341382'
 })
});
const num=x=>x.toLocaleString('en-US');
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function checkView(x,address){
 if(!x||x.schema!=='roundclose/read-only-state/v1'||x.network!=='Stellar Testnet'||x.round!==address||
   x.receiptProvenanceVerified!==false||x.maySign!==false||x.maySend!==false||x.mayAdvance!==false||
   !x.reconciliation||!Number.isFinite(Date.parse(x.closedAt)))throw Error('UNVERIFIED_OBSERVATION');
 return verifyReport(x.reconciliation,x);
}
function selectRecording(records,address){
 const key=Object.keys(archive).find(k=>archive[k].round===address);
 if(!key||(key==='3gry'&&!Object.hasOwn(records,key)))return null;
 const policy=archive[key],v=records[key],report=checkView(v,address);
 if(v.ledger!==policy.ledger||!v.closed||!v.funded||v.state!==policy.decision||report.reportSha256!==policy.report)throw Error('ARCHIVE_MISMATCH');
 return v;
}
function currentObservation(v,address,now){
 const report=checkView(v,address);
 const age=now-Date.parse(v.closedAt);
 if(!Number.isSafeInteger(now)||age < -2000||age>35000)throw Error('STALE');
 return report;
}
function recordCard(v,staticPages=false){
 const approved=v.round===archive.approved.round,second=v.round===archive['3gry'].round;
 const summary=second?'One clear award paid 0.4. The approved held award paid 0.3. The unclaimed 0.2 returned to the sponsor.':approved?
   'One clear award paid out 0.6. The approved award paid out 0.2. The unclaimed 0.1 returned to the sponsor.':
   'A clear recipient received 0.6. The unresolved 0.2 and an unclaimed 0.1 returned to the sponsor.';
 const title=second?'3GRY · Approved and closed':approved?'SBR7Q · Approved and closed':'ITOT · Timed out and closed';
 const metrics=[['Funded',v.committedPool],['Paid',v.paid],['Returned',v.refunded],['Remaining',v.remaining]];
 const date=new Date(v.closedAt),day=date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const target=second?'/evidence/3gry/#reports':approved?'/award/#closed-recipients':'/award/#timeout-closed';
 return `<section class="record-card" aria-labelledby="record-title" data-archived-round="${esc(v.round)}">
   <p class="archive-label">Recorded example · Historical state</p>
   <h2 id="record-title" tabindex="-1">${title}</h2>
   <p class="record-unit">Stellar Testnet · Amounts in test XLM</p>
   <dl class="record-values">${metrics.map(([k,x])=>'<div><dt>'+k+'</dt><dd>'+format(x)+'</dd></div>').join('')}</dl>
   <p class="record-split">${summary}</p>
   <p class="record-source"><strong>Ledger ${num(v.ledger)}</strong> · <time datetime="${esc(v.closedAt)}">${day} at ${v.closedAt.slice(11,19)} UTC</time><br>${second?'Retained Stellar Testnet state report with a matching Horizon ledger header; state only, not receipt proof or a current read.':'Archived Gateway state with a matching Horizon ledger header.'}</p>
   <div class="record-links"><a href="${target}">View recipient notices</a><a href="${second?'/evidence/3gry/#transactions':approved?(staticPages?'/evidence/#sbr7q':'/evidence#sbr7q'):'/proof/recorded-timeout'}">See recorded receipts</a></div>
   <details class="record-identity"><summary>Contract and ledger hash</summary><p>Contract</p><code>${esc(v.round)}</code><p>Ledger header</p><code>${esc(v.hash)}</code></details>
  </section>`;
}
function history(records,address,{staticPages=false}={}){
 const view=selectRecording(records,address);
 return view?recordCard(view,staticPages):'';
}
function messageFor(error,hasArchive){
 const unavailable=error?.name==='TypeError'||error?.name==='AbortError'||error?.name==='TimeoutError'||error?.message==='HTTP';
 const why=error?.message==='STALE'?'The provider observation is too old or its clock is inconsistent.':
  unavailable?'Gateway or Horizon could not be reached. The service or browser may be blocking the request.':
  'The contract, accounting or ledger header could not be verified for this address.';
 return 'No current result. '+why+' '+(hasArchive?'The dated example is still available.':'No recorded result is substituted for this address.');
}
module.exports={archive,selectRecording,currentObservation,history,messageFor};
