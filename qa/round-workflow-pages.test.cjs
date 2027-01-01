'use strict';
const test=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'cloudflare-dist');
const page=route=>fs.readFileSync(path.join(dist,route,'index.html'),'utf8');
const home=page(''),workspace=page('workspace'),proof=page('evidence'),inspector=page('inspect');
const [early,closed,timeout]=require('../app/recipient-award-build.cjs').records().map(m=>m.view);
const lifecycle=require('../app/product-evidence.cjs').readEvidence();

test('the public workflow and guide link directly to the existing roles and correct closed roster',()=>{
 for(const text of [home,workspace,proof,inspector,page('guide')]){
  a.doesNotMatch(text,/\bjudge(?:s)?\b|\bhackathon\b|demo session|role="application"/i);
 }
 for(const [route,id]of [['workspace','sponsor'],['workspace','reviewers'],['workspace','recipients'],
  ['award','closed-recipients'],['award','timeout-closed']]){
  a.equal(page(route).split('id="'+id+'"').length,2);
  if(id!=='timeout-closed')a.ok((home+page('guide')).includes('href="/'+route+'/#'+id+'"'));
 }
 for(const id of ['sponsor','recipients','reviewers','cutoffs']){
  a.match(workspace,new RegExp('href="#'+id+'"'));
  a.ok(workspace.includes('id="'+id+'" tabindex="-1"'));
 }
 a.match(home,/Try a practice round/);a.match(home,/No wallet for practice or recorded evidence\./);
 a.match(home,/Run a three-recipient approval or rejection round with Varial and native test XLM\./);
 a.match(page('guide'),/Two rejections unlock capped bonuses/);
 a.match(page('guide'),/JDBS records rejection and one bonus payment/);
 a.match(page('guide'),/both bonuses claimed has offline coverage only/);
 // The Workspace review is mounted by the script linked from its static page.
 a.match(workspace,/src="\/roundclose-browser\.js"/);
 const client=fs.readFileSync(path.join(dist,'roundclose-browser.js'),'utf8');
 for(const [html,control] of [[page('round'),'rc-path'],[client,'round-path']]){
  const select=html.split('id="'+control+'"')[1]?.split('</select>')[0];
  a.ok(select,control);
  const options=Array.from(select.matchAll(/<option value="([^"]+)"/g),m=>m[1]);
  const presets=['approve','reject-all','reject-residual'];
  // Only the round page can append the two review modes. The three originals
  // remain in their original order with approval still the default.
  const independent=control==='rc-path'&&require('../app/round-independent-mode.cjs').MODE==='enabled';
  a.deepEqual(options,independent?[...presets,'independent','committee']:presets);
  a.doesNotMatch(select,/<option\b[^>]*\sselected\b/);
 }
 a.match(workspace,/Review pool/);a.match(workspace,/900 practice units · 3 recipients/);
 a.match(workspace,/Field Lab \(200 units\)/);a.match(workspace,/needs JavaScript/);
 a.match(page('guide'),/Start with the sample/);
});

test('each timed link opens the exact receipt with its UTC time, transaction hash and ledger',()=>{
 for(const row of lifecycle.sbr7q.receipts){
  const id='receipt-'+row.stage;
  a.equal(proof.split('id="'+id+'"').length,2);
  const receipt=proof.split('id="'+id+'"')[1].split('</li>')[0];
  a.ok(receipt.includes('https://horizon-testnet.stellar.org/transactions/'+row.hash));
  a.ok(receipt.includes('datetime="'+lifecycle.timing.times[row.stage]+'"'));
  a.ok(receipt.includes('Ledger '+row.ledger.toLocaleString('en-US')));
  if(['clear','reviewer-a','reviewer-b'].includes(row.stage))a.ok(home.includes('href="/evidence/#'+id+'"'));
 }
 a.match(home,/731 ledgers/);a.match(home,/1h 00m 55s/);
 a.match(home,/One clear award of 0\.6 test XLM/);
 a.match(home,/0\.1 test XLM clear award went unclaimed/);
 a.doesNotMatch(home,/hours? (saved|faster)|all clear awards (paid|collected)/i);
});

test('home leads with award caps and the fixed refund, retaining the first payment and both receipt intervals',()=>{
 const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
 const opening=readme.split('## Try it without a wallet')[0];
 const hero=home.split('<section class="hero payout-hero"')[1].split('</section>')[0];
 const text=hero.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
 const [,,payment,first,second]=lifecycle.sbr7q.receipts;
 const elapsed=x=>(Date.parse(lifecycle.timing.times[x.stage])-Date.parse(lifecycle.timing.times[payment.stage]))/1000;
 a.deepEqual([elapsed(first),elapsed(second)],[625,3655]);
 for(const value of [opening,text]){
  a.equal(value.match(/\d+(?:\.\d+)?/)[0],'0.6');
  a.match(value,/0\.6 test XLM was paid before either reviewer voted\./);
  a.ok(value.indexOf('either reviewer voted')<value.indexOf('10m 25s'));
  a.ok(value.indexOf('10m 25s')<value.indexOf('1h 00m 55s'));
  a.ok(value.includes('731 ledgers'));
  for(const row of [payment,first,second])a.ok(value.includes(row.ledger.toLocaleString('en-US')));
 }
 a.match(hero,/<h1 id="hero-title">Cap each award\. <em>Lock the refund address\.<\/em><\/h1>/);
 a.match(text,/Before funding,.*rejected award.*bonuses up to the cap.*only to the original sponsor.*0\.6 test XLM/);
 a.ok(hero.includes('href="/evidence/jdbs/#cap"'));
 a.ok(page('evidence/jdbs').includes('id="cap"'));
 a.match(text,/This interval describes one round\./);
 a.match(opening,/This is an observed interval, not a demonstrated time saving against another process\./);
 a.match(opening,/small grant committees and sponsors[\s\S]*Run it in your browser[\s\S]*npm start/);
 a.match(hero,/<a href="\/policy\/">Check my role<\/a>/);
 a.ok(home.indexOf('>Check my role</a>')<home.indexOf('Check my role</strong> above'));
});

test('the initial inspector contains the pinned dated closed state without a current observation',()=>{
 a.ok(inspector.includes('data-archived-round="'+closed.round+'"'));
 a.ok(inspector.includes('datetime="'+closed.closedAt+'"'));
 a.ok(inspector.includes(closed.hash));
 for(const [id,decision] of [['jdbs','Rejection'],['sbwd','Approval']]){
  const target=page('evidence/'+id);
  const link='href="/evidence/'+id+'/#awards">'+id.toUpperCase()+' · '+decision+' payouts</a>';
  for(const surface of [inspector,page('award')])a.equal(surface.split(link).length,2);
  a.equal(target.split('id="awards"').length,2);
  a.ok(target.includes('id="recipients"'));
 }
 a.match(inspector,/Recorded example · Historical state/);
 a.match(inspector,/Ledger 6,450,534/);
 a.match(inspector,/26 Dec 2026 at 09:12:10 UTC/);
 a.match(inspector,/<dt>Paid<\/dt><dd>0\.8<\/dd>/);
 a.match(inspector,/<dt>Returned<\/dt><dd>0\.1<\/dd>/);
 a.match(inspector,/<dt>Remaining<\/dt><dd>0<\/dd>/);
 a.match(inspector,/href="\/award\/#closed-recipients"/);
 a.match(inspector,/id="read-result" hidden><div id="browser-state"><\/div><div id="current-board"><\/div>/);
 a.match(inspector,/id="native-read-button" type="submit" disabled/);
 a.doesNotMatch(inspector,/data-freshness="recent"|id="observed-kind"|Save snapshot locally/);
 a.ok(!inspector.includes(timeout.round)&&!inspector.includes(early.hash));
});

test('the pool rules name strict cutoffs, who can relay and the limitations of this example',()=>{
 for(const part of ['Stellar Asset Contract (SAC)','Separate escrows can pay early','original row order',
  'Reviewer A relayed both claims and the close','operator controlled','ledger sequence is the clock',
  'fee','After the decision cutoff','expire_dispute','while the decision is pending','through the claim cutoff',
  'After the claim cutoff','minus payments and earlier refunds','no dedicated trusted relay']){
  a.ok(home.includes(part),part);
 }
});

test('all new modules and static inputs are pinned to the exact sources in this build',()=>{
 const pins=JSON.parse(fs.readFileSync(path.join(root,'cloudflare','BUILD-PINS.json')));
 const sha=f=>createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex');
 for(const name of ['inspection-history.cjs','inspector-browser.cjs','product-view.cjs']){
  a.equal(pins.sourceModules[name],sha('app/'+name));
 }
 for(const name of ['app/product-evidence.cjs','app/inspection-page.cjs','cloudflare/browser-entry.js','app/product.css']){
  a.equal(pins.staticInputs[name],sha(name));
 }
 a.equal(pins.bundleSha256,sha('cloudflare-dist/roundclose-browser.js'));
 a.equal(pins.actualDirectCorsVerified,false);
});
