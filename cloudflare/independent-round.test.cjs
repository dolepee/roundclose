'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {MODE,canStart,canOpen,canAct}=require('../app/round-independent-mode.cjs');
const load=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const script=load('cloudflare-dist/round/flow.js');
const doc=load('cloudflare-dist/round/index.html');

test('the generated guide distinguishes setup, handoff and exports before the wallet step',()=>{
 const guide=load('cloudflare-dist/guide/index.html');
 assert.match(doc,/default 0\.1 test XLM fee limit.*up to 1\.5 test XLM/);
 assert.match(guide,/For a preset choose.*Make a round file.*Download round file/);
 assert.match(guide,/In Independent review.*Assign a contract address.*Check Testnet state/);
 assert.match(guide,/first round file.*creation receipt and state match/);
 assert.match(guide,/Presets also offer a receipt set and printable statement/);
 assert.match(guide,/Leaving without voting keeps the same reviewer next/);
 for(const text of [guide,doc])assert.ok(text.includes('contract address, policy digest and round identity'));
});

test('the selected build mode consistently gates entry and handoff on the real generated page',()=>{
 assert.ok(['enabled','off','recovery','inspect'].includes(MODE));
 assert.equal(doc.includes('value="independent"'),MODE==='enabled');
 assert.equal(doc.includes('value="committee"'),MODE==='enabled');
 assert.equal(doc.includes('id="rc-independent-last"'),MODE!=='off');
 assert.equal(doc.includes('New independent rounds are paused'),MODE==='inspect'||MODE==='recovery');
 assert.equal(doc.match(/<option value="(approve|reject-all|reject-residual)"/g).length,3);
 assert.ok(doc.indexOf('<option value="approve"')>0);
 assert.ok(script.includes(load('app/round-independent-mode.cjs')));
 assert.ok(script.includes("load('./round-host.cjs').boot(window);"));
});
test('committee mode discloses its different order, single bonus and evidence scope on the guide',()=>{
 const guide=load('cloudflare-dist/guide/index.html');
 assert.match(guide,/Committee review for new rounds/);
 assert.match(guide,/A, B or C may vote first/);
 assert.match(guide,/zero bonus has no bonus claim/);
 assert.match(guide,/private Testnet preview, B and C decided without A/);
 assert.match(guide,/C relayed both clear payments and the only bonus/);
 assert.match(guide,/One operator controlled the reviewer accounts/);
 assert.match(guide,/In Independent review and Committee review, the round file itself contains the receipts/);
 assert.doesNotMatch(guide,/This mode has offline test coverage only/);
 assert.match(guide,/pinned Linux recipe matched the retained Testnet WASM using a path prefix from that module/);
 assert.match(guide,/original builder remains unverified/);
 assert.match(doc,/Committee review uses the same three checks/);
 assert.ok(script.includes('roundclose/round-handoff/v4'));
 assert.ok(script.includes('roundclose/round-handoff/v3'));
 assert.ok(!script.includes('committee-review.test.cjs'));
 assert.ok(!script.includes('independent-workflow-fixture'));
});
test('the independent review workflow and journal are local to the round page with no test hooks shipped',()=>{
 const other=load('cloudflare-dist/roundclose-browser.js');
 for(const name of ['round-independent','round-independent-view','round-independent-mode',
    'round-independent-files','independent-files-markers','independent-wire','round-records']){
  const marker='modules["./'+name+'.cjs"]';
  assert.equal(script.split(marker).length,2);
  assert.ok(script.includes(load('app/'+name+'.cjs')));
  assert.equal(other.includes(marker),false);
 }
 for(const code of [script,other,doc]){
  assert.doesNotMatch(code,/roundFixture|independent-adapter\.cjs|independent-\w+-fixture\.cjs|\/qa\/fixture\.js/);
 }
});
test('unexpected modes deny every capability and recovery always preserves original lookup',()=>{
 const funded={proof:{state:{funded:true}},pending:{}};
 for(const mode of ['off','?mode=enabled','#enabled',true,'test','constructor','',undefined,null]){
  assert.equal(canOpen(mode),false);assert.equal(canStart(mode),false);
  for(const task of ['check-state','lookup','retire','access','quote','sign','send'])assert.equal(canAct(mode,funded,task),false);
 }
 for(const mode of ['recovery','inspect']){
  assert.equal(canOpen(mode),true);assert.equal(canStart(mode),false);
  assert.equal(canAct(mode,funded,'lookup'),true);
  for(const task of ['access','quote','sign','send']){
   assert.equal(canAct(mode,{},task),false);
   assert.equal(canAct(mode,funded,task),mode==='recovery');
  }
 }
});
