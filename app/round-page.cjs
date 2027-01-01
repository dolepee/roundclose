'use strict';
const {MODE,canOpen,canStart}=require('./round-independent-mode.cjs');
function page(shell){
 const start=canStart(MODE),open=canOpen(MODE);
 const pilot=start?'<option value="independent">Independent review · A, B and a tie-breaker</option><option value="committee">Committee review · any reviewer can start</option>':'';
 const recovery=open?'<button class="button secondary" id="rc-independent-last" type="button">Reopen last independent round</button>':'';
 const handoff=open?'<p class="rc-muted">For independent review, ask separately for the contract address, policy digest and round identity. Committee review uses the same three checks. The first file requires a creation receipt and matching state. Share one confirmed file at a time. Pending actions stay on the original device.</p>':'';
 const scope=start?'<p class="rc-muted">Want to decide as you go? Choose <strong>Independent review</strong>. A and B vote in order. If they disagree, C decides. Clear awards can still be paid. Choose <strong>Committee review</strong> for flexible voting order, another reviewer paying the fee, or a single bonus.</p>':
  open?'<p class="rc-muted">New independent rounds are paused. Open your saved record or confirmed file to check a previous round.</p>':'';
 const lead=`
  <div class="rc-heading">
   <p class="eyebrow">Stellar Testnet · Three recipients</p>
   <h1>Run a round</h1>
   <p>Create a grant pool or pick up the next step from a teammate. Review the fee payer, amount and destination before signing.</p>
   <p class="rc-scope"><strong>Three recipients, one held award.</strong> The first and third recipients can claim after funding. Two matching votes decide what happens to the second award. See the <a href="/evidence/jdbs/">JDBS rejection and bonus</a> or the <a href="/evidence/sbwd/">SBWD approval</a>. The nine-step preset with both bonuses claimed has offline coverage only. In Independent review, <a href="/evidence/o3e3/">O3E3 shows a tied vote and both bonuses</a>. <a href="/workspace/#policy-comparison">Compare caps before funding</a>.</p>
  </div>
  <p id="rc-mode" class="rc-note">File review only. Wallet and Testnet actions are off here. Use the official RoundClose round page in a browser with JavaScript and user activation support.</p>
  <noscript><p class="rc-note">Enable JavaScript to open local files. You can still <a href="/evidence/sbwd/">follow SBWD on the public site</a> or <a href="/evidence/3gry/">read the earlier 3GRY settlement</a>.</p></noscript>
  <div id="rc-message" tabindex="-1" role="status" aria-live="polite" aria-atomic="true"></div>
  <div id="rc-app" hidden>
   <button type="button" id="rc-jump">Continue a saved round <span aria-hidden="true"> ↓</span></button>
   <div id="rc-entry" class="rc-columns">
    <section class="panel" aria-labelledby="rc-create-title">
     <p class="eyebrow">Organizer</p>
     <h2 id="rc-create-title">Start from a plan</h2>
     <p>In <a href="/workspace/#sponsor">Workspace</a>, enter your own three-recipient roster. Expand <strong>Role addresses, asset and ledger cutoffs</strong>, choose <strong>Use native test XLM</strong>, and hold the second award. Validate the draft, then expand <strong>Save or reopen a practice plan</strong> and download the plan JSON. You can update the deadlines here.</p>
     <label class="rc-field" for="rc-plan">Workspace plan JSON</label>
     <input id="rc-plan" type="file" accept=".json,application/json" aria-describedby="rc-plan-help">
     <small id="rc-plan-help">Up to 32 KB. Use seven distinct Testnet accounts, including the sponsor. Each fee payer needs spendable test XLM.</small>
     <p class="rc-muted">All seven accounts must already exist. New to Testnet? Use <a href="https://developers.stellar.org/docs/build/guides/freighter/connect-testnet">Stellar’s official Varial and test XLM setup guide</a>. File review works without a wallet; signing needs a compatible browser.</p>
     <p class="rc-muted">Creation can cost more than the default 0.1 test XLM fee limit. Only creation allows a higher limit, up to 1.5 test XLM. Review the estimate before signing.</p>
     <label class="rc-field" for="rc-path">${start?'Review method':'Planned sequence'}</label>${scope}
     <select id="rc-path" aria-describedby="rc-path-note">
      <option value="approve">Approval</option>
      <option value="reject-all">Reject · both bonuses</option>
      <option value="reject-residual">Reject · one unclaimed</option>${pilot}
     </select>
     <p id="rc-path-note" class="rc-muted" role="status">The first award is claimed before review. Two approvals unlock the second. The third recipient can still claim through the cutoff. Only an unclaimed award returns to the sponsor.</p>
     <fieldset id="rc-payers">
      <legend>Who will pay each claim fee?</legend>
      <p>Each claim pays the fixed recipient. Reviewer A can submit it and cover the network fee.</p>
      <label class="rc-field" for="rc-first">First award · clear</label>
      <select id="rc-first"><option value="">Choose a fee payer</option><option value="reviewer-a-relay">Reviewer A</option><option value="recipient">First recipient</option></select>
      <label class="rc-field" id="rc-payer-label" for="rc-held">Second award · held</label>
      <select id="rc-held"><option value="">Choose a fee payer</option><option value="reviewer-a-relay">Reviewer A</option><option value="recipient">Second recipient</option></select>
     </fieldset>
     <button id="rc-review" class="button primary" type="button">Review plan</button>
    </section>
    <section class="panel" aria-labelledby="rc-handoff-title">
     <p class="eyebrow">All roles</p>
     <h2 id="rc-handoff-title" tabindex="-1">Continue a round</h2>
     <p>Open the latest round file from your teammate. Confirm the contract address separately. For rejection, ask separately for the sequence code too. The file includes public terms, receipts and any unresolved transaction hash${open?' for the preset guides':''}.</p>${handoff}
     <label class="rc-field" for="rc-file">Round file JSON</label>
     <input id="rc-file" type="file" accept=".json,application/json" aria-describedby="rc-file-help">
     <small id="rc-file-help">Up to 8 MB. Anyone can review the file without a wallet.</small>
     <button class="button primary" id="rc-open" type="button">Open round file</button>
     <h3>Saved in this browser</h3>
     <p>If a page closed before a result appeared, reopen your latest record and check the original hash.</p>
     <button class="button secondary" id="rc-last" type="button">Reopen last saved round</button>${recovery}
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
   <p>Reviewers decide how to vote. Selecting a sequence does not lock their votes or prevent eligible claims. On rejection the clear recipients can claim separate bonuses under the original cap. After the claim deadline, someone must pay the fee to close. Any unclaimed amount returns to the original sponsor.</p>
   <p>${open?'An unexpected action outside your verified file pauses the guide.':'A different vote, another claim or a changed balance stops this sequence.'} <a href="/inspect/">Inspect a contract</a> or <a href="/evidence/sbwd/">see the SBWD payments and receipts</a>.</p>
   <p>Use only public addresses. Never enter a recovery phrase or secret key. No real funds are involved.</p>
  </footer>`;
 return shell('/round','Run a round',lead).replace('</head>','<link rel="stylesheet" href="/round/flow.css"></head>')
  .replace('</body>','<script src="/stellar-sdk.min.js" defer></script><script src="/round/flow.js" defer></script></body>');
}
module.exports=Object.freeze({page});
