'use strict';
const {exportPracticeManifest,accounting,has,count}=require('./product-model.cjs');
const {format,receiptUrl}=require('./product-evidence.cjs');
const {formatComparisonAmount,formatComparisonPracticeUnits}=require('./policy-comparison.cjs');
const h=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const n=x=>Number(x).toLocaleString('en-US');
const money=x=>format(x);
const logo='<svg viewBox="0 0 44 44" width="36" height="36" aria-hidden="true"><rect width="44" height="44" rx="12" fill="#163b2b"/><path d="M12 12h15a7 7 0 0 1 0 14h-3l7 7h-7l-7-7v7h-5V12m5 5v4h10a2 2 0 0 0 0-4Z" fill="#f5f3dd"/><circle cx="31" cy="32" r="4" fill="#dfdd7a"/></svg>';
const icon=(kind)=>({
 clear:'<path d="m5 12 4 4 10-10"/>',
 lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
 ledger:'<path d="M5 5h14v14H5zM8 9h8M8 13h8M8 17h5"/>'
}[kind]||'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>');
const svg=k=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icon(k)+'</svg>';
const nav=[['/workspace','Workspace'],['/evidence','Evidence'],['/guide','Guide']];
function inspectorNav(html,active=false,staticPath=false){const marker='<a href="/guide"';if(html.split(marker).length!==2)throw Error('NAV');return html.replace(marker,'<a href="/inspect'+(staticPath?'/':'')+'"'+(active?' aria-current="page"':'')+'>Inspect live round</a>'+marker);}
function shell(route,title,body){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="RoundClose separates uncontested grant awards from a disputed tranche on Stellar."><title>'+h(title)+' | RoundClose</title><link rel="stylesheet" href="/product.css"><link rel="icon" type="image/svg+xml" href="/favicon.svg"></head><body><a class="skip" href="#main">Skip to content</a><header class="header"><div class="frame top"><a class="brand" href="/" aria-label="RoundClose home">'+logo+'<span>RoundClose<span class="brand-small">Grant operations</span></span></a><span class="env"><span></span>Private preview</span><nav aria-label="Main navigation">'+nav.map(([link,label])=>'<a href="'+link+'"'+(route===link?' aria-current="page"':'')+'>'+label+'</a>').join('')+'</nav></div></header><main id="main" class="frame route-'+(route==='/'?'home':route.slice(1))+'">'+body+'</main><footer class="frame footer"><span>RoundClose · Stellar Testnet project</span><span>Local practice is not a transaction. Proof is recorded evidence.</span><a href="/">Home</a></footer></body></html>';
}
const btn=(href,label,cls='primary')=>'<a class="button '+cls+'" href="'+href+'">'+label+'</a>';
function home(e,walletFixture=false,{staticPages=false,inspector=true}={}){
 const r=e.sbr7q, t=e.timing, [,,clear,a,b,held]=r.receipts;
 const evidence=staticPages?'/evidence/':'/evidence';
 const inspect=staticPages?'/inspect/':'/inspect';
 const work=staticPages?'/workspace/':'/workspace';
 const records=inspector?'/award/#closed-recipients':evidence+'#sbr7q';
 const firstSeconds=(Date.parse(t.times[a.stage])-Date.parse(t.times[clear.stage]))/1000;
 const firstInterval=Math.floor(firstSeconds/60)+'m '+String(firstSeconds%60).padStart(2,'0')+'s';
 const moment=(event,description)=>{
  const iso=t.times[event.stage];
  return `<li><a href="${evidence}#receipt-${h(event.stage)}"><span class="event-copy"><strong>${h(description)}</strong><small>Ledger ${n(event.ledger)}</small></span><time datetime="${iso}">${iso.slice(11,19)}</time><span aria-hidden="true">↗</span></a></li>`;
 };
 const story=`<section class="payment-story" aria-labelledby="payment-story-title">
   <h2 id="payment-story-title">Payment and vote order</h2>
   <p class="story-lead">One clear award of ${money(clear.amountStroops)} test XLM was paid before either reviewer voted. The pool held ${money(r.state.funded)} test XLM.</p>
   <div class="story-date"><span>SBR7Q · Stellar Testnet</span><time datetime="2026-12-25">25 Dec 2026 · UTC</time></div>
   <ol aria-label="Payment and reviewer votes in ledger order">
     ${moment(clear,'Clear award paid')}${moment(a,'Reviewer A approved')}${moment(b,'Reviewer B approved')}
   </ol>
   <p class="story-interval">The payment came <strong>${firstInterval}</strong> before Reviewer A’s vote and <strong>${t.elapsed}</strong> (${n(t.ledgerGap)} ledgers) before Reviewer B’s vote. This interval describes one round.</p>
  </section>`;
 return shell('/','Grant payouts under review',`
  <section class="hero payout-hero" aria-labelledby="hero-title">
   <div class="purpose">
    <p class="eyebrow">Grant payouts · Stellar Testnet</p>
    <h1 id="hero-title">Cap each award. <em>Lock the refund address.</em></h1>
    <p class="lead">Before funding, grant committees set how to split a rejected award. Other recipients can claim bonuses up to the cap. At close, unclaimed funds go only to the original sponsor.</p>
    <div class="actions">
     ${staticPages?btn('/round/','Run a Testnet round'):''}
     ${btn(work,walletFixture?'Try practice':'Try a practice round',staticPages?'secondary':'primary')}
     ${staticPages?btn('/evidence/jdbs/#cap','See the capped split','secondary'):inspector?btn(inspect,'Inspect a round','secondary'):btn(evidence,'Inspect Testnet receipts','secondary')}
     ${walletFixture?btn('/native-action','Open native wallet QA','secondary'):''}
    </div>
    <div class="role-shortcuts${staticPages?' with-role-check':''}" role="group" aria-label="Go directly to your role">
     ${staticPages?'<a href="/policy/">Check my role</a>':''}
     <a href="${work}#sponsor" aria-label="Sponsor setup to organize a practice round">Sponsor setup</a>
     ${staticPages?'<a href="/workspace/#policy-comparison" aria-label="Compare award caps before funding in practice">Compare award caps</a>':''}
     <a href="${work}#reviewers" aria-label="${staticPages?'Reviewer practice votes':'Reviewer votes in a practice round'}">${staticPages?'Reviewer practice':'Reviewer votes'}</a>
     <a href="${records}">${staticPages&&inspector?'Recipient history':'Recipient '+(inspector?'notices':'receipts')}</a>
    </div>
    <p class="subtle">${staticPages?'No wallet for practice or recorded evidence. Run a three-recipient approval or rejection round with Varial and native test XLM.':'No sign-in or wallet. Practice uses local data. No funds move.'}</p>
   </div>
   ${story}
  </section>
  <section class="round-outcome" aria-labelledby="outcome-title">
   <div><h2 id="outcome-title">${staticPages?'How the earlier SBR7Q round closed':'How the round closed'}</h2>
    <p>The held recipient received ${money(held.amountStroops)} test XLM after both approvals. A separate ${money(r.state.refunded)} test XLM clear award went unclaimed and returned to the sponsor.</p>
    ${staticPages?'<p><a href="/evidence/o3e3/">Split vote · O3E3</a> · <a href="/evidence/jdbs/">Rejection · JDBS</a> · <a href="/evidence/sbwd/">Approval · SBWD</a></p>':''}
   </div>
   <dl class="outcome-totals" aria-label="${money(r.state.paid)} test XLM paid across clear and held awards. All totals in test XLM.">
    <div><dt>Paid</dt><dd>${money(r.state.paid)}</dd></div>
    <div><dt>Returned</dt><dd>${money(r.state.refunded)}</dd></div>
    <div><dt>Remaining</dt><dd>${money(r.state.remaining)}</dd></div>
   </dl>
   <a class="button secondary" href="${evidence}">Inspect Testnet receipts</a>
  </section>
  <section class="intro-block user-workflow" aria-labelledby="workflow-title">
   <div>
    <p class="eyebrow">Use your own inputs</p><h2 id="workflow-title">Start with your role</h2>
    <p>${staticPages?'Have a round file from your team? <a href="/round/">Run or continue the Testnet round</a> as the named fee payer. Have only a policy? Choose <strong>Check my role</strong> above. The other role links below are practice or historical evidence, not wallet actions.':'Try all three roles in one practice round. '+(inspector?'To check an existing round, use its public contract address for a read-only inspection.':'Use the recorded receipts to follow a completed round.')}</p>
   </div>
   <ul class="role-paths">
    <li><a href="${work}#sponsor"><strong>Organizers and sponsors</strong><span>Enter 2–16 awards, choose one to hold and test a cap. Save your validated practice plan.</span></a></li>
    <li><a href="${work}#reviewers"><strong>Reviewers</strong><span>Fund a practice pool, then try two matching votes or a split decision.</span></a></li>
    <li><a href="${records}"><strong>Recipients</strong><span>Find an individual notice or payment receipt in the recorded round.</span></a></li>
   </ul>
  </section>
  <section class="round-rules" aria-labelledby="rules-title">
   <div class="rules-heading">
    <p class="eyebrow">How the contract works</p><h2 id="rules-title">One pool, fixed destinations</h2>
    <p>A sponsor funds one Soroban contract in a single transfer of native XLM through the Stellar Asset Contract (SAC). The contract fixes recipients, amounts, a per-recipient cap and both ledger cutoffs.</p>
   </div>
   <div class="rule-list">
    <details><summary>Why use a pool instead of separate escrows?</summary>
     <p>Separate escrows can pay early too. Coordinating them can reproduce this policy. Here one contract separates clear claims from the disputed amount and sets the rejection split before funding.</p>
     <p>Approval unlocks a separate claim for the held recipient. Rejection divides that award among the other recipients in proportion to their original awards, up to the cap. After filling capped awards, the largest fractional remainders get the leftover stroops. The original row order breaks ties. The reviewers cannot redirect funds.</p>
    </details>
    <details><summary>Who decides and who can submit a claim?</summary>
     <p>Two of three designated reviewers must approve for the held recipient to collect. Everyone else can collect their fixed award through the claim cutoff. Anyone able to submit a valid fee-paying transaction can relay an eligible claim. Only the fixed recipient receives it.</p>
     <p>In this Testnet round the operator controlled the reviewer accounts. Reviewer A relayed both claims and the close. The contract requires no dedicated trusted relay, external oracle or custodial backend.</p>
    </details>
    <details><summary>What happens if a deadline passes?</summary>
     <p>The Stellar ledger sequence is the clock. Voting and claims each include their cutoff ledger. The contract never wakes itself. Anyone can submit a valid transaction and cover the network fee for either call on a funded, open round.</p>
     <p><strong>After the decision cutoff</strong> · <code>expire_dispute</code> works only while the decision is pending. It returns just the held amount to the fixed sponsor. Clear claims remain eligible through the claim cutoff.</p>
     <p><strong>After the claim cutoff</strong> · <code>close</code> returns the committed pool minus payments and earlier refunds to the same sponsor. It also resolves a pending timeout. Unrelated deposits stay outside that calculation.</p>
    </details>
   </div>
  </section>
  <div class="archive-links"><p>Explore the separate native XLM timeout and the historical issued-test RCUSD rejection. The rejection example uses a different asset.</p><div class="archive-tool-links"><a href="${evidence}">All recorded evidence →</a>${staticPages?'<a href="/compare/">Compare two saved reports →</a>':''}</div></div>`);
}
function action(csrf,act,label,opts={}){
 const {i,disabled=false,secondary=false,context='',description=''}=opts;
 const name=context?' aria-label="'+h(label+' '+context)+'"':'';
 const help=description?' aria-describedby="'+h(description)+'"':'';
 return '<form method="post" action="/workspace" class="inline-action"><input type="hidden" name="csrf" value="'+h(csrf)+'"><input type="hidden" name="action" value="'+h(act)+'">'+(i===undefined?'':'<input type="hidden" name="index" value="'+i+'">')+'<button type="submit" class="button '+(secondary?'secondary':'primary')+'"'+name+help+(disabled?' disabled':'')+'>'+h(label)+'</button></form>';
}
function draftFields(f,csrf){
 const local=csrf==='browser-local-no-token';
 // Only the canonical CSV has a name. Hidden controls become available after
 // the browser editor attaches. The local server still accepts the raw form.
 const roster=`<fieldset id="roster"><legend>Roster / 2–16 awards</legend>
 <p id="roster-help" class="subtle">Use fictional names and distinct public G addresses. Never paste keys or recovery phrases. Hold one award for review and keep the others clear. Amounts can have up to seven decimal places. Keep room under the cap for redistribution.</p>
 ${local?`<div id="roster-editor" hidden>
 <div class="roster-tools"><strong id="roster-count" role="status"></strong><button type="button" class="button secondary" id="csv-open" aria-controls="roster-source" aria-expanded="false">Import CSV</button></div>
 <div id="roster-rows"></div>
 <div class="roster-tools"><button type="button" class="button secondary" id="roster-add" aria-describedby="roster-limits">Add recipient</button><small id="roster-limits">Keep 2–16 awards in payout order.</small></div></div>`:''}
 <div id="roster-source"><p class="subtle" id="csv-help">Keep the header <code>name,address,amount,lane</code>. Use one row per recipient. Enter <code>hold</code> once and <code>clear</code> for every other row. Put names containing commas in double quotes.</p>
 <label for="roster-csv">Grant roster CSV</label><textarea id="roster-csv" name="csv" rows="7" maxlength="8192" spellcheck="false" aria-describedby="roster-help csv-help" required>${h(f.csv)}</textarea>
 ${local?`<div id="csv-actions" hidden>
 <p class="subtle">Preview checks the entire draft. Applying the CSV replaces the current rows. Validate the draft separately to use it.</p>
 <div id="csv-preview" role="status"></div><p id="csv-error" class="feedback bad" role="alert" tabindex="-1" hidden></p>
 <div class="right-actions"><button type="button" class="button secondary" id="csv-cancel">Cancel import</button><button type="button" class="button secondary" id="csv-preview-button">Preview CSV</button><button type="button" class="button primary" id="csv-apply" aria-describedby="csv-preview" disabled>Apply CSV</button></div></div>`:''}</div></fieldset>`;
 const controls=local?'<p id="draft-error" class="feedback bad" role="alert" tabindex="-1" hidden></p><button id="revert-draft" class="button secondary" type="button" hidden>Revert to validated draft</button>':'';

 const input=(k,label,opts='')=>'<label>'+h(label)+'<input name="'+k+'" required value="'+h(f[k])+'" '+opts+'></label>';
 const publicAddress=(k,label)=>input(k,label,'maxlength="56" spellcheck="false" autocapitalize="off"');
 return '<form class="draft-form" method="post" action="/workspace" autocomplete="off"><input type="hidden" name="csrf" value="'+h(csrf)+'"><input type="hidden" name="action" value="plan-custom"><div class="draft-grid">'+input('title','Round title','maxlength="80"')+input('cap','Maximum award per recipient','inputmode="decimal" maxlength="21"')+'</div>'+roster+'<details class="practice-detail"><summary>Role addresses, asset and ledger cutoffs</summary><p class="subtle">Use separate public G addresses for the sponsor and reviewers. Never fund these fictional examples. Review ends after the decision cutoff. After the claim cutoff, a fee-paying caller can close the round. The remaining committed amount goes back to the sponsor. All ledger numbers here are for practice. A real deployment requires claim cutoff minus actual planning ledger plus 120,960 ledgers to fit the network maximum Soroban TTL; current chain ledger, maximum TTL, asset validity and recipient trustlines are not verified.</p><div class="draft-grid addresses">'+publicAddress('sponsor','Sponsor')+publicAddress('reviewer1','Reviewer A')+publicAddress('reviewer2','Reviewer B')+publicAddress('reviewer3','Reviewer C')+publicAddress('asset','Asset C address (practice identifier)')+'</div><div class="draft-grid ledgers">'+input('now','Planning ledger','maxlength="10" inputmode="numeric"')+input('decision','Decision cutoff','maxlength="10" inputmode="numeric"')+input('claim','Claim cutoff','maxlength="10" inputmode="numeric"')+'</div></details><p id="draft-dirty" class="feedback" role="status" tabindex="-1" hidden>Unvalidated edits. Fund is disabled until you validate the draft or revert your edits. Totals still show the last validated plan.</p>'+controls+'<div class="right-actions"><button class="button secondary" type="submit">Validate and update draft</button></div></form>';
}
function roundAdvice(m){
 const p=m.policy;
 if(p.asset!==require('./organizer-policy-artifact.cjs').NATIVE||p.recipients.length!==3||p.dispute!==1||
    new Set([p.sponsor,...p.reviewers,...p.recipients]).size!==7)return '';
 const i=[0,2].find(j=>BigInt(m.bonuses[j])===0n);
 if(i===undefined)return '';
 const other=2-i;
 return '<p class="subtle" id="review-fit"><strong>One bonus on rejection.</strong> Recipient '+(i+1)+
  ' has no extra claim. Recipient '+(other+1)+' can claim the full rejected amount. Choose Committee review to follow this outcome. Fixed rejection and ordered Independent review require two positive bonuses. Check accounts and deadlines separately.</p>';
}
function manifestDesk(m,csrf,browserLocal){
 const saved=JSON.stringify(exportPracticeManifest(m),null,2);
 const reopen=m.state.funded?'<p class="subtle">The current practice policy is locked. Start over before importing another plan.</p>':'<form class="draft-form" method="post" action="/workspace" autocomplete="off"><input type="hidden" name="csrf" value="'+h(csrf)+'"><input type="hidden" name="action" value="import-manifest"><label for="manifest-import">Paste a saved practice manifest</label><textarea id="manifest-import" name="manifest" rows="5" maxlength="33792" spellcheck="false" required></textarea><button class="button secondary" type="submit">Validate and reopen</button></form>';
 if(browserLocal)return `<details class="practice-detail manifest-desk">
  <summary>Save or reopen a practice plan</summary>
  <div id="plan-share">
   <p id="plan-instructions">Save the validated plan, then open <strong>Check my role</strong> in a new tab and choose <strong>Open JSON file</strong>.</p>
   <div class="actions">
    <button type="button" class="button primary" id="manifest-save" aria-describedby="plan-privacy">Download plan JSON</button>
    <a class="button secondary" href="/policy/#open-plan" target="_blank" rel="noopener noreferrer" aria-describedby="plan-instructions">Check my role <span aria-hidden="true">↗</span></a>
   </div>
   ${roundAdvice(m)}<p id="round-file-link">Validated your own native test XLM plan with three recipients and the second held? <a href="/round/" target="_blank" rel="noopener noreferrer">Open your plan or continue a round <span aria-hidden="true">↗</span></a></p>
   <p class="subtle" id="plan-privacy">This file includes roster names, public addresses and terms. It excludes practice actions. To share terms without names, download the intended policy from Check my role.</p>
   <p id="manifest-status" role="status"></p>
   <details><summary>Copy plan JSON instead</summary>
    <label for="manifest-export">Validated draft JSON</label><textarea id="manifest-export" readonly rows="6" spellcheck="false">${h(saved)}</textarea>
   </details>
  </div>
  <p id="plan-pending" role="status" hidden>Validate or revert your edits before saving. To reopen a pasted plan, choose Validate and reopen.</p>
  ${reopen}
 </details>`;
 return '<details class="practice-detail manifest-desk"><summary>Save or reopen a practice plan</summary><p class="subtle">Copy this validated plan into a local file. It contains public roster labels and terms only, never a private key, signed envelope, receipt, current state, or previous action history. Draft and policy checksums detect edits; neither proves identity or consent. Only share with intended recipients.</p><label for="manifest-export">Validated draft JSON (copy to save)</label><textarea id="manifest-export" readonly rows="6" spellcheck="false">'+h(saved)+'</textarea>'+reopen+'</details>';
}
// This desk is browser-local and only appears for an unfunded draft. An
// alternative comparison must not become a second policy or a saved plan.
function comparisonDesk(m){
 const unit=formatComparisonAmount(0n,m.policy.asset).endsWith(' test XLM')?'test XLM':'practice units';
 return `<section id="policy-comparison" tabindex="-1" class="cap-comparison" aria-labelledby="comparison-title">
  <p class="eyebrow">Before funding · policy preview</p>
  <h3 id="comparison-title">Compare caps before funding</h3>
  <p>Compare your validated cap with one alternative. The roster, clear awards, held award, roles and cutoffs stay exactly the same.</p>
  <p class="subtle">Validated cap: <strong>${h(m.fields.cap)} ${h(unit)}</strong>. Enter the same planning units. To change the real draft, edit and validate the original policy separately.</p>
  <form id="comparison-form" autocomplete="off" novalidate>
   <label for="comparison-cap">Alternative maximum award</label>
   <div class="comparison-input"><input type="text" id="comparison-cap" inputmode="decimal" maxlength="21" spellcheck="false" aria-describedby="comparison-help"><button class="button secondary" id="comparison-preview" type="submit">Compare caps</button></div>
   <p id="comparison-help" class="subtle">Positive amount, up to seven decimal places. Preview only; no funds move.</p>
  </form>
  <p id="comparison-blocked" class="feedback" role="status" hidden>Validate or revert the draft and finish any import before comparing caps.</p>
  <p id="comparison-error" class="feedback bad" role="alert" tabindex="-1" hidden></p>
  <details class="comparison-example">
   <summary>Try a published-round illustration</summary>
   <p class="subtle">The <a href="https://forum.giveth.io/t/stellar-community-launch-qf-round-results-wrap-up-august-19-september-2-2025/2095" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">2025 Giveth Stellar Community Launch matching round</a> published a 10% cap. The example uses its 16 positive original awards scaled 1:1,000 to 50 fictional practice units, with slot 13 held. Compare 5 (10%) with 5.5 (hypothetical 11%). No original participant identities or funds; this is not a new Testnet receipt.</p>
   <p class="subtle">Loading the illustration replaces this validated practice draft. Save your own plan first if you need it.</p>
   <button type="button" class="button secondary" id="comparison-load-giveth">Load 2025 Giveth illustration</button>
  </details>
  <div id="comparison-results" hidden></div>
 </section>`;
}
function comparisonResults(c,asset){
 const native=formatComparisonAmount(0n,asset).endsWith(' test XLM');
 const amount=(value,signed=false)=>{
  const sign=signed&&value>0n?'+':'';
  const displayed=native?formatComparisonAmount(value,asset):formatComparisonPracticeUnits(value)+' practice units';
  return '<span class="comparison-amount">'+h(sign+displayed)+'</span><small class="comparison-raw">'+h(sign+value.toString()+' '+(native?'stroops':'base units'))+'</small>';
 };
 const inline=value=>h(native?formatComparisonAmount(value,asset):formatComparisonPracticeUnits(value)+' practice units');
 const same=c.rows.length-c.gainers-c.losers;
 const capCards=[['Original cap',c.originalCap],['Alternative cap',c.alternativeCap],['Clear awards available after funding, before any vote',c.clearAvailable],['One held award',c.held]].map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+amount(value)+'</dd></div>').join('');
 const stat=(label,body)=>'<div><dt>'+label+'</dt><dd>'+body+'</dd></div>';
 const rowId=row=>'comparison-recipient-'+row.index;
 const shortDelta=value=>(value>0n?'+':'')+formatComparisonPracticeUnits(value);
 const changeGroup=(label,rows)=>'<div class="comparison-change-group"><h5>'+label+' ('+rows.length+')</h5>'+(rows.length?'<ul>'+rows.map(row=>'<li><a href="#'+rowId(row)+'" aria-label="'+h((row.index+1)+'. '+row.name+', '+shortDelta(row.delta)+' '+(native?'test XLM':'practice units')+', see recipient detail')+'"><span>'+h((row.index+1)+'. '+row.name)+'</span><strong>'+h(shortDelta(row.delta))+'</strong></a></li>').join('')+'</ul>':'<p class="subtle">None</p>')+'</div>';
 const changeIndex=c.gainers+c.losers?'<section id="comparison-change-index" aria-labelledby="comparison-change-index-title"><h4 id="comparison-change-index-title">Who gains or loses on rejection?</h4><p class="subtle">Signed bonus changes in '+(native?'test XLM':'practice units')+'. Choose any row for both exact totals and base units.</p><div class="comparison-change-groups">'+changeGroup('Higher bonus',c.rows.filter(row=>row.delta>0n))+changeGroup('Lower bonus',c.rows.filter(row=>row.delta<0n))+'</div></section>':'<p class="comparison-no-change">No rejection bonus changes; every recipient stays the same.</p>';
 const rows=c.rows.map(row=>{
  const change=row.delta>0n?'higher':row.delta<0n?'lower':'same';
  const side=(caption,eligible,bonus,room)=>'<div class="comparison-side"><h5>'+caption+'</h5><dl>'+stat('Total eligible',amount(eligible))+stat('Separate rejection bonus',amount(bonus))+(!row.held?stat('Room left under cap',amount(room)):'')+'</dl></div>';
  return '<li class="comparison-row" id="'+rowId(row)+'" tabindex="-1" data-comparison-row="'+row.index+'"><div class="comparison-row-head"><div><h4>'+h((row.index+1)+'. '+row.name)+'</h4><p class="subtle">'+(row.held?'Held principal':'Clear principal (unchanged)')+': '+amount(row.principal)+'</p></div><span class="comparison-change '+change+'">'+(change==='higher'?'Higher bonus':change==='lower'?'Lower bonus':'Same bonus')+'</span></div><div class="comparison-sides">'+side('Original cap',row.originalEligible,row.originalBonus,row.originalHeadroom)+side('Alternative cap',row.alternativeEligible,row.alternativeBonus,row.alternativeHeadroom)+'</div><p class="comparison-delta"><strong>Change in eligible amount:</strong> '+amount(row.delta,true)+'</p>'+(row.held?'<p class="subtle">Held recipient gets no claim on rejection under either cap; the held award is redistributed.</p>':'')+'</li>';
 }).join('');
 return `<div class="comparison-results-head">
  <h4 id="comparison-result-title" tabindex="-1">Cap comparison ready</h4>
  <p id="comparison-summary" role="status"><strong>Your validated plan is unchanged.</strong> If reviewers reject the held award, ${c.gainers+c.losers} rejection bonuses change: ${c.gainers} higher, ${c.losers} lower, ${same} unchanged out of ${c.rows.length} awards.</p>
  <p class="subtle">${native?'Native test XLM denomination, hypothetical practice only.':'Asset precision unverified. Here one practice unit means 10,000,000 base units on the planner’s input scale, not a verified token denomination.'} All results show exact amounts. No payment or network action occurred.</p>
 </div>
 <dl class="comparison-summary-grid">${capCards}</dl>
 <p class="comparison-impact"><strong>${inline(c.moved)}</strong> of rejection bonuses shift between recipients (approximately ${h(c.movedHeldPercent)}% of the held amount, not of the pool). The total pool remains <strong>${inline(c.pool)}</strong> under both caps.</p>
 ${changeIndex}
 <section id="comparison-branches" aria-labelledby="comparison-branches-title">
  <h4 id="comparison-branches-title">What happens under either cap?</h4>
  <dl class="comparison-branches">
   <div><dt>Before any vote</dt><dd>After funding, clear recipients can claim ${inline(c.clearAvailable)} in total. The held award is not yet claimable.</dd></div>
   <div><dt>Two approvals</dt><dd>The matching votes transfer ${inline(c.voteTransfer)}. A separate fee-paying claim can then pay ${inline(c.approval.heldEligible)} to the fixed held recipient. Total eligible: ${inline(c.approval.totalEligible)} if every valid claim is made.</dd></div>
   <div><dt>Two rejections</dt><dd>The matching votes transfer ${inline(c.voteTransfer)}. The held recipient gets zero. Clear recipients keep their original claim rights and may separately claim their rejection bonuses. Total eligible under either cap: ${inline(c.rejection.totalEligible)} if every valid claim is made.</dd></div>
   <div><dt>No decision by cutoff</dt><dd>After the decision cutoff, a fee-paying caller can invoke expiry to return the unresolved ${inline(c.timeout.sponsorHeldRefund)} to the fixed sponsor. Clear claims for ${inline(c.timeout.totalEligible)} remain eligible through the claim cutoff.</dd></div>
   <div><dt>After claim cutoff</dt><dd>A separate close returns any remaining unclaimed committed amount to the sponsor, including the held amount if still unresolved. No payment or refund is automatic.</dd></div>
  </dl>
 </section>
 <section aria-labelledby="comparison-rows-title">
  <h4 id="comparison-rows-title">Recipient outcomes if reviewers reject</h4>
  <p class="subtle">Compare the original and alternative rights, not actual payments. Higher or lower refers only to the separate bonus; clear principal never changes.</p>
  <ol id="comparison-rows" class="comparison-rows">${rows}</ol>
 </section>`;
}
function ledgerBar(a){
 const total=a.total,values=[a.paid,a.refunded,a.total-a.paid-a.refunded],colors=['#477c53','#c5a660','#e5e5d3'];
 let start=0n;
 const widths=values.map((x,i)=>{let width=i===2?600n-start:x*600n/total;let r='<rect x="'+start+'" y="0" width="'+width+'" height="18" fill="'+colors[i]+'"/>';start+=width;return r});
 return '<svg viewBox="0 0 600 18" class="accounting-bar" preserveAspectRatio="none" role="img" aria-label="'+h(money(a.paid))+' paid; '+h(money(a.refunded))+' returned; '+h(money(a.total-a.paid-a.refunded))+' remaining planned or escrowed">'+widths.join('')+'</svg>';
}
function workspace(m,csrf,message='',failure=false){
 const browserLocal=csrf==='browser-local-no-token';
 const a=accounting(m),s=m.state,p=m.policy; const ready=a.claimable,decisionOpen=m.ledger<=p.decision_end, closed=s.closed,available=s.funded&&!closed;
 const pill=(t,cl='')=>'<span class="badge '+cl+'">'+h(t)+'</span>';
 const status=!s.funded?'Draft only':closed?'Closed':a.pending?decisionOpen?'Under review':'Decision cutoff passed':a.status;
 const directions=!s.funded?'Use the sample or add your own 2–16 recipients. Try each role without moving funds.':
  closed?'The practice round is closed. Review the amounts collected and returned below.':
  m.ledger>p.claim_end?'Claims have ended. Use Clock &amp; close to return the remaining pool to the sponsor.':
  a.pending?(decisionOpen?'Clear awards can be collected now. Two matching votes decide the held award.':'Voting has ended. Return the unresolved award or collect eligible clear awards before the claim cutoff.'):
  a.approved?'Approval unlocks a separate claim for the held recipient. Check the recipient list for outstanding awards.':
  a.rejected?'The original cap still applies. Eligible recipients can collect their bonuses separately from clear awards.':
  'The held amount went back to the sponsor. Clear claims stay open through the claim cutoff.';
 const poolLink=!s.funded&&browserLocal?btn('#fund-help','Review pool'):pill(status,a.pending?'gold':'');
 const fundText=s.funded?'Terms are locked.':browserLocal?
  'This is the validated plan. Funding locks it for this practice round.':
  'Validate and update draft before funding. The funding button locks only the last validated plan and ignores unsaved edits.';
 const fundHelp=`<div id="fund-help" tabindex="-1">
   <p><strong>${money(a.total)} practice units · ${m.grants.length} recipients</strong></p>
   <p>${s.funded?'Original held award':'Held for review'} · ${h(m.grants[p.dispute].name)} (${money(a.held)} units)</p>
   <p class="subtle" id="fund-terms">${fundText}</p>
   ${browserLocal&&!s.funded?'<p class="role-tip" id="fund-blocked" hidden>These totals are from the last validated plan. <a href="#draft-dirty">Review pending edits</a> before funding.</p>':''}</div>`;
 const readiness=!s.funded?`<section class="practice-readiness" aria-label="Organizer readiness before a real round">
   <h3>Before funding a real round</h3>
   <p>This practice does not validate these checks for you.</p>
   <ul>
    <li>Confirm each recipient controls the direct receiving public G address on the intended network and for the selected asset.</li>
    <li>Do not use shared or exchange deposit addresses that require a memo. Contract transfers do not carry a recipient payment memo.</li>
    <li>For native XLM, the destination account must exist and be able to receive; no issued-asset trustline is required. For issued assets, verify the applicable trustline and receiving limits.</li>
    <li>Confirm the ordered roster, reviewers, cutoffs and cap before funding. Funded rules and payees cannot be edited.</li>
    <li>Confirm program eligibility, reviewer authority and any required compliance checks separately. RoundClose does not verify them.</li>
   </ul>
  </section>`:'';
 const lifetime=`<details class="practice-lifetime"><summary>Contract lifetime estimate</summary>
   <p class="subtle">This plan requires ${n(p.claim_end-Number(m.fields.now)+120960)} ledgers from the hypothetical planning ledger, including 120,960 after the claim cutoff. This estimate does not check the network maximum or the actual code or instance lifetime.</p></details>`;
 const claimEnded=s.funded&&m.ledger>p.claim_end;
 const unclaimedState=closed?'Unclaimed; returned to sponsor':claimEnded?'Claim window ended; awaiting close':null;
 const rows=m.grants.map(({name,address},i)=>{
  const held=i===p.dispute,base=has(s.base_paid,i),tranche=has(s.tranche_paid,i);
  const extra=held&&a.approved?a.held:!held&&a.rejected?a.bonus[i]:0n;
  const label=held
    ?tranche?'Held award collected':a.approved?(unclaimedState||'Held award unlocked'):a.rejected?'Rejected; reallocated under cap':a.expired?'Returned to sponsor':claimEnded?unclaimedState:s.funded&&!decisionOpen?'Review window ended; awaiting return':s.funded?'Held for review':'Held assignment (draft)'
    :base?'Collected':unclaimedState|| (ready?'Available':'Unpaid');
  const bonusLabel=held||extra===0n
    ? !held&&a.pending&&decisionOpen&&a.bonus[i]>0n?' · If rejected: +'+money(a.bonus[i]):''
    : ' · Bonus '+money(extra)+': '+(tranche?'Collected':unclaimedState||'Available');
  const recipient='for '+name+' (recipient '+(i+1)+')', description='award-note-'+i;
  const baseAction=held?'':base?action(csrf,'claim-base','Collected',{i,disabled:true,context:'clear award '+recipient,description}):ready?action(csrf,'claim-base','Claim clear award',{i,context:recipient,description}):'';
  const trancheAction=extra>0n
    ?tranche?action(csrf,'claim-tranche','Collected',{i,disabled:true,secondary:true,context:(held?'held award ':'bonus ')+recipient,description}):ready?action(csrf,'claim-tranche',held?'Claim held award':'Claim bonus',{i,secondary:true,context:recipient,description}):''
    :held?'<span class="subtle">No held claim available</span>':'';
  return '<div class="award-row"><div><p class="award-name">'+h(name)+' '+pill(held?'Held':'Clear',held?'gold':'')+'</p><code class="practice-address">'+h(address)+'</code><p id="'+description+'" class="subtle">'+h(label+bonusLabel)+'</p></div><div class="award-value"><strong>'+money(a.base[i])+'</strong><small>practice units</small></div><div class="award-actions">'+baseAction+trancheAction+'</div></div>';
 }).join('');
 const reviewers=[0,1,2].map(i=>{
  const voted=has(s.approvals|s.rejections,i);
  const role='Reviewer '+String.fromCharCode(65+i), note='vote-note-'+i;
  const reason=voted?(has(s.approvals,i)?'Approved':'Rejected')+' · Vote recorded':!s.funded?'Fund the practice pool to vote.':closed?'Round closed.':!a.pending?'Review resolved.':!decisionOpen?'Review cutoff passed.':'No vote';
  const vote={i,disabled:voted||!available||!a.pending||!decisionOpen,secondary:true,context:'as '+role,description:note};
  return '<div class="review-row"><div><strong>'+role+'</strong><code class="practice-address">'+h(p.reviewers[i])+'</code><small id="'+note+'">'+reason+'</small></div><div class="review-actions">'+action(csrf,'approve','Approve',vote)+action(csrf,'reject','Reject',vote)+'</div></div>';
 }).join('');
 const branchBonuses=a.bonus.map((value,i)=>value>0n&&i!==p.dispute?'<li>'+h(m.grants[i].name)+': +'+money(value)+' practice units</li>':'').join('');
 const reviewerContext=`<section class="review-context" aria-label="Current practice review context">
   <h3>What this vote decides</h3>
   <p><strong>${h(m.grants[p.dispute].name)}</strong> · ${money(a.held)} practice units held</p>
   <p>Review through ledger <strong>${n(p.decision_end)}</strong>, inclusive. Claim through ${n(p.claim_end)}. Per-recipient cap: ${money(p.recipient_cap)} units.</p>
   <dl><div><dt>Two approvals</dt><dd>The held recipient can claim the held amount.</dd></div>
   <div><dt>Two rejections</dt><dd>${branchBonuses?'Separate bonuses under the locked cap:<ul>'+branchBonuses+'</ul>':'No eligible bonus under the cap.'}</dd></div>
   <div><dt>No matching decision by cutoff</dt><dd>Expiry can return the held amount to the sponsor.</dd></div></dl>
   <p class="subtle">Votes change eligibility; claims or return actions still have to be made separately.</p>
  </section>`;
 const clockHelp=!s.funded?'Fund the practice pool to enable the clock.':closed?'The round is closed. The practice clock has stopped.':
  (a.pending?(decisionOpen?'Return the held award only after the review cutoff.':'The review cutoff passed. You can return the unresolved award.'):'Review resolved. No unresolved award remains.')+
  (claimEnded?' Claims ended. Close to return the remainder.':' Claims stay open through ledger '+n(p.claim_end)+'. Close after that ledger.');
 const clock=(act,label,disabled,secondary=true)=>action(csrf,act,label,{disabled,secondary,description:'clock-help',context:'in practice'});
 const events=m.events.length?'<ol class="events">'+[...m.events].reverse().map(ev=>'<li><div><strong>'+h(ev.message)+'</strong><small>Practice ledger '+n(ev.ledger)+'</small></div>'+(ev.amount?'<b>'+money(ev.amount)+'</b>':'')+'</li>').join('')+'</ol>':'<p class="subtle">Actions you take here appear in the local journal.</p>';
 return shell('/workspace','Practice workspace','<section class="pagehead"><div><p class="eyebrow">Practice workspace</p><h1>'+h(m.title)+'</h1><p>'+directions+'</p></div><div class="head-actions">'+poolLink+action(csrf,'reset','Start over',{secondary:true})+'</div></section><div class="notice practice-note" role="note"><strong>Practice only</strong><div><p>Every action is simulated. '+(browserLocal?'Leaving or reloading resets this round. Save the plan to reopen it.':'This local session expires. Save the plan to reopen it.')+'</p><details><summary>What gets saved?</summary><p>The saved file keeps the validated plan. Action history is temporary. '+(browserLocal?'Practice stays in this tab.':'The local server keeps practice in an expiring memory-only session.')+' Practice uses no keys, signing, fees or public network requests. Practice cutoffs can be hypothetical. There is no current ledger, on-network TTL, asset contract or trustline check. See <a href="/evidence">recorded Testnet proof</a> separately.</p></details></div></div>'+(message?'<div class="feedback '+(failure?'bad':'')+'" role="'+(failure?'alert':'status')+'">'+h(message)+'</div>':'')+
 '<div class="practice-jumps" role="group" aria-label="Jump to a practice role"><a href="#sponsor">Sponsor</a><a href="#recipients">Recipients</a><a href="#reviewers">Reviewers</a><a href="#cutoffs">Clock &amp; close</a></div>'+
 '<div class="summary"><div><small>'+(s.funded?'Funded (simulated)':'Planned pool')+'</small><strong>'+money(a.total)+'</strong><span>practice units</span></div><div><small>Collected</small><strong>'+money(a.paid)+'</strong><span>practice units</span></div><div><small>Returned</small><strong>'+money(a.refunded)+'</strong><span>practice units</span></div><div><small>In round</small><strong>'+money(a.remaining)+'</strong><span>practice units</span></div></div><section class="balance">'+ledgerBar(a)+'<p><span class="dot paid"></span> Collected <span class="dot refunded"></span> Returned <span class="dot left"></span> '+(s.funded?'Remaining':'Planned')+'</p></section>'+
 '<div class="workspace-grid"><div class="primary-col"><section class="panel practice-step" id="sponsor" tabindex="-1"><div class="panel-head"><div><p class="eyebrow">01 / Sponsor</p><h2>Set the practice policy</h2><p class="subtle">'+(s.funded?'Terms are locked. No reviewer can edit the payees, amounts or cap.':'Review the roster, roles, cutoff and cap before funding the practice round.'+(browserLocal?' <a href="#policy-comparison">Compare caps or try the 2025 Giveth illustration.</a>':''))+'</p></div>'+pill(s.funded?'Locked':'Editable')+'</div>'+(!s.funded?draftFields(m.fields,csrf):'<dl class="policy"><div><dt>Award cap</dt><dd>'+h(m.draft.cap)+'</dd></div><div><dt>Review cutoff</dt><dd>'+p.decision_end+'</dd></div><div><dt>Claim cutoff</dt><dd>'+p.claim_end+'</dd></div></dl><p class="subtle">Locked sponsor <code class="practice-address">'+h(p.sponsor)+'</code>Asset <code class="practice-address">'+h(p.asset)+'</code></p>')+(browserLocal&&!s.funded?comparisonDesk(m):'')+manifestDesk(m,csrf,browserLocal)+fundHelp+readiness+'<div class="right-actions">'+action(csrf,'fund',s.funded?'Practice pool funded':browserLocal?'Fund practice pool':'Fund last validated plan (ignores unsaved edits)',{disabled:s.funded,context:'as sponsor',description:'fund-help'})+'</div>'+lifetime+'</section><section class="panel practice-step" id="recipients" tabindex="-1"><div class="panel-head"><div><p class="eyebrow">02 / Recipients</p><h2>Collect awards</h2><p class="subtle">Clear awards can be claimed before a decision. Collect the held award or rejection bonuses separately.</p>'+(!s.funded?'<p class="role-tip">First, <a href="#fund-help">fund the practice pool</a> to enable claims.</p>':'')+'</div></div>'+rows+'</section></div><aside class="secondary-col"><section class="panel practice-step" id="reviewers" tabindex="-1"><div class="panel-head"><div><p class="eyebrow">03 / Reviewers</p><h2>Decide one award</h2>'+(!s.funded?'<p class="role-tip">To enable reviewer votes, <a href="#fund-help">fund the practice pool</a> using the sample plan or your own.</p>':'')+'<p class="subtle">'+count(s.approvals)+' approve · '+count(s.rejections)+' reject. Two matching votes decide.</p></div></div>'+reviewerContext+reviewers+'</section><section class="panel practice-step" id="cutoffs" tabindex="-1"><div class="panel-head"><div><p class="eyebrow">04 / Cutoffs and return</p><h2>Practice clock</h2></div></div><dl class="policy"><div><dt>Current ledger</dt><dd>'+n(m.ledger)+'</dd></div><div><dt>Review through</dt><dd>'+n(p.decision_end)+'</dd></div><div><dt>Claim through</dt><dd>'+n(p.claim_end)+'</dd></div></dl><p id="clock-help" class="subtle">'+clockHelp+' Passing a cutoff moves to the next ledger and cannot be undone in this round.</p><div class="stack-actions">'+clock('decision-passed','Pass review cutoff',!available||!decisionOpen)+clock('expire','Return unresolved award',!available||!a.pending||decisionOpen)+clock('claim-passed','Pass claim cutoff',!available||claimEnded)+clock('close','Close and return remainder',!available||!claimEnded,false)+'</div></section></aside></div><section class="panel journal"><div class="panel-head"><div><p class="eyebrow">Reconciliation</p><h2>Local action journal</h2><p class="subtle">The accounting is checked after each practice action. No transaction hashes are fabricated.</p></div></div>'+events+'</section>');
}
function receiptRow(r,label,value,stamp=null){
 return '<li class="receipt"'+(stamp?' id="receipt-'+h(r.stage)+'" tabindex="-1"':'')+'><div><strong>'+h(label)+'</strong><small>Ledger '+n(r.ledger)+' · Transaction order '+n(r.applicationOrder)+(stamp?' · <time datetime="'+h(stamp)+'">'+h(stamp.slice(8,10))+' Dec '+h(stamp.slice(11,19))+' UTC</time>':'')+'</small><code>'+h(r.hash)+'</code></div><div class="receipt-action"><b>'+h(value||'Recorded receipt')+'</b><a class="button secondary" aria-label="View receipt for '+h(label)+'" href="'+receiptUrl(r.hash)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">View receipt <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 12L12 4M5 4h7v7"/></svg></a></div></li>';
}

function historicalIntegrity(x){
 if(!x)return '';
 return '<section class="integrity" aria-label="How the funding record was verified"><div class="panel-head"><div><p class="eyebrow">Receipt integrity / independently reproduced</p><h3>Cryptographically checked funding record</h3><p class="subtle">At the exact funding ledger '+n(x.historicalLedger)+', not a current account reading.</p></div><span class="badge neutral">Historical XDR</span></div><dl class="proof-stats"><div><dt>Committed pool</dt><dd>'+money(x.poolStroops)+' XLM</dd></div><div><dt>Paid at funding</dt><dd>'+money(x.paidStroops)+' XLM</dd></div><div><dt>Refunded at funding</dt><dd>'+money(x.refundedStroops)+' XLM</dd></div><div><dt>Remaining at funding</dt><dd>'+money(x.remainingCommitted)+' XLM</dd></div></dl><div class="integrity-checks"><span>'+svg('clear')+' Both exact transaction hashes and sponsor signatures</span><span>'+svg('clear')+' Constructor, pinned WASM and immutable policy</span><span>'+svg('clear')+' Native XLM transfer committed by receipt metadata</span><span>'+svg('clear')+' Receipt state matched independently observed Lab storage</span></div><p class="subtle">The local evidence verifier reruns these checks from pinned, previously captured official Stellar XDR. It also rejects six corrupted-evidence cases. This does not recheck the network, establish present reviewer eligibility, or prove a held payout.</p></section>';
}

function retrospectiveUnsignedSimulation(u){
 if(!u)return '';
 return '<details class="panel practice-detail" aria-label="Retired unsigned simulation note"><summary>Supplemental engineering note (expired simulation, not a receipt)</summary><div class="panel-head"><div><p class="eyebrow">24 Dec 2026 / Supplemental engineering observation</p><h2>Simulated, not deployed.</h2><p class="subtle">A successful official Lab constructor simulation was recorded and the exact unsigned body reproduced with the Stellar SDK offline. This is not another deployed round.</p></div><span class="badge neutral">Unsigned · expired</span></div><dl class="proof-stats"><div><dt>Simulation ledger</dt><dd>'+n(u.simulationLedger)+'</dd></div><div><dt>Estimated fee</dt><dd>'+money(u.estimatedFeeStroops)+' XLM</dd></div><div><dt>Signatures</dt><dd>'+n(u.signatureCount)+'</dd></div></dl><p class="contract"><strong>Unsigned envelope hash (not a transaction receipt)</strong><code>'+h(u.unsignedEnvelopeHash)+'</code></p><div class="limit"><b>Retired without submission</b><p>No fee was paid, no contract was deployed, and no held award was paid by this simulation. The fresh public-state check was not completed; exact transport and click timing were not certified. The envelope is expired and cannot authorize any action. This note is a retrospective engineering observation, not a new on-chain receipt.</p></div></details>';
}
function latestLifecycle(e,timing){
 const s=e.state,labels=['Contract created','Pool funded','Clear award before decision','Reviewer A approved','Reviewer B approved','Held award claimed','Unclaimed remainder returned to sponsor'];
 return '<section class="panel proof-panel featured-proof" id="sbr7q" aria-label="Approved round lifecycle"><div class="panel-head"><div><p class="eyebrow">25–26 Dec 2026 / Same completed round</p><h2>Clear and held awards paid. Round closed.</h2><p class="subtle">The 0.6 test XLM clear payment preceded the second approval by <strong>'+n(timing.ledgerGap)+' ledgers ('+timing.elapsed+')</strong>. This is the interval in one recorded round. Neither vote moved funds. A separate claim paid the held recipient. The other clear award went unclaimed.</p></div><span class="badge">Approved · closed</span></div><dl class="proof-stats">'+[['Funded',s.funded],['Paid',s.paid],['Returned',s.refunded],['Remaining',s.remaining]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+money(v)+' XLM</dd></div>').join('')+'</dl>'+ledgerBar({total:BigInt(s.funded),paid:BigInt(s.paid),refunded:BigInt(s.refunded)})+'<ul class="receipts">'+e.receipts.map((r,i)=>receiptRow(r,labels[i],i===0?'Contract deployed':i===3||i===4?'Vote · 0 transfer':money(r.amountStroops)+' test XLM',timing.times[r.stage])).join('')+'</ul><div class="limit"><b>Closed and fully reconciled</b><p>Recorded state at ledger '+n(s.ledger)+': 0.8 test XLM paid, 0.1 returned to the fixed sponsor, 0 remaining and native balance zero. Reviewer A relayed both claims. After ledger '+n(e.claimEnd)+', the same account relayed the close. The sponsor did not sign the refund. The prior timeout refund below belongs to another contract.</p></div><p class="contract"><strong>Round contract</strong><code>'+h(e.round)+'</code></p><p class="subtle">Local SDK checks re-decode seven pinned public envelopes, source signatures, transaction results, native transfer events, fixed policy and final closed state. The retained four-key post-state rechecks the native balance and canonical header. Distinct role accounts were controlled by the project operator, not independent human reviewers. No fresh chain reads or action authority.</p></section>';
}
function proof(e,{staticPages=false}={}){
 const o=e.old,r=e.recent,t=o.verifiedStateAsOfRecordedLedger.totalsStroops, labels=['Contract created','Pool funded','Clear award claimed','Sponsor refund'];
 const rows=r.verifiedVotes.map(v=>receiptRow(v,v.role+' approval','Vote recorded')).join('')+(r.verifiedHeldClaim?receiptRow(r.verifiedHeldClaim,'Held award collected',money(r.verifiedHeldClaim.amountStroops)+' test XLM'):'');
 const milestones=['Reviewer A','Reviewer B','Held award claim'].map((x,i)=>{const verified=i<2?Boolean(r.verifiedVotes[i]):Boolean(r.verifiedHeldClaim);return '<div class="milestone"><span class="marker '+(verified?'done':'')+'">'+(verified?'✓':String(i+1))+'</span><div><strong>'+x+'</strong><small>'+(verified?'Recorded receipt available':'No verified receipt in this exhibit yet')+'</small></div></div>';}).join('');
 return shell('/evidence','Recorded Testnet evidence','<section class="pagehead"><div><p class="eyebrow">Recorded receipts / Stellar Testnet</p><h1>What actually happened.</h1><p>Three native-XLM rounds with exact receipt links, plus a separate historical issued-test RCUSD rejection and capped redistribution proof. Practice results never appear here.</p></div><div class="head-actions">'+btn('/award/#closed-recipients','See payments and award notices')+'</div></section><div class="notice"><strong>Recorded, not live.</strong><span>The native receipt evidence is replayed against its pinned records where raw bytes are retained. The separate historical RCUSD exhibit uses a dated Horizon payment-effect projection, not a fresh signed-envelope check. This page does not fetch the chain anew or assert the latest state. Open the official receipt and effect links to inspect the records. A retired unsigned simulation is available separately at the bottom, not a receipt.</span></div>'+latestLifecycle(e.sbr7q,e.timing)+'<section class="panel"><h2>Take the reconciliation with you</h2><p>Recorded SBR7Q only. Per-recipient entitlement, payment, unclaimed attribution to the sponsor refund and exact receipt references. Not a fresh eligibility or payment authority.</p><div class="actions"><a class="button secondary" href="/reports/sbr7q-reconciliation.json" download>Download verified JSON</a><a class="button secondary" href="/reports/sbr7q-reconciliation.csv" download>Download CSV</a>'+(staticPages?btn('/compare/','Compare earlier and final states','secondary'):'')+'</div><p class="subtle">Verify the JSON against the pinned source using npm run verify:packet -- --verify &lt;file&gt;. The digest alone does not authenticate a changed packet.</p></section><section class="panel proof-panel"><div class="panel-head"><div><p class="eyebrow">22 Dec 2026 / Prior timeout round</p><h2>Closed and reconciled.</h2><p class="subtle">At recorded ledger '+n(o.verifiedStateAsOfRecordedLedger.ledger)+'. No reviewer decision occurred.</p></div><span class="badge neutral">Closed · timeout</span></div><dl class="proof-stats">'+[['Funded',t.funded],['Clear paid',t.paid],['Returned',t.refunded],['Remaining',t.remaining]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+money(v)+' XLM</dd></div>').join('')+'</dl>'+ledgerBar({total:BigInt(t.funded),paid:BigInt(t.paid),refunded:BigInt(t.refunded)})+'<ul class="receipts">'+o.recordedReceipts.map((v,i)=>receiptRow(v,labels[i],v.amountStroops?money(v.amountStroops)+' test XLM':'Recorded CAP-66 envelope')).join('')+'</ul><p class="contract"><strong>Round contract</strong><code>'+h(o.round)+'</code></p><p class="subtle">The earlier held award remained unresolved. This proof shows the independently paid clear grant and fixed sponsor refund, not held approval. <a href="/proof/recorded-timeout">Open the preserved original exhibit.</a></p></section><section class="panel proof-panel"><div class="panel-head"><div><p class="eyebrow">23 Dec 2026 / Ordinary long-window round</p><h2>Funding verified.</h2><p class="subtle">The held path is separate from the earlier timeout.</p></div><span class="badge">Recorded Testnet</span></div><dl class="proof-stats"><div><dt>Funded</dt><dd>'+money(r.fundedStroops)+' XLM</dd></div><div><dt>Evidence ledger</dt><dd>'+n(r.verificationLedger)+'</dd></div><div><dt>Decision cutoff</dt><dd>'+n(r.decisionEnd)+'</dd></div><div><dt>Claim cutoff</dt><dd>'+n(r.claimEnd)+'</dd></div></dl><div class="milestones">'+milestones+'</div><ul class="receipts">'+receiptRow(r.deploy,'Ordinary contract created',money(r.deploy.feeStroops)+' fee XLM')+receiptRow(r.fund,'Grant pool funded',money(r.fundedStroops)+' test XLM')+rows+'</ul>'+historicalIntegrity(e.history)+'<div class="limit"><b>What remains unproved</b><p>'+(r.heldPayoutReceiptVerified?'A held payout receipt is present, but full round settlement and refund are not yet verified here.':'The two-reviewer approval and held award payout are not fully verified in the available evidence. No completed payment is claimed.')+'</p></div><p class="contract"><strong>Round contract</strong><code>'+h(r.round)+'</code></p></section><section class="panel proof-panel" aria-label="Historical issued-test token rejection evidence"><div class="panel-head"><div><p class="eyebrow">18 Dec 2026 / Separate issued-test RCUSD round</p><h2>Rejection and capped redistribution.</h2></div><span class="badge neutral">Historical · not native XLM</span></div><p>One earlier 16-recipient Stellar Testnet round used a self-issued test asset, RCUSD (not Circle USDC or redeemable money). All 15 clear awards, 48.58531 test RCUSD, were paid before either reject vote. Two distinct configured reviewer accounts resolved the held 1.41469; twelve fixed-recipient bonus payments followed, with one recipient reaching the 5 RCUSD cap exactly.</p><dl class="proof-stats"><div><dt>Committed</dt><dd>50 test RCUSD</dd></div><div><dt>Paid</dt><dd>50 test RCUSD</dd></div><div><dt>Refunded</dt><dd>0</dd></div><div><dt>Committed remainder</dt><dd>0</dd></div></dl><p class="subtle">Archived official RPC verification reported 38 successful receipts. A later read-only verification matched 28 of 32 targeted signed receipts; four were unavailable, not contradicted. A separate 28 December readback covers all 30 indexed effect records: 28 test-asset transfer pairs and two distinct reject-operation projections. All 12 bonus recipients match their own base recipients. The archived allocation and dated witness are reproducible offline; this is not a fresh RCUSD signature or state check. The retained WASM hash is the recorded code pin, not byte identity of a fresh Rust build. The pool was exhausted by the indexed payouts, not a separate close transaction. No current state or native-XLM rejection receipt is claimed.</p><p class="contract"><strong>Historical round contract</strong><code>CBYRNERHHX2FCSTKASDQZIIMFTCBFYENDF2PUP46ZK73JIRUVOOKT7TN</code></p><p class="contract"><strong>Issued-test asset contract</strong><code>CDFBC4ID5DVSNQKZK757R2YCXXZDMCGNJMT44M7WUW5GSGEQS3MLHLYE</code></p><div class="actions">'+(staticPages?'<a class="button secondary" href="/reports/rcusd-dec18/horizon-effects-observation-20261228.json" download>Download dated 30-reference witness</a>':'<a class="button secondary" href="https://github.com/dolepee/roundclose/blob/2d94e4cdc4216579b9d6f4c8f86b4589229a1105/evidence/rcusd-dec18/horizon-effects-observation-20261228.json">Open dated witness</a>')+'<a class="button secondary" href="https://github.com/dolepee/roundclose/blob/2d94e4cdc4216579b9d6f4c8f86b4589229a1105/evidence/rcusd-dec18/HORIZON-READBACK-20261228.md">How to verify the dated evidence</a></div><p class="subtle">Check the cap-binding recipient: <a href="https://horizon-testnet.stellar.org/transactions/4336d2b04ee54632abf362e23fd0d5189adc016d86e7afdac966fbf3a96d0b22/effects">4.98793 base payment</a> plus <a href="https://horizon-testnet.stellar.org/transactions/bee3382c0bc9e3fedf1b53636a78d8f9932e481e01fc65405eddcc8c7e06a8fa/effects">0.01207 bonus</a> equals the exact 5 RCUSD cap. The witness retains comparison labels rather than listing participant addresses; original official links remain public.</p><p><a class="button secondary" href="https://github.com/dolepee/roundclose/tree/main/evidence/rcusd-dec18">Open historical RCUSD proof and offline verifiers</a></p></section>'+retrospectiveUnsignedSimulation(e.unsignedSimulation));
}
function guide(walletFixture=false,liveInspector=false,hosted=false,staticPages=false){
 const work=staticPages?'/workspace/':'/workspace';
 const read=staticPages?'/inspect/':'/inspect';
 const first=`<section class="pagehead"><div><p class="eyebrow">RoundClose guide</p><h1>Try a grant round</h1>
  <p>Switch roles in one practice round${liveInspector?', or check a public Testnet contract without signing in':''}. No wallet is required for practice or inspection.${staticPages?' The supported live Testnet path requires Varial and test XLM.':''}</p></div></section>
  <section class="panel prose guide-panel">
   <h2>Start with the sample</h2>
   <ol class="guide-steps">
    <li><a href="${work}#sponsor">Set up as the sponsor</a><p>${staticPages?'Choose Review pool to start with the sample.':'Review the sample awards.'} You can also enter 2–16 awards of your own. Choose one to hold. Validate edits before funding the practice pool.${staticPages?' Before funding, <a href="/workspace/#policy-comparison">compare award caps</a> to preview rejection bonuses without changing your validated plan.':''}</p></li>
    <li><a href="${work}#recipients">Collect as a recipient</a><p>Use Recipients in the same workspace. Collect a clear award before voting. The held amount stays locked.</p></li>
    <li><a href="${work}#reviewers">Decide as reviewers</a><p>Try two approvals, then collect the held award. Start over to test two rejections or a split vote. Use Clock &amp; close to pass a cutoff.</p></li>
   </ol>
   <p>${staticPages?'Complete all steps in the same workspace. Leaving or refreshing resets the simulated round. Save a validated plan to reuse the inputs.':'Practice uses a temporary session. Save a validated plan to reuse its inputs.'} A saved plan excludes previous actions.</p>
   ${staticPages?`<h2>Run a three-recipient Testnet round</h2>
   <p>First time on Testnet? Follow <a href="https://developers.stellar.org/docs/build/guides/freighter/connect-testnet">Stellar’s official Varial and test XLM setup guide</a>. The seven accounts must already exist, and the sponsor needs the pool plus fees. Anyone can review a file without a wallet; the named fee payer needs a compatible browser with Varial to sign.</p>
   <ol class="guide-steps">
    <li><strong>Make your plan.</strong> Enter a sponsor, three reviewers and three recipients in Workspace. Use seven different funded Testnet accounts. Under <strong>Role addresses, asset and ledger cutoffs</strong>, choose <strong>Use native test XLM</strong>. Hold the second award, validate the draft and expand <strong>Save or reopen a practice plan</strong> to download the plan JSON.</li>
    <li><strong>Choose a method.</strong> In <a href="/round/">Run a Testnet round</a>, open the plan and choose a preset, Independent review or Committee review. Only presets ask you to choose claim fee payers upfront. Select <strong>Review plan</strong> and check the Testnet deadlines. After changing dates, share the updated policy.</li>
    <li><strong>Save the terms.</strong> For a preset choose <strong>Make a round file</strong>, then <strong>Save in this browser</strong> and <strong>Download round file</strong>. In Independent review or Committee review keep the plan and policy, choose <strong>Assign a contract address</strong> and <strong>Save in this browser</strong>, then <strong>Check Testnet state</strong> and select creation. Assigning an address is local.</li>
    <li><strong>Take one step at a time.</strong> Creation can exceed the default 0.1 test XLM fee limit. Only creation allows a higher limit, up to 1.5. Check the named fee payer in Varial, request the estimate, review the exact fee, then sign and send separately. Both storage checks must pass before funding.</li>
    <li><strong>Hand over the result.</strong> Check the original receipt and balance. In both review modes the first round file is available only after the creation receipt and state match. Pass one confirmed file to the next person. If the result is uncertain, reopen the saved round and check the same hash. Do not send it again.</li>
   </ol>
   <p><strong>Approval.</strong> The first recipient collects before review. Two approvals unlock the held award. The third award returns to the sponsor only if still unclaimed at close.</p>
   <p><strong>Rejection.</strong> Both clear recipients collect before review. Two rejections unlock capped bonuses. Collect both bonuses or leave the first open until the cutoff. No transfer occurs at close if the pool is empty.</p>
   <p><strong>Independent review.</strong> A votes first, then B. If they split, C decides. Leaving without voting keeps the same reviewer next. Confirm before funding that A can relay all claims and close. Both clear awards can be paid during a tie. A different vote stops a fixed sequence. Use <a href="/inspect/">Inspect a round</a> to check the public state.</p>
   <p><strong>Committee review for new rounds.</strong> A, B or C may vote first. Two matching votes decide. Any reviewer can relay a claim or close after the cutoff. Choose the account paying the fee each time. A recipient with a zero bonus has no bonus claim. Only share an updated file after checking the receipt and balance. In a private Testnet preview, B and C decided without A. C relayed both clear payments and the only bonus. One operator controlled the reviewer accounts.</p>
   <p><strong>Missed a preset step?</strong> After the claim cutoff, choose <strong>Check Testnet state</strong>. If the receipts match, reviewer A can review closing the funded round and returning the remaining pool to the original sponsor.</p>
   <h2>Picked up a round from your team?</h2>
   <ol class="guide-steps">
    <li>In <a href="/round/">Run a Testnet round</a>, choose <strong>Continue a round</strong>, select the latest round file and choose <strong>Open round file</strong>. No wallet is needed to read it.</li>
    <li>Confirm the contract address independently with the organizer. For presets, also check the policy digest before creation and the sequence code for rejection. For Independent review or Committee review, separately verify the full contract address, policy digest and round identity every time. Choose <strong>Save in this browser</strong> and check Testnet state before selecting an action.</li>
    <li>Check the displayed fee payer and award destination. Only the named fee payer needs to use Varial. If it is not your turn, review the policy or receipts and hand the file to that person. A reviewer can decline a vote; a recipient need not sign a claim another planned fee payer relays.</li>
    <li>If the receipt arrived but its separate state check failed, retain the receipt and choose <strong>Check Testnet state</strong> before taking the next wallet action. Never resend the original.</li>
    <li>Keep the confirmed round file and dated state report. Presets also offer a receipt set and printable statement. In Independent review and Committee review, the round file itself contains the receipts.</li>
   </ol>
   <h2>Check a role and follow the money</h2>
   <ol class="guide-steps">
    <li><strong>Open a plan.</strong> In Workspace, expand <strong>Save or reopen a practice plan</strong> and download the validated plan. In <a href="/policy/">Check my role</a>, choose <strong>Open JSON file</strong> for a plan or intended policy. You can also start with <a href="/policy/#jdbs">Recorded rejection · JDBS</a>, <a href="/policy/#sbwd">Recorded approval · SBWD</a>, <strong>Recorded approval · SBR7Q</strong> or <strong>Recorded approval · 3GRY</strong>; these are separate rounds.</li>
    <li><strong>Review a three-recipient plan.</strong> In Workspace set the asset with <strong>Use native test XLM</strong>, enter seven separate public addresses and hold the second award. Validate the draft, then choose <strong>Review this plan</strong> under Save or reopen. Or <a href="/workspace/#round-review">open a saved plan</a>. Match the planned sequence and both claim fee payers. For a supported round in progress, use <strong>Resume from receipts</strong> and add its contract, original transaction results and state-only report. This check works locally without wallet access.</li>
    <li><strong>Find an address.</strong> Choose a listed address or enter a public G address. Select <strong>Check my role</strong> to see planned terms. A match cannot prove ownership or payment.</li>
    <li><strong>Compare with a record.</strong> Select the observation and compare. On a different device, choose <strong>Open a state report</strong> and select the file from <strong>Download state-only JSON</strong> in Inspect. Check the round address before comparing. Try Recipient 3 with Recorded approval · SBR7Q. The recipient received zero and the sponsor got back 0.1 test XLM. Different terms leave payment history unlinked. Download the comparison packet to keep the result.</li>
   </ol>`:''}
   ${liveInspector?`<h2>Check an existing round</h2><p><a href="${read}">Inspect a round</a> opens a recorded approval and close. See the recipient notices without making a new read. ${staticPages?'Choose SBR7Q approval, 3GRY approval or ITOT timeout for separate historical rounds. Open recorded recipient accounting to export the selected report. Only a new, reconciled observation can be saved to the local register, which holds up to eight rounds.':'The dated example remains available if providers cannot respond.'}</p>`:''}
   <details class="guide-technical"><summary>Local setup and verification</summary>`;
 return shell('/guide','Guide',first+'<h2>Start a no-wallet workspace locally</h2><p>Use the validated 2–16-recipient planner, save or reopen a practice plan, and inspect seven recorded Testnet lifecycle receipts. The source includes the original Rust contract and harness.</p><pre>npm ci --ignore-scripts\nnpm test\nnpm start</pre><p>Open the printed loopback URL. Plan, fund, vote, claim and close a local practice round. All practice actions are simulated. See <a href="/evidence">recorded evidence</a> separately.</p>'+(liveInspector?'<h2>Check public state manually</h2><p>Open <a href="/inspect">Inspect live round</a>, enter a public native-XLM RoundClose contract address and choose Read round state once. This uses fixed official Testnet read-only endpoints only on the manual request. A stale, unavailable or mismatched result is withheld. The Gateway state is internally reconciled and its ledger header is cross-checked against Horizon. This is not proof of ledger-entry inclusion, individual receipt provenance or permission to claim.</p>':'<p>The offline preview has no live network read. The default <code>npm start</code> command opens the separate no-wallet native-XLM state inspector.</p>')+'<h2>Why one dispute should not freeze the pool</h2><p><strong>Illustrative pooled-gate baseline:</strong> if a single 2-of-3 approval is required before any payment, the untouched 0.6 test XLM clear award remains blocked until approval. Under the same 0.9 test XLM committed pool, <a href="/evidence">the actual RoundClose receipt sequence</a> proves that 0.6 was paid at ledger 6,440,013, before either reviewer voted (first ledger 6,440,138; second 6,440,744). The observed difference from the second approval was 731 ledger closes, not a measured payment-duration benchmark (two thirds of the pool was paid). The 0.2 held award was then paid and the 0.1 unclaimed remainder refunded to the fixed sponsor; zero remained.</p><p>This is a counterfactual workflow comparison, not a benchmark of all grant systems. Existing distribution and escrow systems can also support independent payouts; for example Stellar claimable balances and Trustless Work milestone escrow. RoundClose is a narrower pooled policy: 2–16 recipients, one disputed award, fixed payees and amounts, permissionless claims and close after funding, deterministic capped rejection reallocation, and return of only the unclaimed committed remainder. Close requires a fee-paying caller after the cutoff.</p><h2>Optional offline fixtures</h2><p>For a purely offline product preview run <code>npm run preview:product</code>. For synthetic role-bound wallet QA run <code>npm run preview:combined</code>. Both commands print a new local URL. The paired participant fixture is available only in those offline modes; fabricated data cannot certify live state.</p>'+(walletFixture?'<p><a href="/native-action">Open synthetic native wallet QA</a>. Separate simulated review and Send; never fund fixture addresses.</p>':'')+'<h2>Inspect the contract separately</h2><pre>cd baseline\ncargo build --locked --release --target wasm32v1-none\ncargo test --locked --manifest-path native-harness/Cargo.toml</pre><p>The original Rust source is preserved for reproduction. The pinned Linux recipe matched the retained Testnet WASM using a path prefix from that module. The original builder remains unverified. See CONTRACT-REPRODUCTION.md in the repository for the exact steps. Testnet receipt proof and local simulation are distinct evidence types.</p><h2>Release boundaries</h2><p>'+(staticPages?'The three-recipient Testnet guide separates Varial review and Send. <a href="/evidence/sbwd/">SBWD records approval</a>. <a href="/evidence/jdbs/">JDBS records rejection and one bonus payment</a>. The nine-step preset with both bonuses claimed has offline coverage only. In the separate Independent review mode, <a href="/evidence/o3e3/">O3E3 shows payments during a tie</a> and both bonus payments. Mainnet is outside the guide.':hosted?'Generic live wallet signing, Send and production activation remain held.':'Generic live wallet signing, Send, public hosting and production activation remain held.')+' No real funds, seed phrases or key material belong in this application. The local no-wallet inspector checks state only; seven separate recorded receipts establish the completed approved round.</p></details></section>');
}

function decorateExhibit(original){
 const old=/^([\s\S]*?)<header>[\s\S]*?<\/header>([\s\S]*)$/;
 const m=original.match(old);if(!m)throw Error('EXHIBIT_HEADER');
 const header='<header><div class="wrap header"><a class="brand" href="/" aria-label="RoundClose home">'+logo+'RoundClose</a><span class="exhibit-env"><span></span>Recorded Testnet</span><nav class="nav" aria-label="Main navigation"><a href="/workspace">Workspace</a><a href="/evidence" aria-current="page">Evidence</a><a href="/inspect">Inspect live round</a><a href="/guide">Guide</a></nav></div></header>';
 const style='\n/* Branded exhibit presentation; preserved proof body. */\n:root{--ink:#1c3025;--muted:#586358;--surface:#fffdf7;--line:#dfdfd0;--green:#285b41;--gold:#8c6225}body{background:#f6f3ea;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-synthesis:none;line-height:1.6}.wrap{width:min(1160px,calc(100% - 64px))}.header{min-height:82px;gap:20px;justify-content:flex-start}.brand{color:var(--ink);font-weight:780;font-size:1.24rem;text-decoration:none;white-space:nowrap;letter-spacing:-.035em;flex:none}.brand svg{width:36px;height:36px}.exhibit-env{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;background:transparent;border:1px solid #d4daca;color:#31553e;font-weight:650;padding:6px 10px;border-radius:999px;font-size:.8rem;flex:none}.exhibit-env span{width:8px;height:8px;background:#42744c;border-radius:50%}.nav{margin-left:auto;gap:5px;flex-wrap:nowrap;align-items:center}.nav a{display:inline-flex;align-items:center;min-height:44px;padding:8px 13px;font-size:.91rem;color:var(--muted);text-decoration:none;border-radius:9px;font-weight:650;white-space:nowrap}.nav a:hover,.nav a[aria-current=page]{background:#e9ebdc;color:var(--ink)}a:focus-visible{outline-color:#176e98}main{padding-block:54px 68px}.hero{border-radius:18px}.section-head{margin-bottom:18px}.receipts,.facts,.allocation,.identity{border-color:var(--line)}@media(max-width:790px){.wrap{width:calc(100% - 40px)}.header{flex-wrap:wrap;min-height:0;padding-block:12px;gap:9px;justify-content:space-between}.exhibit-env{margin-left:auto}.nav{flex:1 0 100%;width:100%;border-top:1px solid var(--line);padding-top:6px;justify-content:flex-end;gap:3px}.nav a{padding:7px 11px}}@media(max-width:510px){.wrap{width:calc(100% - 28px)}.brand{font-size:1.13rem}.brand svg{width:31px;height:31px}.exhibit-env{font-size:.74rem;padding:5px 7px}.nav a{font-size:.78rem;padding:7px 8px;min-height:44px}main{padding-block:28px 42px}}@media(max-width:460px){.nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;text-align:center}.nav a{justify-content:center;min-width:0;min-height:44px;padding:7px 8px;font-size:.84rem;white-space:normal;line-height:1.3}}\n';
 let html=(m[1]+header+m[2]).replace('</style>',style+'</style>').replace('</head>','<link rel="icon" type="image/svg+xml" href="/favicon.svg"></head>').replace("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'","default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'");
 const before='<main class="wrap">';if(html.split(before).length!==2)throw Error('EXHIBIT_MAIN');
 html=html.replace(before,before+'<a href="/evidence" class="exhibit-back">Back to evidence</a>');
 html=html.replace('</style>','\n.exhibit-back{display:inline-block;margin-bottom:18px;font-size:.9rem;font-weight:700}\n</style>');
 const styles=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];if(styles.length!==1)throw Error('EXHIBIT_STYLE');
 return {html,style:styles[0][1]};
}
module.exports={home,workspace,proof,guide,shell,inspectorNav,decorateExhibit,comparisonResults};
