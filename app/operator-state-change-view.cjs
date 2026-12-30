'use strict';

const C = require('./operator-state-change.cjs');
const esc = x => String(x).replace(/[&<>"']/g,
  c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const code = (label, value) => '<p class="contract"><strong>' + esc(label) +
  '</strong><code>' + esc(value) + '</code></p>';
function money(units, signed = false) {
  const n = BigInt(units), v = n < 0n ? -n : n;
  const tail = String(v % 10000000n).padStart(7, '0').replace(/0+$/, '');
  return (n < 0n ? '−' : signed && n > 0n ? '+' : '') + String(v / 10000000n) +
    (tail ? '.' + tail : '');
}

function table(c, title, isRow = false) {
  const columns = [
    ['Paid to recipients', 'paidStroops'],
    ['Eligible', 'observedEligibleStroops'],
    ['Sponsor refund', 'sponsorRefundStroops'],
    ['Remaining', 'remainingCommittedStroops'],
    ['Committed pool', 'committedPoolStroops']
  ];
  if (isRow) {
    columns[0] = ['Paid to recipient', 'paidStroops'];
    columns[2] = ['Sponsor refund share', 'sponsorRefundAttributionStroops'];
    columns[4] = ['Entitlement', 'committedEntitlementStroops'];
  }
  return '<table class="change-table"><caption>' + esc(title) +
    ' · test XLM</caption><thead><tr><th scope="col">Amount</th><th scope="col">Earlier</th>' +
    '<th scope="col">Later</th><th scope="col">Change</th></tr></thead><tbody>' +
    columns.map(([name, k]) => '<tr' + (c.delta[k] !== '0' ? ' class="moved"' : '') +
      '><th scope="row">' + name + '</th><td>' + money(c.before[k]) + '</td><td>' +
      money(c.after[k]) + '</td><td>' + money(c.delta[k], true) + '</td></tr>').join('') +
    '</tbody></table>';
}

function row(r) {
  const title = 'Recipient ' + (r.index + 1);
  const status = r.beforeStatus === r.afterStatus ? esc(r.afterStatus) :
    esc(r.beforeStatus) + ' → ' + esc(r.afterStatus);
  return '<details class="recipient-change"' + (r.changed ? ' open' : '') +
    '><summary><strong>' + title + ' · ' + esc(r.lane) + '</strong> · ' +
    (r.changed ? 'Changed' : 'Unchanged') + '</summary><p>' + status +
    '</p><code class="operator-address">' + esc(r.recipient) + '</code>' +
    table(r, title, true) + '</details>';
}

function reference(label, observation) {
  const s = observation.state;
  return '<h3>' + label + ' · ledger ' + observation.ledger + '</h3><p>' +
    esc(observation.ledgerClosedAt) + ' · ' +
    (s.closed ? 'Closed' : s.funded ? 'Funded' : 'Unfunded') + ' · ' + esc(s.decision[0]) +
    '</p>' + code('Ledger header', observation.headerHash) +
    code('State report SHA-256', observation.reportSha256);
}

function result(c, recordedClose = null, recordedLabel = null, evidenceHref = null) {
  const count = c.changedRecipientIndices.length;
  const headline = !c.settlementChanged ? 'No settlement change' : !count ?
    'Round status changed' : count === 1 ? 'Recipient ' + (c.changedRecipientIndices[0] + 1) +
    ' changed' : count + ' recipients changed';
  const refund = c.totals.delta.sponsorRefundStroops;
  const paid = c.totals.delta.paidStroops;
  const key = (paid === '0' ? 'Recipient payments stayed at ' + money(c.totals.after.paidStroops) :
    'Recipient payments rose by ' + money(paid)) + ' test XLM.' +
    (refund === '0' ? '' : ' The fixed sponsor’s refund rose by ' + money(refund) + ' test XLM.');
  const followup = c.exceptions.length ? '<ul>' + c.exceptions.map(x => '<li><strong>' +
    (x.index === null ? 'Round' : 'Recipient ' + (x.index + 1)) + ' · ' +
    money(x.amountStroops) + ' test XLM</strong><br>' + esc(x.action) + '</li>').join('') +
    '</ul>' : '<p>No outstanding exceptions in the later report.</p>';
  const receipt = recordedClose ? '<section class="change-evidence"><h3>Separate historical receipt</h3>' +
    '<p>The archived close receipt records ' + money(recordedClose.amountStroops) +
    ' test XLM to the fixed sponsor at ledger ' + recordedClose.ledger +
    '. This was one pool transfer. Recipient 3 received no payment.</p>' +
    '<p class="subtle">The offline build replayed seven archived transactions. Only the receipt identifies the transfer ledger.</p>' +
    code('Close transaction hash', recordedClose.hash) +
    code('Replayed packet SHA-256', recordedClose.packetSha256) +
    '<a class="button secondary" href="../reports/sbr7q-reconciliation.json" download>Download separate receipt summary</a></section>' :
    (evidenceHref ? '<p class="subtle">These dated reports show state changes. Receipts are separate. <a href="' + esc(evidenceHref) + '">Check the '+esc(c.round.slice(-4))+' transaction evidence.</a></p>' :
    '<p class="subtle">No receipt is linked to imported reports. Reconcile transfers independently.</p>');
  return '<div class="change-grid"><section class="panel"><p class="eyebrow">' +
    esc(recordedLabel || (recordedClose ? 'Recorded Testnet example · SBR7Q' : 'Imported reports')) +
    ' · historical</p><h2 tabindex="-1" id="change-heading">' + headline + '</h2><p>' + key +
    '</p><p class="subtle">After ledger ' + c.earlier.ledger + ' through ledger ' +
    c.later.ledger + ', inclusive. The snapshots cannot date individual events.</p>' +
    table(c.totals, 'Round totals') +
    '<p class="subtle">Eligibility is part of the remaining amount. Refund shares are derived from the fixed policy and paid awards.</p></section>' +
    '<section class="panel"><h2>What to check</h2>' + followup +
    '<p class="subtle">Decision cutoff ' + c.policy.decision_end + ' · claim cutoff ' +
    c.policy.claim_end + '</p>' + receipt + '</section></div>' +
    '<section class="panel"><h2>Recipient changes</h2>' +
    c.rows.filter(r => r.changed).map(row).join('') +
    c.rows.filter(r => !r.changed).map(row).join('') + '</section>' +
    '<section class="panel"><details><summary>Source reports and verification</summary>' +
    '<p>Each report was checked for internal consistency. A digest cannot prove authorship, ledger inclusion or current availability. No payment is authorized.</p>' +
    code('Round', c.round) + code('Fixed sponsor', c.policy.sponsor) +
    code('Pinned contract code', c.wasmHash) + reference('Earlier', c.earlier) +
    reference('Later', c.later) + code('Change report SHA-256', c.changeSha256) +
    '<p>Keep both source reports with the comparison. An independent verifier can rebuild the comparison from those two files. The separate receipt summary is outside the state export.</p>' +
    '</details><div class="actions" data-downloads></div></section>';
}

function page(retained, examples = {}) {
  const c = C.compareReports(retained.earlier, retained.later);
  return '<section class="pagehead"><div><p class="eyebrow">Grant operations · Read only</p>' +
    '<h1>Compare settlement reports</h1><p>See who was paid, what remained eligible and how much returned to the sponsor between two observations of one round.</p></div></section>' +
    (Object.keys(examples).length ? '<section class="panel" id="change-presets" hidden aria-label="Recorded settlement comparisons"><h2>Choose a recorded comparison</h2><p>O3E3 shows payments during a tie, the deciding vote and both bonuses. JDBS shows rejection and a bonus payment. SBWD shows approval. SBR7Q is a separate historical round. These comparisons run on this device.</p><div class="actions">' +
    [['sbr7q','SBR7Q · Historical close'],...Object.entries(examples).map(([key,value])=>[key,value.label])].map(([key,label])=>'<button class="button secondary" id="change-preset-'+esc(key)+'" type="button" aria-pressed="'+(key==='sbr7q')+'">'+esc(label)+'</button>').join('')+
    '</div></section>' : '') +
    '<details class="panel" id="change-import" hidden><summary>Compare my two reports</summary>' +
    '<p id="change-help">Choose two state-only JSON exports from the inspector. Export the earlier report before saving a newer snapshot of that round. Files stay in this tab.</p>' +
    '<div class="change-grid"><label>Earlier state report<input id="change-a" type="file" aria-describedby="change-help" accept=".json,application/json"></label>' +
    '<label>Later state report<input id="change-b" type="file" aria-describedby="change-help" accept=".json,application/json"></label></div>' +
    '<div class="actions"><button class="button primary" id="change-compare" type="button" disabled>Compare reports</button>' +
    '<button class="button secondary" id="change-example" type="button">Restore recorded example</button></div></details>' +
    '<noscript><p>The historical SBR7Q comparison is available below. Enable JavaScript for additional comparisons and JSON exports. You can still open the <a href="/evidence/o3e3/">O3E3 split</a>, <a href="/evidence/jdbs/">JDBS rejection</a> and <a href="/evidence/sbwd/">SBWD approval</a> records.</p></noscript>' +
    '<p role="status" id="change-status" tabindex="-1"></p><div id="change-results">' +
    result(c, retained.close) + '</div>';
}

function issue(error) {
  const code = error?.message;
  if (code === 'CHANGE_LEDGER_ORDER') return 'Choose two different ledgers and put the earlier report first.';
  if (code === 'CHANGE_ROUND' || code === 'CHANGE_POLICY') return 'Choose reports for the same contract and identical ordered policy.';
  if (code === 'CHANGE_INPUT_SIZE') return 'Choose two nonempty JSON reports of up to 128 KiB each.';
  if (/^CHANGE_(BIT_REGRESSION|FINAL_DECISION|CLOSED|UNFUNDED|DECISION_WINDOW|CLAIM_WINDOW|HEADERS)$/.test(code))
    return 'The observations conflict with the round rules or ledger order. Check the originals.';
  return 'The reports could not be verified. Choose unmodified state-only JSON exports from the inspector.';
}

function mount(doc, retained, examples = {}) {
  const get = id => doc.getElementById('change-' + id);
  const entry = get('import'), area = get('results'), status = get('status');
  const files = [get('a'), get('b')], compare = get('compare');
  let version = 0;
  const presets = {sbr7q:{...retained,label:'Recorded Testnet example · SBR7Q'},...examples};
  function highlight(key) {
    for (const name of Object.keys(presets)) get('preset-'+name)?.setAttribute('aria-pressed',String(name===key));
  }
  function clear() {
    version++;
    area.replaceChildren();
    highlight(null);
    area.removeAttribute('aria-busy');
    compare.disabled = files.some(input => input.files.length !== 1);
    status.textContent = compare.disabled ? 'Select both reports to compare.' : 'Both files selected. Choose Compare reports.';
  }
  function show(a, b, recorded = null) {
    const change = C.compareReports(C.parseReport(a), C.parseReport(b));
    const text = C.serialize(change);
    C.verifyExport(text, a, b);
    const token = version;
    area.innerHTML = result(change, recorded?.close || null, recorded?.label || null, recorded?.evidenceHref || null);
    const actions = area.querySelector('[data-downloads]');
    for (const [name, label, raw] of [
      ['changes', 'Download changes JSON', text], ['earlier', 'Earlier report JSON', a],
      ['later', 'Later report JSON', b]
    ]) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'button ' + (name === 'changes' ? 'primary' : 'secondary');
      button.textContent = label;
      button.addEventListener('click', event => {
        if (!event.isTrusted || token !== version) return;
        try {
          const link = doc.createElement('a');
          const url = URL.createObjectURL(new Blob([raw], {type: 'application/json'}));
          link.href = url;
          link.download = 'roundclose-' + name + '-' + change.round.slice(-8) + '-' +
            change.earlier.ledger + '-' + change.later.ledger + '.json';
          doc.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          status.textContent = label + ' prepared.';
        } catch { status.textContent = 'This browser could not prepare the download.'; }
      });
      actions.append(button);
    }
    status.textContent = recorded ? '' : 'Compared the two selected reports locally.';
  }
  function restore(key = 'sbr7q', focus = false) {
    if(!Object.hasOwn(presets,key))return;
    const selected=presets[key];
    files.forEach(input => { input.value = ''; });
    clear();
    show(C.serialize(selected.earlier), C.serialize(selected.later), selected);
    highlight(key);
    if(focus)get('heading').focus();
  }
  const hashKey=()=>doc.defaultView?.location?.hash?.replace(/^#change-preset-/,'');
  restore(Object.hasOwn(presets,hashKey())?hashKey():'sbr7q');
  for(const name of Object.keys(presets)) {
    get('preset-'+name)?.addEventListener('click',event=>{if(event.isTrusted)restore(name,true);});
  }
  const group=get('presets');
  if(group)group.hidden=false;
  doc.defaultView?.addEventListener('hashchange',()=>{if(Object.hasOwn(presets,hashKey()))restore(hashKey());});
  files.forEach(input => input.addEventListener('change', clear));
  get('example').addEventListener('click', event => {
    if (!event.isTrusted) return;
    restore();
    get('heading').focus();
  });
  compare.addEventListener('click', async event => {
    if (!event.isTrusted || compare.disabled) return;
    clear();
    const current = version;
    compare.disabled = true;
    area.setAttribute('aria-busy', 'true');
    status.textContent = 'Checking both files…';
    try {
      const pair = files.map(input => input.files[0]);
      if (pair.some(f => !f || !f.size || f.size > C.LIMIT)) throw Error('CHANGE_INPUT_SIZE');
      const [a, b] = await Promise.all(pair.map(f => f.text()));
      if (current !== version) return;
      show(a, b);
      get('heading').focus();
    } catch (error) {
      if (current !== version) return;
      area.replaceChildren();
      status.textContent = issue(error);
      status.focus();
    } finally {
      if (current === version) {
        area.removeAttribute('aria-busy');
        compare.disabled = false;
      }
    }
  });
  entry.hidden = false;
}

module.exports = {page, mount, result, money};
