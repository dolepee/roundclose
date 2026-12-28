'use strict';
function page(shell){
 const lead=`
  <div class="rc-heading">
   <p class="eyebrow">Stellar Testnet · Three recipients</p>
   <h1>Run a round</h1>
   <p>Create a grant pool or pick up the next step from a teammate. Review the fee payer, amount and destination before signing.</p>
  </div>
  <p id="rc-mode" class="rc-note">File review only. Wallet and Testnet actions are off here. Use the official RoundClose round page in a browser with JavaScript and user activation support.</p>
  <noscript><p class="rc-note">Enable JavaScript to open local files. You can still <a href="/evidence/3gry/">read a settled three-recipient round</a> and follow the seven transaction links.</p></noscript>
  <div id="rc-message" tabindex="-1" role="status" aria-live="polite" aria-atomic="true"></div>
  <div id="rc-app" hidden>
   <button type="button" id="rc-jump">Continue a saved round <span aria-hidden="true"> ↓</span></button>
   <div id="rc-entry" class="rc-columns">
    <section class="panel" aria-labelledby="rc-create-title">
     <p class="eyebrow">Organizer</p>
     <h2 id="rc-create-title">Start from a plan</h2>
     <p>In <a href="/workspace/">Workspace</a>, choose native test XLM, enter your own roster and hold the second award. Download the validated plan JSON. You can update the deadlines here.</p>
     <label class="rc-field" for="rc-plan">Workspace plan JSON</label>
     <input id="rc-plan" type="file" accept=".json,application/json" aria-describedby="rc-plan-help">
     <small id="rc-plan-help">Up to 32 KB. Use seven distinct Testnet accounts, including the sponsor. Each fee payer needs spendable test XLM.</small>
     <fieldset>
      <legend>Who will pay each claim fee?</legend>
      <p>The recipient always receives the full award. Reviewer A can submit the claim and pay just the network fee.</p>
      <label class="rc-field" for="rc-first">First award · clear</label>
      <select id="rc-first"><option value="">Choose a fee payer</option><option value="reviewer-a-relay">Reviewer A</option><option value="recipient">First recipient</option></select>
      <label class="rc-field" for="rc-held">Second award · held</label>
      <select id="rc-held"><option value="">Choose a fee payer</option><option value="reviewer-a-relay">Reviewer A</option><option value="recipient">Second recipient</option></select>
     </fieldset>
     <button id="rc-review" class="button primary" type="button">Review plan</button>
    </section>
    <section class="panel" aria-labelledby="rc-handoff-title">
     <p class="eyebrow">All roles</p>
     <h2 id="rc-handoff-title" tabindex="-1">Continue a round</h2>
     <p>Open the latest round file from your teammate. Confirm the contract address separately. The file includes public terms, receipts and any unresolved transaction hash.</p>
     <label class="rc-field" for="rc-file">Round file JSON</label>
     <input id="rc-file" type="file" accept=".json,application/json" aria-describedby="rc-file-help">
     <small id="rc-file-help">Up to 8 MB. Anyone can review the file without a wallet.</small>
     <button class="button primary" id="rc-open" type="button">Open round file</button>
     <h3>Saved in this browser</h3>
     <p>If a page closed before a result appeared, reopen your latest record and check the original hash.</p>
     <button class="button secondary" id="rc-last" type="button">Reopen last saved round</button>
     <details><summary>Find another saved round</summary>
      <label class="rc-field" for="rc-local-id">Full Testnet contract address</label>
      <input id="rc-local-id" type="text" placeholder="C…" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="56">
      <button class="button secondary" id="rc-load" type="button">Find saved round</button>
     </details>
    </section>
   </div>
   <div id="rc-stage" hidden></div>
  </div>
  <footer class="rc-footer">
   <p><strong>What this path covers</strong></p>
   <p>A sponsor creates and funds one pool. The first and third awards can be claimed immediately. Two approvals let someone claim the second award for its recipient. After the deadline, someone must call close to return any unclaimed balance to the sponsor.</p>
   <p>A different vote, another claim or a changed balance stops this sequence. <a href="/inspect/">Inspect a contract</a> or <a href="/evidence/3gry/">read the 3GRY example</a>.</p>
   <p>Use only public addresses. Never enter a recovery phrase or secret key. No real funds are involved.</p>
  </footer>`;
 return shell('/round','Run a round',lead).replace('</head>','<link rel="stylesheet" href="/round/flow.css"></head>')
  .replace('</body>','<script src="/stellar-sdk.min.js" defer></script><script src="/round/flow.js" defer></script></body>');
}
module.exports=Object.freeze({page});
