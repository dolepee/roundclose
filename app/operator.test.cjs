'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { StrKey } = require('@stellar/stellar-sdk');
const { inspectDraft, sample, units, tokens } = require('./operator-model.cjs');
const { renderOrganizer } = require('./operator-view.cjs');
const { createOperatorServer } = require('./operator-server.cjs');

const fixture = (amount, held = 2) => [
  'name,address,amount,lane',
  ...amount.map((value, i) => ['Grant ' + (i + 1), StrKey.encodeEd25519PublicKey(Buffer.alloc(32, i + 1)),
    value, i === held ? 'hold' : 'clear'].join(',')),
].join('\n');

test('fictional worksheet separates unsubmitted amounts from actual payments', () => {
  const result = inspectDraft(sample);
  assert.deepEqual(result.errors, []);
  const p = result.preview;
  assert.equal(tokens(p.total), '3,200');
  assert.equal(tokens(p.queued), '2,550');
  assert.equal(tokens(p.held), '650');
  assert.equal(p.paid, 0n);
  assert.equal(p.policy.dispute, 2);
  assert.equal(p.policy.baseline.length, 4);
  assert.equal(p.grants.reduce((sum, x) => sum + x.bonus, 0n), p.held);
  assert.ok(p.grants.every(x => x.amount + x.bonus <= BigInt(p.policy.recipient_cap)));
});

test('mirror retains cap, exact units, and immutable input order for rounding ties', () => {
  const p = inspectDraft({ ...sample, cap: '0.0000003', csv: fixture(['0.0000001','0.0000001','0.0000001']) }).preview;
  assert.deepEqual(p.grants.map(x => x.bonus), [1n, 0n, 0n]);
  const q = inspectDraft({ ...sample, cap: '0.000001', csv: fixture(['0.0000009','0.0000008','0.0000003']) }).preview;
  assert.deepEqual(q.grants.map(x => x.bonus), [1n, 2n, 0n]);
  assert.equal(units('0.0000001'), 1n);
  for (const bad of ['0','-3','0.00000001','5.00000000','1,002','1e2','1844674407370.9551616']) assert.equal(units(bad), null);
  assert.equal(units('1844674407370.9551615'), 18_446_744_073_709_551_615n);
  const over = inspectDraft({ ...sample, cap: '1844674407370.9551615', csv: fixture(['1844674407370','3','1']) });
  assert.equal(over.preview, null);
  assert.ok(over.errors.some(x => x.message.includes('combined pool')));
});

test('blocking input: reviewer collision, duplicate recipient, and wrong lane or cutoff', () => {
  const rows = sample.csv.split('\n');
  const duplicate = rows[1].split(',')[1];
  const bad = [rows[0], rows[1], rows[2].replace(/G[A-Z2-7]{55}/, duplicate), rows[3].replace(',hold', ',paid'), rows[4]].join('\n');
  const p = inspectDraft({ ...sample, sponsor: sample.reviewer1, reviewer2: sample.reviewer1, decision: sample.now, csv: bad });
  assert.equal(p.preview, null);
  for (const term of ['organizer cannot also','distinct account','Decision cutoff','appeared earlier','paid is never','exactly one']) {
    assert.ok(p.errors.some(x => x.message.includes(term)), term);
  }
});
test('blocks insufficient cap and preserves quoted CSV labels and safe HTML rendering', () => {
  const impossible = inspectDraft({ ...sample, cap: '1000', csv: fixture(['1000','999','650']) });
  assert.equal(impossible.preview, null);
  assert.ok(impossible.errors.some(x => x.message.includes('lack room')));
  const quoted = inspectDraft({ ...sample, title: 'Maria & Co <Worksheet>', csv: sample.csv.replace('Bicycle Repair Co-op','"Bicycle Repair, ""West"""') });
  assert.equal(quoted.preview.grants[0].name, 'Bicycle Repair, "West"');
  const markup = renderOrganizer(quoted);
  assert.match(markup, /Maria &amp; Co &lt;Worksheet&gt;/);
  assert.match(markup, /Bicycle Repair, &quot;West&quot;/);
  assert.doesNotMatch(markup, /Maria & Co <Worksheet>/);
});
test('real local route supports cold open, sample, changed draft, refusal, and no writes', async t => {
  const app = createOperatorServer();
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const cold = await fetch(origin);
  assert.equal(cold.url, origin + '/organizer');
  assert.equal(cold.status, 200);
  assert.equal(cold.headers.get('cache-control'), 'no-store');
  assert.match(cold.headers.get('content-security-policy'), /form-action 'self'/);
  assert.match(await cold.text(), /Load fictional round/);
  const loaded = await fetch(origin + '/organizer?example=1');
  assert.match(await loaded.text(), /Fictional data loaded/);
  const post = input => fetch(origin + '/organizer/preview', { method: 'POST', body: new URLSearchParams(input) });
  const complete = await post(sample);
  assert.equal(complete.status, 200);
  assert.match(await complete.text(), /Paid<\/dt><dd>0<small>No payment evidence in a draft/);
  const changed = await post({ ...sample, csv: sample.csv.replace(',650,hold', ',700,hold') });
  assert.equal(changed.status, 200);
  assert.match(await changed.text(), /Held<\/dt><dd>700/);
  const wrong = await post({ ...sample, csv: sample.csv.replace(',hold', ',paid') });
  assert.equal(wrong.status, 422);
  assert.doesNotMatch(await wrong.text(), /Inspect draft policy JSON/);
  const reload = await fetch(origin + '/organizer');
  assert.doesNotMatch(await reload.text(), /River District Repair Fund/);
  const unknown = await post({ ...sample, paid: '3200' });
  assert.equal(unknown.status, 400);
});
