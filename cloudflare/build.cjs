'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),root=path.resolve(__dirname,'..'),app=path.join(root,'app'),out=path.resolve(root,'cloudflare-dist');
const {createRequire}=require('node:module'),req=createRequire(path.join(root,'package.json')),S=req('@stellar/stellar-sdk'),{readEvidence}=require('../app/product-evidence.cjs'),view=require('../app/product-view.cjs'),model=require('../app/product-model.cjs');
const H=b=>crypto.createHash('sha256').update(b).digest('hex'),write=(n,v)=>{const p=path.join(out,n);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,v);};
if(fs.existsSync(out))throw Error('Refuse to overwrite previously built static artifact. Use a fresh source copy.');
const packageDir=(name)=>{let p=path.dirname(req.resolve(name==='buffer'?'buffer/':name));while(!fs.existsSync(path.join(p,'package.json'))||JSON.parse(fs.readFileSync(path.join(p,'package.json'))).name!==name){const next=path.dirname(p);if(next===p)throw Error('Package root');p=next;}return p;};
const sdkDir=packageDir('@stellar/stellar-sdk'),sdkPkg=JSON.parse(fs.readFileSync(path.join(sdkDir,'package.json')));if(sdkPkg.version!=='17.5.0')throw Error('SDK_PIN');
const sdk=fs.readFileSync(path.join(sdkDir,'dist','stellar-sdk.min.js'));write('stellar-sdk.min.js',sdk);
const mods=['role-address-panel.cjs','role-address-proof.cjs','organizer-round-statement.cjs','organizer-round-intake.cjs','organizer-round-receipts.cjs','organizer-round-progress.cjs','organizer-round-files.cjs','organizer-round-view.cjs','inspection-history.cjs','inspector-browser.cjs','operator-model.cjs','round-accounting.cjs','round-deadline.cjs','product-model.cjs','policy-comparison.cjs','product-view.cjs','public-native-round-readonly.cjs','closed-round-probe.cjs','closed-round-probe-ui.cjs','operator-state-reconciliation.cjs','operator-state-register.cjs','operator-state-change.cjs','operator-state-view.cjs','recipient-award-notice.cjs','recipient-award-widget.cjs','organizer-policy-artifact.cjs','policy-settlement-handoff.cjs','organizer-policy-view.cjs'];
const code=new Map(mods.map(n=>['./'+n,fs.readFileSync(path.join(app,n),'utf8')]));
// Never serve product-evidence.cjs or any raw receipt/module path; the two view
// helpers below are exact pure equivalents, and evidence HTML is built offline.
code.set('./product-evidence.cjs',`const format=n=>{const x=BigInt(n),frac=String(x%10000000n).padStart(7,'0').replace(/0+$/,'');return String(x/10000000n)+(frac?'.'+frac:'')};const receiptUrl=h=>{if(typeof h!=='string'||! /^[a-f0-9]{64}$/.test(h))throw Error('Receipt does not validate');return 'https://horizon-testnet.stellar.org/transactions/'+h;};module.exports={format,receiptUrl};`);
let licenses='RoundClose original MIT license\n'+fs.readFileSync(path.join(root,'LICENSE'),'utf8')+'\n\nStellar SDK 17.5.0 license\n'+fs.readFileSync(path.join(sdkDir,'LICENSE'),'utf8');
const locked=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'))).packages,third=[];
for(const name of ['buffer','base64-js','ieee754']){const p=packageDir(name),pkg=JSON.parse(fs.readFileSync(path.join(p,'package.json')));if(pkg.version!==locked['node_modules/'+name].version)throw Error('DEPENDENCY_PIN');const js=fs.readFileSync(path.join(p,'index.js'),'utf8');code.set(name,js);third.push({name,version:pkg.version,sha256:H(js)});licenses+='\n\n'+name+' '+pkg.version+' license\n'+fs.readFileSync(path.join(p,'LICENSE'),'utf8');}
code.set('node:crypto',`const S=globalThis.StellarSdk,B=require('buffer').Buffer;module.exports={createHash(name){if(name!=='sha256')throw Error('HASH');const chunks=[];return {update(v){chunks.push(B.from(v));return this},digest(enc){const x=B.from(S.hash(B.concat(chunks)));return enc?x.toString(enc):x;}}},randomBytes(n){if(!Number.isInteger(n)||n<1||n>65536)throw Error('RANDOM');return B.from(globalThis.crypto.getRandomValues(new Uint8Array(n)));}};`);
code.set('@stellar/stellar-sdk','module.exports=globalThis.StellarSdk;');
// Vendored CommonJS module, never a window global. Loaded on explicit access check only.
{
 const name='@stellar/varial-sdk',dir=packageDir(name);
 const vendor=fs.readFileSync(path.join(dir,'build','index.min.js'));
 const notice=fs.readFileSync(path.join(dir,'NOTICE.md'));
 const {version}=JSON.parse(fs.readFileSync(path.join(dir,'package.json')));
 if(version!=='7.0.0'||version!==locked['node_modules/'+name].version||
    H(vendor)!=='13b83ece9af439c4cd8eef69e6a0ce41ca3ec386ef588312aa433a897a2dc73c'||
    H(notice)!=='873369f725d9c6f4502b13e2eb488e50817cacb5ff441a4c1323ec330f996e32')throw Error('VARIAL_DEPENDENCY_PIN');
 code.set(name,vendor.toString('utf8'));
 third.push({name,version,sha256:H(vendor),noticeSha256:H(notice)});
 licenses+='\n\n'+name+' '+version+' (Apache 2.0, license text above)\n'+notice.toString('utf8');
}
// Exact historical public-state captures are projected offline; only derived summary/report is bundled.
const stateReader=require('../app/public-native-round-readonly.cjs'),recorded={};
for(const [id,file,inputSha,reportSha] of [
 ['approved','evidence/sbr7q/final-state-derived.json','b129d8a84de4dc5a10448c2b0ef884f13f7b053b0df7ad248213d4c0d6e066cf','6adf809c27f7034400bc2f76e4346eaef29edad8ac33b6c5e7da0e2bde4e67ba'],
 ['timeout','qa/timeout-operator-state-observed.json','233f0fae9b6c8a930108eb8648d92c1d8c50eac8a8a73b29ef5229e86ef0020c','ae01c5de174ca349da8da22070a109f62a79ca619b0a478b97137679c7341382']
]){const bytes=fs.readFileSync(path.join(root,file));if(H(bytes)!==inputSha)throw Error('RECORDED_STATE_PIN');const f=JSON.parse(bytes),x=stateReader.project({round:f.round,batchRaw:JSON.stringify(f.batch),horizonRaw:JSON.stringify(f.horizon),checkpointRaw:JSON.stringify(f.checkpoint),clock:f.clock,includeReport:true});if(x.reconciliation.reportSha256!==reportSha||!x.closed)throw Error('RECORDED_REPORT_PIN');recorded[id]=x;}
// 3GRY's exact retained final report is state-only, not a live read or receipt.
{
 const bytes=fs.readFileSync(path.join(root,'evidence/3gry/after-close.json'));
 if(H(bytes)!=='6ce73f6a66df9b40c7395043172b57b8714c1f6d9ddd9cbf4befcb7aab88ee67')throw Error('RECORDED_STATE_PIN');
 const change=require('../app/operator-state-change.cjs'),x=change.viewFromReport(change.parseReport(bytes.toString('utf8')));
 if(x.round!=='CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY'||x.ledger!==6490884||
    x.reconciliation.reportSha256!=='dbed9cdbe932a6d68e1dfa18591cbc667f2053e9fb90c61326f26478d6cd8a21'||!x.closed||!x.funded||x.state!=='Approved')throw Error('RECORDED_REPORT_PIN');
 recorded['3gry']=x;
}
const sbwd=require('../app/round-sbwd-build.cjs').assets();
if(sbwd.doc.closed){
 const change=require('../app/operator-state-change.cjs'),x=change.viewFromReport(change.parseReport(sbwd.files.get('after-close.json')));
 if(x.round!=='CALZ6YTFTLILJN2BVPS55AV2SRBMTJ4Q6XI3QCENNRDW4PLJTGQOSBWD'||x.ledger!==6499625||
    x.reconciliation.reportSha256!=='fd0af71981c92f2b6f37de311f7144550ab74f81cf2820c56e6c89a5ad17130d'||!x.closed||!x.funded||x.state!=='Approved')throw Error('RECORDED_REPORT_PIN');
 recorded.sbwd=x;
}
const jdbs=require('../app/round-jdbs-build.cjs').assets();
recorded.jdbs=jdbs.view;
const o3e3=require('../app/round-o3e3-build.cjs').assets();
recorded.o3e3=o3e3.view;
code.set('./recorded-operator-snapshots.cjs','module.exports='+JSON.stringify(recorded)+';');
const entry=fs.readFileSync(path.join(__dirname,'browser-entry.js'),'utf8');
let bundle="'use strict';\n(function(){\nconst modules=Object.create(null),cache=Object.create(null);let Buffer;\n";
for(const [n,v] of code)bundle+='modules['+JSON.stringify(n)+']=function(require,module,exports){\n'+v+'\n};\n';
bundle+="function RC_REQUIRE(n){if(Object.hasOwn(cache,n))return cache[n].exports;if(!Object.hasOwn(modules,n))throw Error('MODULE');const m={exports:{}};cache[n]=m;modules[n](RC_REQUIRE,m,m.exports);return m.exports;}\nBuffer=RC_REQUIRE('buffer').Buffer;\n"+entry+"\n})();\n";
write('roundclose-browser.js',bundle);write('LICENSES.txt',licenses+'\n');
const e=readEvidence(),decorate=(html,script=false,inspect=false)=>view.inspectorNav(html,inspect,true).replace('Private preview','Public Testnet').replace('Local practice is not a transaction.','Practice is not a transaction.').replace('</body>',(script?'<noscript><p class="frame">Enable JavaScript for browser-local practice and the optional read-only inspector. Recorded evidence remains available without JavaScript.</p></noscript><script src="/stellar-sdk.min.js" defer></script><script src="/roundclose-browser.js" defer></script>':'')+'</body>');
write('index.html',decorate(view.home(e,false,{staticPages:true})));
write('evidence/sbwd/index.html',decorate(sbwd.html));
for(const [name,data] of sbwd.files)write('reports/sbwd/'+name,data);
write('evidence/jdbs/index.html',decorate(jdbs.html));
for(const [name,data] of jdbs.files)write('reports/jdbs/'+name,data);
write('evidence/o3e3/index.html',decorate(o3e3.html));
for(const [name,data] of o3e3.files)write('reports/o3e3/'+name,data);
const entryO3E3='<a class="button primary" href="/evidence/o3e3/">O3E3 · Split vote · '+o3e3.doc.receiptCount+' receipts</a>';
const entryJDBS='<a class="button secondary" href="/evidence/jdbs/">JDBS · Rejection · '+jdbs.doc.receiptCount+' receipts</a>';
const entrySBWD='<a class="button secondary" href="/evidence/sbwd/">SBWD · Approval · '+sbwd.doc.receiptCount+' receipts</a>';
const additional=require('../app/round-3gry-build.cjs').assets();
const original=view.proof(e,{staticPages:true}).replace('Three native-XLM rounds with exact receipt links, plus a separate historical issued-test RCUSD rejection and capped redistribution proof.', 'O3E3 shows two clear payments during a 1–1 vote. JDBS shows where a rejected award went. SBWD shows an approved award. The earlier 3GRY, SBR7Q and RCUSD records are separate.');
const marker='See payments and award notices</a>';
if(original.split(marker).length!==2)throw Error('EVIDENCE_NAV');
const entry3gry='<a class="button secondary" href="/evidence/3gry/">3GRY · '+additional.doc.receiptCount+' receipts</a>';
const legacyLink='<a class="button primary" href="/award/#closed-recipients">'+marker;
if (original.split(legacyLink).length!==2) throw Error('AWARD_PATH');
const older='<a class="button secondary" href="/award/#closed-recipients">SBR7Q · Award notices</a>';
write('evidence/index.html',decorate(original.replace('<div class="head-actions">','<div class="actions">')
  .replace(legacyLink,entryO3E3+entryJDBS+entrySBWD+entry3gry+older)));
write('evidence/3gry/index.html',decorate(additional.html));
for(const [name,data]of additional.files)write('reports/3gry/'+name,data);
// Publish the exact already-verified historical RCUSD projection as a separate download.
const rcusdWitness=fs.readFileSync(path.join(root,'evidence/rcusd-dec18/horizon-effects-observation-20261228.json'));
if(H(rcusdWitness)!=='90cf1fe8eebad1b736a2291e7c490dc215e1af5e4d97eb81a2947e1b47054636')throw Error('RCUSD_HORIZON_WITNESS_PIN');
write('reports/rcusd-dec18/horizon-effects-observation-20261228.json',rcusdWitness);
const packetModule=require('../app/sbr7q-packet.cjs'),packet=packetModule.buildPacket();write('reports/sbr7q-reconciliation.json',packetModule.J(packet));write('reports/sbr7q-reconciliation.csv',packetModule.csv(packet));
write('guide/index.html',decorate(view.guide(false,true,true,true)));
write('workspace/index.html',decorate(view.workspace(model.buildDraft(),'browser-local-no-token','Browser-local practice needs JavaScript. You can view recorded receipts and recipient notices without it.',false).replace(/<button\b(?![^>]*\bdisabled\b)/g,'<button disabled'),true));
const address=e.sbr7q.round,guard=JSON.parse(fs.readFileSync(path.join(root,'evidence','sbr7q','closed-guard-observation.json'),'utf8'));if(guard.round!==address||guard.status!=='DENIED_STATE'||guard.code!==3||guard.fixtureOnly!==false||guard.signed!==false||guard.submitted!==false||guard.ledgerEntryInclusionProven!==false||guard.preLedger!==6456389||guard.resultSha256!=='7849fd8fd85f9b2467a906c4cd1ab778c2bf8665f56dfb630105804a7933c630')throw Error('GUARD_OBSERVATION_PIN');const browserGuard=JSON.parse(fs.readFileSync(path.join(root,'evidence','sbr7q','closed-guard-browser-observation.json'),'utf8'));if(browserGuard.round!==address||browserGuard.code!==3||browserGuard.preLedger!==6458171||browserGuard.postLedger!==6458171||browserGuard.observedUnsignedSimulations!==1||browserGuard.observedApplicationRequests!==9||browserGuard.productionOriginTested!==false||browserGuard.resultSha256!=='9511b693da4b4e4a522a92321755b6bb745cb78bdc85fff21279d96b42b7172c')throw Error('BROWSER_GUARD_OBSERVATION_PIN');
const guardArchive='<section class="panel proof-panel" aria-label="Recorded closed-round guard observation"><p class="eyebrow">Recorded Testnet simulation / not current</p><h2>Closed round refused another payout.</h2><p>On 26 December 2026 at 17:20 UTC, the official Gateway simulated the first award claim on the already closed SBR7Q round and returned <strong>Denied::State (code 3)</strong>. The pre-read, simulation and post-read shared ledger 6,456,389; observed entries and source sequence were unchanged. No signature, submission or fee. This is an actual recorded unsigned refusal, not another Testnet receipt or a live rejected-vote round.</p><p class="subtle">A separate ordinary isolated Chrome browser using normal cross-origin checks reproduced the refusal at ledger 6,458,171 on 26 December 2026 at 19:48 UTC (nine application requests, one unsigned simulation, no wallet). That check used a loopback origin.</p><p class="subtle">On 29 December 2026 at 13:09 UTC, signed-out Chrome on <strong>roundclose.dolepee.com</strong> reproduced the expected State refusal (code 3). The pre-read, unsigned simulation and post-read all used ledger 6,505,217. The observed entries stayed unchanged. No signature, submission or fee.</p><p class="subtle">These historical observations are not current checks. The seven settlement receipts remain the transaction evidence; a simulation is provider-observed, not cryptographic ledger-entry inclusion proof.</p></section>';
const awardLinks='<div class="inspect-tools" role="group" aria-label="Recorded recipient payouts"><strong>Recipient records</strong><a href="/evidence/o3e3/#awards">O3E3 · Split vote payouts</a><a href="/evidence/jdbs/#awards">JDBS · Rejection payouts</a><a href="/evidence/sbwd/#awards">SBWD · Approval payouts</a></div>';
const inspect=require('../app/inspection-page.cjs').staticPage(view.shell,recorded,guardArchive,awardLinks);
const roundBuilder=require('./round-build.cjs');
const roundFlow=roundBuilder.build({code,app,write,decorate,shell:view.shell,H});
write('policy/index.html',decorate(require('../app/organizer-policy-view.cjs').page(view.shell),true));
for(const [name,data] of require('../app/operator-state-change-build.cjs').assets(code,sbwd,jdbs,o3e3))write(name,data);
write('inspect/index.html',decorate(inspect,true,true));
for(const [name,data] of require('../app/recipient-award-build.cjs').buildAwardAssets(awardLinks))write(name,data);
const timeout=fs.readFileSync(path.join(app,'recorded-timeout-exhibit.html'),'utf8');if(H(timeout)!=='7e7b0a768ae8199712f6aa15f31b603e1a918f151d35339ae7bdbf82ce57e7bd')throw Error('EXHIBIT_PIN');const derived=view.decorateExhibit(timeout),styleHash=crypto.createHash('sha256').update(derived.style).digest('base64');write('proof/recorded-timeout/index.html',derived.html);
write('product.css',fs.readFileSync(path.join(app,'product.css')));
write('favicon.svg',fs.readFileSync(path.join(app,'favicon.svg')));
write('_headers',"/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'sha256-"+styleHash+"'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src https://soroban-rpc.testnet.stellar.gateway.fm https://horizon-testnet.stellar.org\n/favicon.svg\n  Content-Type: image/svg+xml; charset=utf-8\n"+roundBuilder.headers());
write('404.html','<!doctype html><html lang="en"><meta charset="utf-8"><title>RoundClose | Not found</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><h1>Page not found</h1><p><a href="/">Go to RoundClose</a></p></html>');
// The comparison has its own browser bundle. Include it and every output file
// in the same deterministic static inventory as the main workspace.
const inventory=fs.readdirSync(out,{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile())
  .map(entry=>path.relative(out,path.join(entry.parentPath,entry.name)).split(path.sep).join('/'))
  .sort()
  .map(file=>H(fs.readFileSync(path.join(out,file)))+'  '+file+'\n').join('');
fs.writeFileSync(path.join(__dirname,'STATIC-SHA256SUMS.txt'),inventory);
const staticInputs=[...roundBuilder.inputs,
  'app/round-o3e3-build.cjs','app/round-o3e3-view.cjs','evidence/o3e3/files.json',
  ...Object.keys(require('../evidence/o3e3/files.json')).map(k=>'evidence/o3e3/'+k),
  'app/round-jdbs-build.cjs','app/round-jdbs-view.cjs','evidence/jdbs/files.json',
  ...Object.keys(require('../evidence/jdbs/files.json')).map(k=>'evidence/jdbs/'+k),
  'app/round-sbwd-build.cjs','evidence/sbwd/files.json',
  ...Object.keys(require('../evidence/sbwd/files.json')).map(k=>'evidence/sbwd/'+k),
  'app/round-3gry-build.cjs','app/round-file-check.cjs','evidence/3gry/files.json',
  ...Object.keys(require('../evidence/3gry/files.json')).map(k=>'evidence/3gry/'+k),
  'evidence/3gry/horizon-observation-20261228.json',
  'evidence/3gry/verify-horizon-observations.cjs','evidence/rcusd-dec18/proof.json','evidence/rcusd-dec18/horizon-effects-observation-20261228.json',
  'app/product-evidence.cjs','app/inspection-page.cjs','cloudflare/browser-entry.js','cloudflare/build.cjs','app/product.css',
  'app/operator-state-change.cjs','app/operator-state-change-build.cjs',
  'app/operator-state-change-view.cjs','app/operator-state-change.css','app/recipient-award-build.cjs'];
const pins={
  scope:'Static public candidate, no deployment, no server action',
  sdkVersion:sdkPkg.version,sdkBundleSha256:H(sdk),third,
  sourceModules:Object.fromEntries(mods.map(n=>[n,H(fs.readFileSync(path.join(app,n)))])),
  staticInputs:Object.fromEntries(staticInputs.map(n=>[n,H(fs.readFileSync(path.join(root,n)))])),
  roundFlow,bundleSha256:H(bundle),staticInventorySha256:H(inventory),actualDirectCorsVerified:false
};
fs.writeFileSync(path.join(__dirname,'BUILD-PINS.json'),JSON.stringify(pins,null,2)+'\n');
console.log(JSON.stringify(pins,null,2));
