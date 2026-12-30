'use strict';

// Node-only builder. The browser receives two reconciled reports and one
// separate historical receipt reference, never raw envelopes or a provider.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const C = require('./operator-state-change.cjs');

function retainedPair() {
  const {records, linksFor} = require('./recipient-award-build.cjs');
  const {verifyReport} = require('./operator-state-reconciliation.cjs');
  const [a, b] = records();
  assert.equal(a.id, 'approval-open');
  assert.equal(b.id, 'approval-closed');
  const earlier = verifyReport(a.view.reconciliation, a.view);
  const later = verifyReport(b.view.reconciliation, b.view);
  const c = C.compareReports(earlier, later);
  assert.deepEqual([earlier.ledger, later.ledger], [6440875, 6450534]);
  assert.deepEqual(c.changedRecipientIndices, [2]);
  assert.equal(c.totals.delta.paidStroops, '0');
  assert.equal(c.rows[2].after.paidStroops, '0');
  assert.equal(c.rows[2].delta.sponsorRefundAttributionStroops, '1000000');
  // Rebuild against retained raw successful receipts, independently of both
  // reports. Only one pool-level sponsor transfer falls inside this interval.
  const {packet, packetSha256} = require('./sbr7q-packet.cjs').buildPacket();
  assert.equal(packet.network, c.network);
  assert.equal(packet.round, c.round);
  assert.equal(packet.receipts.length, 7);
  const during = packet.receipts.filter(r => earlier.ledger < r.ledger && r.ledger <= later.ledger);
  assert.equal(during.length, 1);
  const [{stage, hash, ledger, destination, amountStroops}] = during;
  assert.equal(stage, 'close');
  assert.equal(destination, c.policy.sponsor);
  assert.equal(amountStroops, c.totals.delta.sponsorRefundStroops);
  assert.deepEqual(linksFor(b.view, 2, packet).filter(r => r.kind === 'sponsor-refund'),
    [{kind: 'sponsor-refund', hash, ledger, amountStroops, destination}]);
  return {earlier, later, close: {hash, ledger, destination, amountStroops, packetSha256}};
}

// Additional examples use only independently pinned, published state reports.
function sbwdPairs(record = require('./round-sbwd-build.cjs').assets()) {
  const read = name => C.parseReport(record.files.get(name));
  const votes = read('after-votes.json'), awards = read('after-awards.json');
  const pairs = {'sbwd-awards':{label:'SBWD · Votes to awards',earlier:votes,later:awards,
    evidenceHref:'/evidence/sbwd/#action-6'}};
  if (record.doc.closed) pairs['sbwd-close']={label:'SBWD · Awards to close',earlier:awards,
    later:read('after-close.json'),evidenceHref:'/evidence/sbwd/#action-7'};
  for (const pair of Object.values(pairs)) C.compareReports(pair.earlier,pair.later);
  return pairs;
}

// A new decision can change eligibility without transferring funds. The
// following pairs keep it separate from the later bonus claim and close.
function jdbsPairs(record = require('./round-jdbs-build.cjs').assets()) {
  const read = key => C.parseReport(record.files.get('after-'+key+'.json'));
  const clear = read('clear-awards'), votes = read('votes'), bonus = read('bonus');
  const pairs = {
    'jdbs-votes': {label:'JDBS · Rejection votes',earlier:clear,later:votes,evidenceHref:'/evidence/jdbs/#action-5'},
    'jdbs-bonus': {label:'JDBS · Bonus paid',earlier:votes,later:bonus,evidenceHref:'/evidence/jdbs/#action-7'}
  };
  if (record.doc.closed) pairs['jdbs-close']={label:'JDBS · Bonus refund',earlier:bonus,
    later:read('close'),evidenceHref:'/evidence/jdbs/#action-8'};
  for (const pair of Object.values(pairs)) C.compareReports(pair.earlier,pair.later);
  return pairs;
}

// Separate the two clear transfers, the deciding vote and the bonus claims.
// An observed accounting change alone cannot prove transaction order.
function o3e3Pairs(record = require('./round-o3e3-build.cjs').assets()) {
  const read = key => C.parseReport(record.files.get('after-'+key+'.json'));
  const split = read('split'), clear = read('clear-awards'), vote = read('tie-break'), bonuses = read('bonuses');
  const pairs = {
    'o3e3-split': {label:'O3E3 · During the tie',earlier:split,later:clear,evidenceHref:'/evidence/o3e3/#action-5'},
    'o3e3-vote': {label:'O3E3 · Deciding vote',earlier:clear,later:vote,evidenceHref:'/evidence/o3e3/#action-7'},
    'o3e3-bonuses': {label:'O3E3 · Both bonuses',earlier:vote,later:bonuses,evidenceHref:'/evidence/o3e3/#action-8'}
  };
  for (const pair of Object.values(pairs)) C.compareReports(pair.earlier,pair.later);
  return pairs;
}

function assets(code, sbwd, jdbs, o3e3) {
  const V = require('./product-view.cjs'), view = require('./operator-state-change-view.cjs');
  const pair = retainedPair(), examples = {...o3e3Pairs(o3e3),...jdbsPairs(jdbs),...sbwdPairs(sbwd)};
  const source = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
  const modules = new Map();
  for (const name of ['buffer', 'base64-js', 'ieee754', 'node:crypto', '@stellar/stellar-sdk',
    './operator-model.cjs', './round-accounting.cjs', './operator-state-reconciliation.cjs']) {
    assert(code.has(name), 'CHANGE_MODULE');
    modules.set(name, code.get(name));
  }
  for (const name of ['operator-state-change.cjs', 'operator-state-change-view.cjs']) {
    modules.set('./' + name, source(name));
  }
  let js = "'use strict';\n(function() {\nconst modules=Object.create(null),cache=Object.create(null);\n";
  for (const [name, body] of modules) {
    js += 'modules[' + JSON.stringify(name) + ']=function(require,module,exports){\n' + body + '\n};\n';
  }
  js += 'function load(n){if(!Object.hasOwn(modules,n))throw Error("MODULE");if(!cache[n]){' +
    'const m=cache[n]={exports:{}};modules[n](load,m,m.exports);}return cache[n].exports;}\n' +
    'const Buffer=load("buffer").Buffer;\n' +
    'load("./operator-state-change-view.cjs").mount(document,' + JSON.stringify(pair) + ',' + JSON.stringify(examples) + ');\n})();\n';
  const html = V.inspectorNav(V.shell('/compare', 'Compare settlement reports', view.page(pair, examples)), false, true)
    .replace('Private preview', 'Public Testnet')
    .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'">')
    .replace('href="/product.css"', 'href="../product.css"')
    .replace('href="/favicon.svg"', 'href="../favicon.svg"')
    .replace('</head>', '<link rel="stylesheet" href="./change.css"></head>')
    .replace('</body>', '<script defer src="../stellar-sdk.min.js"></script><script defer src="./change.js"></script></body>');
  return new Map([['compare/index.html', html], ['compare/change.js', js],
    ['compare/change.css', source('operator-state-change.css')]]);
}

module.exports = {assets, retainedPair, sbwdPairs, jdbsPairs, o3e3Pairs};

if (require.main === module) {
  try {
    const [mode, ...paths] = process.argv.slice(2);
    assert(mode === '--verify' && paths.length === 3, 'Use --verify earlier.json later.json changes.json');
    const [a, b, change] = paths.map((name, i) => {
      const stat = fs.lstatSync(name);
      assert(stat.isFile() && stat.size > 0 && stat.size <= (i === 2 ? 2 : 1) * C.LIMIT, 'CHANGE_FILE');
      return fs.readFileSync(name, 'utf8');
    });
    const checked = C.verifyExport(change, a, b);
    console.log('MATCH ' + checked.changeSha256 + ' · Both reports reproduce the state comparison. No current state or receipt is proved.');
  } catch {
    console.error('HOLD — two valid independent reports and an exact matching comparison are required.');
    process.exitCode = 72;
  }
}
