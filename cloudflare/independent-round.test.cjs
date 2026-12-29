'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {MODE,canStart,canOpen,canAct}=require('../app/round-independent-mode.cjs');
const load=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const script=load('cloudflare-dist/round/flow.js');
const doc=load('cloudflare-dist/round/index.html');

test('the selected build mode consistently gates entry and handoff on the real generated page',()=>{
 assert.ok(['enabled','off','recovery','inspect'].includes(MODE));
 assert.equal(doc.includes('value="independent"'),MODE==='enabled');
 assert.equal(doc.includes('id="rc-independent-last"'),MODE!=='off');
 assert.equal(doc.includes('New independent rounds are paused'),MODE==='inspect'||MODE==='recovery');
 assert.equal(doc.match(/<option value="(approve|reject-all|reject-residual)"/g).length,3);
 assert.ok(doc.indexOf('<option value="approve"')>0);
 assert.ok(script.includes(load('app/round-independent-mode.cjs')));
 assert.ok(script.includes("load('./round-host.cjs').boot(window);"));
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
