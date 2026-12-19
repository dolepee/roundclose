'use strict';
const { tokens, plannerInput, DRAFT_LIMIT } = require('./operator-model.cjs');
const { navigation } = require('./navigation.cjs');

const escape = v => String(v).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const fields = {
  title: ['Round name', 'text'],
  asset: ['Seven-decimal test token contract', 'text'],
  sponsor: ['Organizer address', 'text'],
  cap: ['Maximum per recipient', 'decimal'],
  now: ['Planning ledger', 'numeric'],
  decision: ['Decision cutoff ledger', 'numeric'],
  claim: ['Claim cutoff ledger', 'numeric'],
  reviewer1: ['Reviewer 1 address', 'text'],
  reviewer2: ['Reviewer 2 address', 'text'],
  reviewer3: ['Reviewer 3 address', 'text'],
};

function input(key, value, errors) {
  const [name, mode] = fields[key];
  const messages = errors.filter(x => x.field === key);
  return '<label for="' + key + '">' + name +
    '<input id="' + key + '" name="' + key + '" inputmode="' + mode +
    '" required maxlength="' + (key === 'title' ? 80 : mode === 'text' ? 56 : 24) +
    '" autocomplete="off" spellcheck="false" value="' + escape(value) + '"' +
    (messages.length ? ' aria-invalid="true" aria-describedby="' + key + '-errors"' : '') + '>' +
    (messages.length ? '<span class="field-error" id="' + key + '-errors">' +
      messages.map(x => escape(x.message)).join(' ') + '</span>' : '') + '</label>';
}
function renderChain(input, result, chainError) {
  const f = (id, label, max, required = false) => '<label for="'+id+'">'+label+'</label><input id="'+id+'" name="'+id+'" maxlength="'+max+'" autocomplete="off" spellcheck="false"'+(required?' required':'')+'>';
  return '<section id="testnet-handoff" class="op-notice" aria-labelledby="testnet-heading"><h3 id="testnet-heading">Testnet organizer handoff</h3>'+
   '<p>Start with a deploy plan, verify the confirmed deployment before planning funding, and attach only after both receipts reconcile. This reads Testnet. It never connects a wallet, signs, sends or authorizes a payment.</p>'+
   (chainError ? '<p class="op-note" role="alert">'+escape(chainError)+'</p>' : '')+
   (result ? '<p role="status">Unsigned '+escape(result.phase)+' operation checked on Testnet. Nothing was sent. Keep its salt and the same draft for the next phase.</p>'+
    (result.feePolicy ? '<p>Projected network fee: '+escape(result.feePolicy.estimateXlm)+' test XLM. This phase caps the estimate at '+escape(result.feePolicy.capXlm)+' test XLM. This is not payment approval.</p>' : '')+
    '<label for="operation-plan">Copy unsigned operation and exact checked terms</label><textarea readonly id="operation-plan" rows="8">'+escape(JSON.stringify(result,null,2))+'</textarea>' : '')+
   '<form method="post" action="/organizer/chain#testnet-handoff" class="op-form op-chain-form">'+
   '<textarea name="savedDraft" hidden>'+escape(JSON.stringify(input))+'</textarea>'+
   '<label for="handoffPhase">Choose one phase</label><select name="phase" id="handoffPhase"><option value="deploy">1. Check unsigned deployment</option><option value="fund">2. Verify deployment and check unsigned funding</option><option value="attach">3. Verify both receipts and open funded board</option></select>'+
   f('assetIssuer','Testnet RCUSD issuer public G address',56,true)+f('saltHex','Exact deploy salt, 64 lowercase hexadecimal characters',64,true)+
   f('deployHash','Confirmed deploy hash (required for steps 2 and 3)',64)+f('fundHash','Confirmed fund hash (required for step 3)',64)+
   '<button type="submit">Check selected phase</button></form></section>';
}
function renderPreview(p, data, options) {
  const input = plannerInput(data);
  const line = (label, value, note) => '<div><dt>' + label + '</dt><dd>' + tokens(value) +
    '<small>' + note + '</small></dd></div>';
  const rows = p.grants.map(g => {
    const hold = g.lane === 'hold';
    const additional = g.bonus > 0n ? '+' + tokens(g.bonus) : '0';
    return '<li><div><strong>' + escape(g.name) + '</strong><code>' + escape(g.address) + '</code></div>' +
      '<span class="' + (hold ? 'is-held' : 'is-queued') + '">' + (hold ? 'Held in plan' : 'Queued in plan') +
      '</span><span><small>Base allocation</small>' + tokens(g.amount) +
      '</span><span><small>Bonus if rejected</small>' + additional + '</span></li>';
  }).join('');
  return '<section class="operator-preview" aria-labelledby="preview-heading" id="preview"><h2 id="preview-heading">' +
    escape(p.title) + '</h2><p class="op-muted">Draft preview only. The funding total would be <strong>' +
    tokens(p.total) + '</strong> test token units. No transaction was built, signed or submitted.</p><dl class="op-lanes">' +
    line('Queued', p.queued, 'Cleared awards could be claimed after funding, subject to recipient eligibility.') +
    line('Held', p.held, 'This one allocation waits for a decision after funding.') +
    line('Paid', p.paid, 'No payment evidence in a draft.') + '</dl>' +
    '<h3>Who gets what</h3><ul class="op-rows" aria-label="Grant allocations">' + rows + '</ul>' +
    '<div class="op-outcomes"><p><strong>If approved:</strong> the held amount would go to its original recipient.</p>' +
    '<p><strong>If rejected:</strong> capped bonuses shown above would become claimable by cleared recipients. With no decision, the organizer’s address is the fixed refund destination after expiry.</p></div>' +
    '<details><summary>Inspect draft policy JSON</summary><label for="policy">Copy only if you need to inspect the proposed immutable terms. The JSON is not a transaction.</label>' +
    '<textarea id="policy" readonly rows="10" spellcheck="false">' + escape(JSON.stringify(p.policy, null, 2)) +
    '</textarea></details><details><summary>Copy saved draft JSON</summary><label for="planner-input">' +
    (input.provenance === 'fictional-example' ? 'Fictional example. It cannot be funded.' :
      'User-entered draft, not verified Testnet data. This JSON includes recipient labels. Keep it private.') +
    '</label><p class="op-note">Save a private copy of this JSON. Use Reopen saved draft to resume later.</p>' +
    '<textarea id="planner-input" readonly rows="10" spellcheck="false">' +
    escape(JSON.stringify(input, null, 2)) + '</textarea></details>' +
    (options.chainEnabled && input.provenance === 'entered-draft' ? renderChain(input, options.chainResult, options.chainError) : '') + '</section>';
}
function renderReopen(draftError) {
  return '<details class="op-reopen"' + (draftError ? ' open' : '') + '><summary>Reopen saved draft</summary>' +
    '<p id="reopen-help">Paste the JSON copied from this worksheet. Only draft terms are restored. Nothing is saved or sent to Stellar.</p>' +
    (draftError ? '<p class="op-note" id="reopen-error" role="alert">' + escape(draftError) + '</p>' : '') +
    '<form method="post" action="/organizer/reopen#draft-result" class="op-form">' +
    '<label for="savedDraft">Saved draft JSON</label><textarea id="savedDraft" name="savedDraft" rows="5" required' +
    ' maxlength="' + DRAFT_LIMIT + '" autocomplete="off" spellcheck="false" aria-describedby="reopen-help' +
    (draftError ? ' reopen-error" aria-invalid="true' : '') + '"></textarea><button type="submit">Reopen draft</button></form></details>';
}
function renderOrganizer({ data, errors = [], preview = null, mode = '', draftError = '', integrated = false, chainEnabled = false, chainResult, chainError }) {
  const field = k => input(k, data[k], errors);
  const importErrors = errors.some(x => x.field === 'csv');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
   '<title>Prepare a grant round | RoundClose</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/operator.css"></head>' +
   '<body class="operator"><a class="op-skip" href="#main">Skip to setup</a><header class="round-app-header">' +
   '<a class="brand" href="' + (integrated ? '/' : '/organizer') + '"><span class="mark" aria-hidden="true">R</span>RoundClose</a>' + (integrated ? navigation('organizer') : '') + '<span class="network">Local draft only</span></header>' +
   '<main id="main"><h1>Prepare a grant round</h1><p class="lead">Import an award list, mark the one grant that needs review, and see what can move without waiting for that decision.</p>' +
   '<div class="op-notice"><p>This is a planning worksheet for a seven-decimal test token. It checks the terms you enter, not the current ledger, balances, trustlines or wallet ownership.</p>' +
   '<a href="/organizer?example=1">Load fictional round</a></div>' +
   (mode === 'example' ? '<p class="op-note" role="status">Fictional data loaded. These addresses are examples only. Preview the draft to see how the funding would split.</p>' : '') +
   '<div id="draft-result">' + renderReopen(draftError) +
   (mode === 'reopened' ? '<p class="op-note" role="status">Draft reopened. These are proposed allocations, not payments or a live round.</p>' : '') +
   (errors.length ? '<div class="op-errors" id="errors" role="alert"><h2>Fix these items before previewing</h2><ul>' +
     errors.map(x => '<li><a href="#' + escape(x.field) + '">' + escape(x.message) + '</a></li>').join('') +
     '</ul></div>' : '') +
   (preview ? renderPreview(preview, data, {chainEnabled,chainResult,chainError}) : '') + '</div>' +
   '<form method="post" action="/organizer/preview' + (preview ? '#preview' : '') + '" class="op-form" novalidate>' +
   '<fieldset><legend>Round terms</legend><div class="op-grid">' +
   ['title', 'asset', 'sponsor', 'cap', 'now', 'decision', 'claim'].map(field).join('') +
   '</div><p class="op-note">Use a planning ledger to order the cutoffs. Confirm actual limits and token decimals on Testnet before funding.</p></fieldset>' +
   '<fieldset><legend>Three reviewers</legend><p class="op-note">Use separate accounts. Two matching votes decide the held grant.</p><div class="op-grid">' +
   ['reviewer1','reviewer2','reviewer3'].map(field).join('') + '</div></fieldset>' +
   '<fieldset><legend>Grant import</legend><label for="csv">Paste CSV rows</label><p id="csv-help" class="op-note">' +
   'Use <code>name,address,amount,lane</code> as the header. Use <code>hold</code> for one row and <code>clear</code> for the rest. Lane order is preserved for rounding ties.</p>' +
   '<textarea name="csv" id="csv" rows="8" maxlength="8192" required aria-describedby="csv-help" spellcheck="false"' +
   (importErrors ? ' aria-invalid="true"' : '') + '>' + escape(data.csv) + '</textarea></fieldset>' +
   '<button type="submit">Preview draft</button><p class="op-note">Previewing a draft does not connect to an existing round. Nothing is saved or broadcast.</p></form></main>' +
   '<footer>RoundClose <span>Grant operations / draft planning</span></footer></body></html>';
}
module.exports = { renderOrganizer };
