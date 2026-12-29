'use strict';
// Build once from the exact archived observations. No browser fetch or storage is needed.
const History=require('./inspection-history.cjs');
const Board=require('./operator-state-view.cjs');
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function heading(){
 return `<section class="pagehead inspect-heading"><div>
  <p class="eyebrow">Stellar Testnet · Native XLM</p><h1>Inspect a round</h1>
  <p>See who was paid, how much the sponsor got back and what remains. Check a public RoundClose contract without a wallet.</p>
 </div></section>`;
}
function reportPanel(records,address,staticPages){
 const selected=History.selectRecording(records,address);
 if(!selected)return '';
 return '<details id="historical-detail" class="inspection-detail"><summary>Recorded recipient accounting'+(staticPages?' and downloads':'')+'</summary>'+
  '<div id="operator-board">'+Board.reportHtml(selected,{recorded:true})+'</div></details>';
}
function staticPage(shell,records,guardArchive,awardLinks=''){
 const address=History.archive.approved.round;
 return shell('/inspect','Inspect a public round',heading()+awardLinks+`
  <div class="inspection-grid" id="inspection-grid">
   <section class="panel read-panel" id="public-reader" aria-labelledby="manual-title" hidden>
    <p class="eyebrow">Read only</p>
    <h2 id="manual-title">Check a public contract</h2>
    <p>Enter an address or open a dated example offline. Choose <strong>Read round state</strong> to check the address with Gateway and Horizon.</p>
    <div class="example-picker" role="group" aria-label="Choose a recorded example" hidden>
     <button type="button" id="recorded-approved" aria-label="View recorded approval snapshot (SBR7Q)" aria-pressed="true">SBR7Q approval</button>
     <button type="button" id="recorded-3gry" aria-label="View 3GRY recorded approval snapshot" aria-pressed="false">3GRY approval</button>
     <button type="button" id="recorded-timeout" aria-label="View recorded timeout snapshot (ITOT)" aria-pressed="false">ITOT timeout</button>
    </div>
    <form class="draft-form" id="native-read-form" autocomplete="off">
     <label for="round">Public Testnet contract address</label>
     <input id="round" name="round" value="${address}" required minlength="56" maxlength="128" pattern="C[A-Z2-7]{55}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="address-help" disabled>
     <p id="address-help" class="subtle">Use a 56-character public address starting with C. Never enter a key or recovery phrase.</p>
     <div class="actions">
      <button class="button primary" id="native-read-button" type="submit" disabled>Read round state</button>
      <button class="button secondary" id="clear-address" type="button" disabled>Clear address</button>
     </div>
    </form>
    <p class="read-note">One request at a time. Wait 30 seconds between reads.</p>
    <p id="browser-notice" role="status" aria-live="polite" aria-atomic="true">No live read yet. The dated example is available offline.</p>
   </section>
   <div id="history-slot">${History.history(records,address,{staticPages:true})}</div>
  </div>
  <div id="read-result" hidden><div id="browser-state"></div><div id="current-board"></div></div>
  <div id="report-slot">${reportPanel(records,address,true)}</div>
  <noscript><p class="subtle">Enable JavaScript to read another address or export a report. The recorded amounts, receipts and notices work here without it.</p></noscript>
  <div class="inspect-tools" aria-label="Report tools" role="group">
   <a href="/compare/">Compare two settlement reports →</a>
   <a href="/award/">Open recipient-specific historical award notices →</a>
   <a href="/policy/">Check an organizer policy →</a>
  </div>
  <details id="saved-reads" class="inspection-detail" hidden><summary>Saved public observations on this device</summary>
   <div id="operator-register"></div><div id="operator-saved-board"></div>
  </details>
  <div id="guard-slot"><details id="guard-history" class="inspection-detail">
   <summary>Closed-round check for SBR7Q only</summary>
   ${guardArchive}<div id="closed-guard-live"></div>
  </details></div>`);
}

// The local HTTP product is server-rendered. Only its existing manual POST can
// obtain current state. Keep the address-scoped example outside that result.
function localPage({records,input,csrf,error,fixture,rows,report}){
 const history=History.history(records,input);
 const context=fixture?'Retained fixture, not live.':'One manual read, no writes.';
 const desc=fixture?'This interface test uses captured state only. It cannot contact a provider.':'Only Read round state asks Gateway and Horizon for a new observation.';
 const extra=history&&input===History.archive.approved.round?
  '<details class="inspection-detail"><summary>Other archived checks</summary><p>Last successful recorded branded-site read: ledger 6,451,531, 26 December 2026 at 10:35:15 UTC. This is historical and not a current check.</p></details>':'';
 return heading()+`<div class="inspection-grid"${history?'':' data-custom="true"'}>
  <section class="panel read-panel">
   <p class="eyebrow">Read only</p><h2>Check a public contract</h2>
   <p><strong>${context}</strong> ${desc}</p>
   <form class="draft-form" method="post" action="/inspect" autocomplete="off">
    <label for="round">Public Testnet contract address</label>
    <input id="round" name="round" value="${esc(input)}" required minlength="56" maxlength="128" pattern="C[A-Z2-7]{55}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="address-help">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <p id="address-help" class="subtle">Only a public RoundClose address starting with C. Wait 30 seconds between reads. Never enter a private key.</p>
    <div class="actions"><button class="button primary" type="submit">Read round state</button></div>
   </form>
   ${error?'<p class="feedback bad" role="alert">'+esc(error)+(history?' The dated example remains available.':' No example replaces the requested address.')+'</p>':''}
  </section>
  ${history?'<div id="history-slot">'+history+'</div>':''}
 </div>
 ${rows?'<div id="read-result">'+rows+report+'</div>':''}
 ${reportPanel(records,input,false)}
 <div class="inspect-tools"><a href="/award/">Open recipient-specific historical award notices →</a><a href="/evidence">Recorded receipts →</a></div>${extra}`;
}
module.exports={staticPage,localPage};
