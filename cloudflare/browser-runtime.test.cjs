'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'cloudflare-dist'),S=require('@stellar/stellar-sdk'),M=require('../app/product-model.cjs'),R=require('../app/public-native-round-readonly.cjs');
const f=JSON.parse(fs.readFileSync(path.join(root,'evidence/sbr7q/final-state-derived.json'))),entry=fs.readFileSync(path.join(__dirname,'browser-entry.js'),'utf8'),bundle=fs.readFileSync(path.join(dist,'roundclose-browser.js'),'utf8'),sdk=fs.readFileSync(path.join(dist,'stellar-sdk.min.js'),'utf8');
function browser(){const ctx=vm.createContext({TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView,Buffer:undefined,console,crypto:crypto.webcrypto,structuredClone,URL,URLSearchParams,fetch:()=>{throw Error('NO_EXTERNAL')},AbortSignal,AbortController,Event,EventTarget,MessageEvent,Headers,Request,Response,ReadableStream,TransformStream,Blob,FormData,performance,setTimeout,clearTimeout,atob,btoa});
 try{vm.runInContext(sdk,ctx)}catch(e){throw Error('SDK browser VM: '+e.message);}assert.equal(typeof ctx.StellarSdk.hash,'function');
 assert.ok(bundle.includes(entry));try{vm.runInContext(bundle.replace(entry,'globalThis.fixtureModules={model:RC_REQUIRE("./product-model.cjs"),reader:RC_REQUIRE("./public-native-round-readonly.cjs"),view:RC_REQUIRE("./product-view.cjs"),probe:RC_REQUIRE("./closed-round-probe.cjs"),operator:RC_REQUIRE("./operator-state-reconciliation.cjs"),register:RC_REQUIRE("./operator-state-register.cjs"),recorded:RC_REQUIRE("./recorded-operator-snapshots.cjs"),award:RC_REQUIRE("./recipient-award-notice.cjs"),policy:RC_REQUIRE("./organizer-policy-artifact.cjs"),policyView:RC_REQUIRE("./organizer-policy-view.cjs")};'),ctx)}catch(e){throw Error('browser modules: '+e.message);}return ctx.fixtureModules;}
const j=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v);
test('actual shipped browser bundle executes exact planner SHA/manifest and lifecycle parity',()=>{
 const b=browser().model,n=M.buildDraft(),bx=b.buildDraft();assert.equal(j(b.exportPracticeManifest(bx)),j(M.exportPracticeManifest(n)));let x=bx,y=n;
 for(const [a,i] of [['fund'],['claim-base',0],['approve',0],['approve',1],['claim-tranche',2],['claim-passed'],['close']]){x=b.reduce(x,a,i);y=M.reduce(y,a,i);assert.equal(j(x.state),j(y.state));assert.equal(j(b.accounting(x)),j(M.accounting(y)));}
 const man=JSON.stringify(b.exportPracticeManifest(x)),reopened=b.importPracticeManifest(man);assert.equal(reopened.state.funded,false);assert.equal(j(b.exportPracticeManifest(reopened)),man);assert.throws(()=>b.importPracticeManifest(man.replace('draftSha256','bad')));
});
test('actual shipped browser SDK + reader replay exact public state, wrong code denied, no transport',()=>{
 const b=browser().reader,input={round:f.round,batchRaw:JSON.stringify(f.batch),horizonRaw:JSON.stringify(f.horizon),checkpointRaw:JSON.stringify(f.checkpoint),clock:f.clock};
 assert.equal(j(b.project(input)),j(R.project(input)));assert.equal(b.project(input).closed,true);assert.equal(b.project(input).nativeSurplus,'0');
 const donation=structuredClone(f),key=R.keys(f.round).balance,row=donation.batch.result.entries.find(x=>x.key===key),d=S.xdr.LedgerEntryData.fromXDR(row.xdr,'base64'),amount=d.contractData.val.map.find(x=>S.scValToNative(x.key)==='amount');amount.val=S.xdr.ScVal.scvI128(new S.xdr.Int128Parts({hi:S.xdr.Int64.fromString('0'),lo:S.xdr.Uint64.fromString('1')}));row.xdr=d.toXDR('base64');const donated={...input,batchRaw:JSON.stringify(donation.batch)};assert.equal(j(b.project(donated)),j(R.project(donated)));assert.equal(b.project(donated).nativeSurplus,'1');assert.equal(j(b.keys(f.round)),j(R.keys(f.round)));
 const c=structuredClone(f),k=R.keys(f.round);c.batch.result.entries.find(x=>x.key===k.code).xdr=c.batch.result.entries.find(x=>x.key===k.round).xdr;assert.throws(()=>b.project({...input,batchRaw:JSON.stringify(c.batch)}),/WASM/);assert.throws(()=>b.keys(S.Asset.native().contractId(S.Networks.TESTNET)));
});
test('static dist explicit only, CSP forms cannot POST, no private/raw paths',()=>{
 const files=[];function rec(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())rec(p);else files.push(path.relative(dist,p));}}rec(dist);
 const o3e3=['creation','funding','a-vote','split','first-clear','clear-awards','tie-break','first-bonus','bonuses'];
 if(require('../evidence/o3e3/receipt-index.json').closed)o3e3.push('close');
 const jdbs=['creation','funding','first-claim','clear-awards','first-vote','votes','bonus'];
 if(require('../evidence/jdbs/receipt-index.json').closed)jdbs.push('close');
 assert.deepEqual(files.sort(),['evidence/o3e3/index.html',...o3e3.map(k=>'reports/o3e3/after-'+k+'.json'),
  'reports/o3e3/receipt-index.json','reports/o3e3/intended-policy.json','reports/o3e3/notice-1.json','reports/o3e3/notice-2.json','reports/o3e3/notice-3.json',
  'evidence/jdbs/index.html',...jdbs.map(k=>'reports/jdbs/after-'+k+'.json'),
  'reports/jdbs/receipt-index.json','reports/jdbs/intended-policy.json','reports/jdbs/notice-1.json','reports/jdbs/notice-2.json','reports/jdbs/notice-3.json',
  'evidence/sbwd/index.html','reports/sbwd/after-awards.json','reports/sbwd/after-close.json','reports/sbwd/after-votes.json','reports/sbwd/intended-policy.json','reports/sbwd/notice-1.json','reports/sbwd/notice-2.json','reports/sbwd/notice-3.json','reports/sbwd/receipt-index.json',
  'round/index.html','round/flow.css','round/flow.js','evidence/3gry/index.html','reports/3gry/accounting.csv','reports/3gry/after-awards.json','reports/3gry/after-close.json','reports/3gry/after-funding.json','reports/3gry/comparison.json','reports/3gry/horizon-observation-20261228.json','reports/3gry/intended-policy.json','reports/3gry/notice-1.json','reports/3gry/notice-2.json','reports/3gry/notice-3.json','reports/3gry/receipt-index.json','404.html','LICENSES.txt','compare/index.html','compare/change.css','compare/change.js','_headers','evidence/index.html','favicon.svg','guide/index.html','index.html','inspect/index.html','policy/index.html','product.css','proof/recorded-timeout/index.html','reports/rcusd-dec18/horizon-effects-observation-20261228.json','reports/sbr7q-reconciliation.csv','reports/sbr7q-reconciliation.json','roundclose-browser.js','stellar-sdk.min.js','workspace/index.html','award/index.html','award/notice.css',...['CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q/6440875','CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q/6450534','CBDZTTTNPIRMOZMV3SQ4YTCXMCPVC5QKBPMUYIM4LTQL3VAMBVCPITOT/6458528'].flatMap(r=>[1,2,3].flatMap(i=>['index.html','notice.json'].map(f=>'award/'+r+'/'+i+'/'+f)))].sort());
 const h=fs.readFileSync(path.join(dist,'_headers'),'utf8');assert.match(h,/form-action 'none'/);assert.match(h,/connect-src https:\/\/soroban-rpc.testnet.stellar.gateway.fm https:\/\/horizon-testnet.stellar.org/);const home=fs.readFileSync(path.join(dist,'index.html'),'utf8'),proof=fs.readFileSync(path.join(dist,'evidence/index.html'),'utf8');assert.match(home,/Public Testnet/);assert.match(proof,/0\.8/);assert.equal(new Set([...proof.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([a-f0-9]{64})"/g)].map(x=>x[1])).size,13);assert.doesNotMatch(home,/Request personal wallet signature/);
});

test('pristine draft warning is explicitly hidden despite feedback presentation rules',()=>{const css=fs.readFileSync(path.join(dist,'product.css'),'utf8'),html=fs.readFileSync(path.join(dist,'workspace/index.html'),'utf8');assert.match(css,/#draft-dirty\[hidden\]\{display:none\}/);assert.match(html,/<p id="draft-dirty" class="feedback" role="status" tabindex="-1" hidden>/);});

test('static reports are exact re-derived public packet and CSV, linked without raw receipt exposure',()=>{const P=require('../app/sbr7q-packet.cjs'),p=P.buildPacket();assert.equal(fs.readFileSync(path.join(dist,'reports/sbr7q-reconciliation.json'),'utf8'),P.J(p));assert.equal(fs.readFileSync(path.join(dist,'reports/sbr7q-reconciliation.csv'),'utf8'),P.csv(p));const html=fs.readFileSync(path.join(dist,'evidence/index.html'),'utf8');assert.match(html,/Download verified JSON/);assert.match(html,/Download CSV/);});

 test('shipped browser closed guard is fixed to SBR7Q; one unsigned body and synthetic refusal, no actual network',()=>{const b=browser().probe,n=require('../app/closed-round-probe.cjs'),meta=S.xdr.TransactionMeta.fromXDR(require('../evidence/sbr7q/clear.json').result.resultMetaXdr,'base64'),account=meta.v4.txChangesBefore.find(c=>c.type==='ledgerEntryUpdated'&&c.updated.data.type==='account').updated,row={key:n.keys[4],xdr:account.data.toXDR('base64'),lastModifiedLedgerSeq:account.lastModifiedLedgerSeq},batch={...f.batch,result:{...f.batch.result,entries:[...f.batch.result.entries,row]}},input={batchRaw:JSON.stringify(batch),horizonRaw:JSON.stringify(f.horizon),checkpointRaw:JSON.stringify(f.checkpoint),clock:f.clock},x=b.project(input),y=n.project(input);assert(b.available&&n.available);assert.equal(j(x),j(y));assert.equal(b.makeUnsigned(x,f.clock),n.makeUnsigned(y,f.clock));const err={latestLedger:y.ledger,error:'HostError: Error(Contract, #3) synthetic only'};assert.equal(j(b.denial(err,x,x)),j(n.denial(err,y,y)));assert.throws(()=>b.denial({...err,error:'HostError: Error(Contract, #7)'},x,x));const html=fs.readFileSync(path.join(dist,'inspect/index.html'),'utf8');assert.match(html,/6,458,171/);assert.match(html,/That check used a loopback origin/);assert.match(html,/29 December 2026 at 13:09 UTC, signed-out Chrome on <strong>roundclose[.]dolepee[.]com<\/strong> reproduced the expected State refusal [(]code 3[)]/);assert.match(html,/pre-read, unsigned simulation and post-read all used ledger 6,505,217/);assert.match(html,/These historical observations are not current checks/);assert.doesNotMatch(html,/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/);});

test('shipped browser operator report and CSV rederive the exact actual captured public state with no transport',()=>{const b=browser(),n=require('../app/operator-state-reconciliation.cjs');for(const x of [require('../qa/sbr7q-state-observed-derived.json'),f,require('../qa/timeout-operator-state-observed.json')]){const q={round:x.round,batchRaw:JSON.stringify(x.batch),horizonRaw:JSON.stringify(x.horizon),checkpointRaw:JSON.stringify(x.checkpoint),clock:x.clock,includeReport:true},bv=b.reader.project(q),nv=R.project(q);assert.equal(j(bv),j(nv));assert.equal(b.operator.csv(bv.reconciliation,bv),n.csv(nv.reconciliation,nv));assert.equal(bv.reconciliation.receiptProvenanceVerified,false);assert.equal(bv.reconciliation.paymentAuthority,false);const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};assert.equal(b.register.save(storage,bv,x.clock).length,1);assert.equal(b.register.load(storage)[0].view.ledger,bv.ledger);}});

test('historical RCUSD companion is visually distinct from native evidence and preserves the thirteen official native receipt links',()=>{const html=fs.readFileSync(path.join(dist,'evidence/index.html'),'utf8');assert.match(html,/Separate issued-test RCUSD round/);assert.match(html,/not Circle USDC or redeemable money/);assert.match(html,/28 of 32 targeted signed receipts/);assert.match(html,/not a separate close transaction/);assert.match(html,/https:\/\/github.com\/dolepee\/roundclose\/tree\/main\/evidence\/rcusd-dec18/);
 const {old,recent,sbr7q}=require('../app/product-evidence.cjs').readEvidence();
 const expected=[...old.recordedReceipts,recent.deploy,recent.fund,...sbr7q.receipts].map(r=>r.hash);
 const links=[...html.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(expected).size,13);
 assert.deepEqual(links.filter(x=>!x.endsWith('/effects')).sort(),expected.sort());
 assert.deepEqual(links.filter(x=>x.endsWith('/effects')).sort(),[
  '4336d2b04ee54632abf362e23fd0d5189adc016d86e7afdac966fbf3a96d0b22/effects',
  'bee3382c0bc9e3fedf1b53636a78d8f9932e481e01fc65405eddcc8c7e06a8fa/effects'
 ]);
});

test('bundled recorded operator snapshots reproduce exact retained public projections without network',()=>{const b=browser(),fixtures={approved:f,timeout:require('../qa/timeout-operator-state-observed.json')};for(const [id,v] of Object.entries(fixtures)){const x=R.project({round:v.round,batchRaw:JSON.stringify(v.batch),horizonRaw:JSON.stringify(v.horizon),checkpointRaw:JSON.stringify(v.checkpoint),clock:v.clock,includeReport:true});assert.deepEqual(JSON.parse(JSON.stringify(b.recorded[id])),x);assert.equal(b.operator.verifyReport(b.recorded[id].reconciliation,b.recorded[id]).reportSha256,x.reconciliation.reportSha256);assert.equal(x.receiptProvenanceVerified,false);}const html=fs.readFileSync(path.join(dist,'inspect/index.html'),'utf8');assert.match(html,/View recorded approval snapshot/);assert.match(html,/View recorded timeout snapshot/);assert.match(html,/View 3GRY recorded approval snapshot/);const exact3gry=fs.readFileSync(path.join(root,'evidence/3gry/after-close.json'),'utf8');const expected3gry=require('../app/policy-settlement-handoff.cjs').importedReport(exact3gry).view;assert.deepEqual(JSON.parse(JSON.stringify(b.recorded['3gry'])),expected3gry);assert.equal(b.operator.verifyReport(b.recorded['3gry'].reconciliation,b.recorded['3gry']).reportSha256,expected3gry.reconciliation.reportSha256);assert.doesNotMatch(JSON.stringify(b.recorded),/envelopeXdr|resultXdr/);});

test('recipient-only browser exporter rederives the same state-only notice for recorded snapshots without transport',()=>{const b=browser(),n=require('../app/recipient-award-notice.cjs');for(const x of Object.values(b.recorded))for(let i=0;i<x.reconciliation.rows.length;i++){assert.equal(j(b.award.buildNotice(x,i)),j(n.buildNotice(x,i)));assert.equal(b.award.buildNotice(x,i).paymentAuthority,false);assert.deepEqual(JSON.parse(j(b.award.buildNotice(x,i).provenance.receiptLinks)),[]);}});

test('shipped browser organizer policy artifact and comparison packet match Node for both retained public observations, no network',()=>{const b=browser(),n=require('../app/organizer-policy-artifact.cjs');for(const v of Object.values(b.recorded)){const a=b.policy.createArtifact(v.reconciliation.policy,'retrospective-example');assert.equal(j(a),j(n.createArtifact(v.reconciliation.policy,'retrospective-example')));assert.equal(j(b.policy.exportComparison(a,v,'retained-provider-observation')),j(n.exportComparison(a,v,'retained-provider-observation')));}assert.equal(j(b.policyView.example()),j(require('../app/organizer-policy-view.cjs').example()));const html=fs.readFileSync(path.join(dist,'policy/index.html'),'utf8');assert.match(html,/Not a commitment or signature/);assert.match(html,/Historical observation/);assert.match(html,/Download comparison packet JSON/);});

test('settlement comparison is a separate offline page with only the retained pool receipt reference',()=>{
  const read = file => fs.readFileSync(path.join(dist, file), 'utf8');
  const page = read('compare/index.html'), js = read('compare/change.js');
  assert.match(read('inspect/index.html'), /href="\/compare\/"/);
  assert.match(page, /connect-src 'none'/);
  assert.match(page, /Public Testnet/);
  assert.doesNotMatch(page, /Private preview/);
  assert.match(page, /Recipient payments stayed at 0.8 test XLM/);
  assert.match(page, /Recipient 3 received no payment/);
  assert.match(page, /6450523/);
  assert.match(page, /src="\.\/change.js"/);
  assert.ok(js.includes(fs.readFileSync(path.join(root,'app','operator-state-change.cjs'),'utf8')));
  assert.doesNotMatch(page + js, /roundclose-browser\.js|soroban-rpc|horizon-testnet|\bfetch\(|WebSocket|XMLHttpRequest|envelopeXdr|signTransaction|sendTransaction|simulateTransaction|sessionStorage|localStorage/);
});

// HTML textareas normalize pasted newlines. Previously saved byte sequences
// are still part of a manifest's draft digest and must survive a clean reopen.
test('saved roster CRLF, CR, LF and mixed separators survive Node and browser model reopen',()=>{
 const b=browser().model,base=M.buildDraft().fields;
 for(const endings of [['\r\n','\r\n','\r\n'],['\r','\r','\r'],['\n','\n','\n'],['\r','\n','\r\n']]){
  const lines=base.csv.replace('Studio North,','"Studio, ""North""",').replace(',600,clear',',600.0000000,clear').split('\n');
  const csv=lines.map((line,i)=>(i?endings[i-1]:'')+line).join('');
  const fields={...base,title:'Saved practice roster',csv};
  const original=M.exportPracticeManifest(M.buildCustomDraft(fields));
  const browserCopy=b.importPracticeManifest(JSON.stringify(original));
  assert.equal(browserCopy.fields.csv,csv);
  assert.equal(j(b.exportPracticeManifest(browserCopy)),j(original));
  const roundtrip=M.importPracticeManifest(j(b.exportPracticeManifest(browserCopy)));
  assert.equal(roundtrip.state.funded,false);
  assert.equal(j(M.exportPracticeManifest(roundtrip)),j(original));
 }
});
test('the plan download and policy file opener stay next to their existing controls',()=>{
 const page=f=>fs.readFileSync(path.join(dist,f,'index.html'),'utf8');
 const work=page('workspace'),open=page('policy'),guide=page('guide');
 const desk=work.slice(work.indexOf('class="practice-detail manifest-desk"'),work.indexOf('id="fund-help"'));
 assert.match(desk,/id="manifest-save"[^>]*>Download plan JSON/);
 assert.match(desk,/href="\/policy\/#open-plan" target="_blank" rel="noopener noreferrer"/);
 assert.match(open,/id="open-plan" tabindex="-1"/);
 assert.match(desk,/id="manifest-export" readonly/);
 assert.match(open,/id="policy-file" type="file"[^>]* hidden disabled>/);
 assert.match(open,/id="policy-choose"[^>]* disabled>Open JSON file/);
 assert.match(open,/id="policy-import" disabled type="button">Validate and open/);
 assert.match(guide,/href="\/policy\/">Check my role/);
 assert.match(guide,/Recipient 3 with Recorded approval · SBR7Q/);
 assert.doesNotMatch(entry,/Continue to organizer policy handoff/);
});

test('browser file and paste inputs produce one identical policy without draft names',async()=>{
 const b=browser(),v=b.policyView;
 const fields=M.buildDraft().fields;
 for(const sep of ['\n','\r\n','\r']){
  const plan=M.exportPracticeManifest(M.buildCustomDraft({...fields,csv:fields.csv.replaceAll('\n',sep)}));
  const raw=JSON.stringify(plan,null,2)+'\n',expected=b.policy.fromManifest(raw);
  const actual=await v.readPolicyFile(new Blob([raw]));
  assert.equal(j(actual),j(expected));assert.equal(j(actual),j(v.openPolicy(raw)));
  assert.equal(actual.origin,'practice-manifest');assert.ok(!j(actual).includes(fields.title));
  const saved=JSON.stringify(actual,null,2)+'\n';
  assert.equal(j(await v.readPolicyFile(new Blob([saved]))),j(actual));
  assert.equal(j(v.openPolicy(saved)),j(actual));
 }
});

test('the local file path rejects ambiguous, changed, oversized and unrelated records',async()=>{
 const b=browser(),v=b.policyView;
 const draft=JSON.stringify(M.exportPracticeManifest(M.buildDraft()));
 const observation=b.recorded.approved;
 const a=b.policy.createArtifact(observation.reconciliation.policy,'retrospective-example');
 const saved=JSON.stringify(a),packet=b.policy.exportComparison(a,observation,'retained-provider-observation');
 let read=false;
 await assert.rejects(v.readPolicyFile({size:33793,arrayBuffer(){read=true;}}));
 assert.equal(read,false);
 for(const bad of ['',new Uint8Array([0xff,0x7b,0x7d]),'{}',draft.replace('Builder awards','Edited title'),
   draft.replace('{"schema":','{"schema":"duplicate","schema":'),
   saved.replace('{"schema":','{"schema":"duplicate","schema":'),saved.padEnd(32769),
   JSON.stringify({...a,artifactSha256:'0'.repeat(64)}),JSON.stringify(packet),JSON.stringify(observation.reconciliation)]){
  await assert.rejects(v.readPolicyFile(new Blob([bad])));
  if(typeof bad==='string')assert.throws(()=>v.openPolicy(bad));
 }
});

test('static checksums cover all outputs and the comparison and workspace inputs',()=>{
 const pins=JSON.parse(fs.readFileSync(path.join(__dirname,'BUILD-PINS.json'),'utf8'));
 const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
 const sums=fs.readFileSync(path.join(__dirname,'STATIC-SHA256SUMS.txt'),'utf8');
 const files=[];
 function enumerate(dir){
  for(const f of fs.readdirSync(dir,{withFileTypes:true})){
   const file=path.join(dir,f.name);
   if(f.isDirectory())enumerate(file);
   else {assert.ok(f.isFile());files.push(path.relative(dist,file).split(path.sep).join('/'))}
  }
 }
 enumerate(dist);
 assert.equal(sums,files.sort().map(f=>sha(fs.readFileSync(path.join(dist,f)))+'  '+f+'\n').join(''));
 assert.equal(sha(sums),pins.staticInventorySha256);
 for(const name of ['cloudflare/browser-entry.js','app/operator-state-change-view.cjs','app/operator-state-change.cjs']){
  assert.ok(Object.hasOwn(pins.staticInputs,name));
 }
 for(const [file,hash] of Object.entries(pins.staticInputs))assert.equal(hash,sha(fs.readFileSync(path.join(root,file))));
 for(const [file,hash] of Object.entries(pins.sourceModules))assert.equal(hash,sha(fs.readFileSync(path.join(root,'app',file))));
});

test('Evidence points directly to the closed notices and distinguishes the pool refund from both awards',()=>{
 const read=key=>fs.readFileSync(path.join(dist,key),'utf8');
 const e=read('evidence/index.html'),award=read('award/index.html');
 const route='/award/#closed-recipients',start=award.indexOf('id="closed-recipients"');
 assert.ok(start>0);
 assert.equal(e.split(route).length,2);
 assert.ok(e.indexOf(route)<e.indexOf('Approved round lifecycle'));
 assert.match(e,/href="\/compare\/">Compare earlier and final states/);
 const section=award.slice(start,award.indexOf('</section>',start));
 const {packet}=require('../app/sbr7q-packet.cjs').buildPacket();
 const list=section.match(/<li>.*?<\/li>/g);
 assert.equal(list.length,3);
 for(const [i,row] of list.entries()){
  const p=packet.rows[i],recipient=i+1;
  const href='/award/'+packet.round+'/'+packet.recordedResult.ledger+'/'+recipient+'/';
  const item=JSON.parse(read(href.slice(1)+'notice.json'));
  const transfer=i===2?p.refundAttribution:p.payout;
  assert.ok(row.includes('href="'+href+'"'));
  assert.equal(item.recipient,p.recipient);
  assert.equal(item.observed.paidStroops,p.paidStroops);
  assert.equal(item.provenance.ledger,packet.recordedResult.ledger);
  assert.ok(row.includes('href="https://horizon-testnet.stellar.org/transactions/'+transfer.hash+'"'));
  assert.equal((row.match(/https:\/\/horizon-testnet/g)||[]).length,1);
  const [receipt]=item.provenance.receiptLinks.filter(a=>a.hash===transfer.hash);
  assert.equal(receipt.destination,i===2?packet.policy.sponsor:p.recipient);
  assert.equal(receipt.kind,i===2?'sponsor-refund':'recipient-payout');
 }
 assert.match(list[0],/0\.6 test XLM paid before either vote/);
 assert.match(list[1],/0\.2 test XLM paid after both approvals/);
 assert.match(list[2],/No payment.*attributes 0\.1 test XLM.*Sponsor refund receipt/);
 assert.doesNotMatch(list[2],/Payment receipt|recipient-payout/);
});
