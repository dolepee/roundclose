'use strict';
// Private source-only normal UI tests. No network, wallet, real funds, or
// attempted transaction. The tiny DOM below models controls and focus only.
const {test}=require('node:test'),a=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {StrKey}=require('@stellar/stellar-sdk');
const view=require('../app/product-view.cjs'),page=require('../app/round-page.cjs');
const {view:roundView}=require('../app/round-views.cjs');
const {mount}=require('../app/round-panel.cjs');
const start=require('../app/round-start.cjs'),tx=require('../app/round-tx.cjs'),obs=require('../app/round-observe.cjs');
const {createRecovery}=require('../app/round-recovery.cjs');
const {createWorkflow}=require('../app/round-workflow.cjs');
const {NATIVE}=require('../app/organizer-policy-artifact.cjs');
const {buildCustomDraft,exportPracticeManifest}=require('../app/product-model.cjs');
const id=i=>StrKey.encodeEd25519PublicKey(createHash('sha256').update('cycle1 UI fixture '+i).digest());
const fields={title:'Community prototype',asset:NATIVE,sponsor:id(0),cap:'0.7',reviewer1:id(1),reviewer2:id(2),reviewer3:id(3),
 now:'6400000',decision:'6402400',claim:'6403600',csv:'name,address,amount,lane\n'+[0,1,2].map(i=>
  ['Fixture '+i,id(i+4),['0.41','0.24','0.35'][i],i===1?'hold':'clear'].join(',')).join('\n')};
const manifest=JSON.stringify(exportPracticeManifest(buildCustomDraft(fields)));
const draft=start.review(manifest,['reviewer-a-relay','recipient']);

class Element {
 constructor(doc,tag){this.doc=doc;this.tagName=tag.toUpperCase();this.children=[];this.attrs=new Map();this.handlers=new Map();this.value='';this.checked=false;this.hidden=false;this.disabled=false;this.files=[];this._text='';this.id='';}
 set textContent(t){this._text=String(t);this.replaceChildren();}
 get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ');}
 get isConnected(){let p=this;while(p&&p!==this.doc.body)p=p.parentNode;return p===this.doc.body;}
 append(...nodes){for(const c of nodes){c.parentNode=this;this.children.push(c);}}
 replaceChildren(...nodes){for(const c of this.children)c.parentNode=null;this.children=[];this.append(...nodes);}
 setAttribute(k,v){this.attrs.set(k,String(v));}
 getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
 removeAttribute(k){this.attrs.delete(k);}
 addEventListener(k,v){if(!this.handlers.has(k))this.handlers.set(k,new Set());this.handlers.get(k).add(v);}
 removeEventListener(k,v){this.handlers.get(k)?.delete(v);}
 focus(){this.doc.focused=this;}
 scrollIntoView(){}
 walk(){return [this,...this.children.flatMap(x=>x.walk())];}
 // A normal user click modeled entirely on a test object, not a browser API.
 click(){for(const fn of this.handlers.get('click')||[])fn({isTrusted:true,currentTarget:this});}
}
function documentMock(){
 const doc={visibilityState:'visible',createElement(tag){return new Element(doc,tag)},addEventListener(){},getElementById(id){return doc.body.walk().find(x=>x.id===id)||null}};
 doc.body=doc.createElement('body');return doc;
}
function setup(){
 const doc=documentMock(),w={document:doc,navigator:{locks:{request(){throw Error('Not used by this fixture')}},userActivation:{isActive:true}},
 crypto:{getRandomValues(){}},addEventListener(){},clearInterval(){},setInterval(){throw Error('No quotes in UI fixture')}};
 w.top=w;
 const add=(root,id,tag='div')=>{const el=doc.createElement(tag);el.id='rc-'+id;root.append(el);return el};
 add(doc.body,'mode').textContent='Offline fixture';add(doc.body,'message');
 const app=add(doc.body,'app'),entry=add(app,'entry');add(app,'jump','button');add(app,'stage');
 for(const key of ['review','open','last','load'])add(entry,key,'button');
 for(const key of ['plan','file','first','held','local-id'])add(entry,key,'input');
 add(entry,'handoff-title','h2');
 add(entry,'path','select').value='approve';
 add(entry,'path-note','p');add(entry,'payer-label','label');
 const recipient=doc.createElement('option');
 doc.getElementById('rc-held').querySelector=sel=>{
  a.equal(sel,'option[value="recipient"]');return recipient;
 };
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const records=createRecovery({deriveRound:tx.deriveRound,storage,isQuote:tx.isQuote,isObservation:obs.isObservation});
 let external=0;const disallowed=()=>{external++;throw Error('NO EXTERNAL ACTION')};
 const flow=createWorkflow({tx,observation:obs,records,transport:{read:disallowed,clock:disallowed,estimate:disallowed,send:disallowed},
 wallet:{access:disallowed,verify:disallowed,sign:disallowed},lock:async(_id,fn)=>fn(),now:()=>5000,monotonic:()=>5000,enabled:()=>false});
 let latest=null;
 mount({w,doc,records,flow,statements:{},remember:x=>{latest=x},last:()=>latest,enabled:()=>false,limit:8000000});
 return {doc,w,records,flow,external:()=>external,$:id=>doc.getElementById('rc-'+id)};
}
const file=raw=>{const b=Buffer.from(raw);return {size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}};
const click=async(x,id)=>{x.$(id).click();await new Promise(r=>setImmediate(r))};
function invalid(x,id,part){const f=x.$(id);a.ok(x.doc.focused===f,'focus did not remain on '+id);a.equal(f.getAttribute('aria-invalid'),'true');a.ok(f.getAttribute('aria-describedby').includes('rc-message'));a.match(x.$('message').textContent,part);}

test('guide and role entry state the exact supported real path and where to choose native XLM',()=>{
 const publicGuide=view.guide(false,true,true,true);
 a.match(publicGuide,/The supported live Testnet path requires Varial and test XLM/);
 a.match(publicGuide,/Role addresses, asset and ledger cutoffs<\/strong>, choose <strong>Use native test XLM/);
 a.match(publicGuide,/Recording|Recorded approval · SBR7Q/);a.match(publicGuide,/Recorded approval · 3GRY/);
 a.match(publicGuide,/The three-recipient Testnet guide separates Varial review and Send/);
 a.doesNotMatch(publicGuide,/Generic live wallet signing, Send and production activation remain held/);
 a.match(view.guide(false,false,false,false),/Generic live wallet signing, Send, public hosting and production activation remain held/);
 const home=view.home(require('../app/product-evidence.cjs').readEvidence(),false,{staticPages:true});
 a.match(home,/Run or continue the Testnet round/);
 a.match(home,/other role links below are practice or historical evidence/);
 const round=page.page(view.shell);
 const scope=round.indexOf('Three recipients, one held award.');
 a.ok(scope>=0&&scope<round.indexOf('id="rc-plan"'));
 a.match(round,/<option value="approve">Approval<\/option>/);
 a.match(round,/Only an unclaimed award returns to the sponsor/);
 a.match(round,/The third recipient can still claim through the cutoff/);
 a.match(round,/JDBS rejection and bonus/);
 a.match(round,/both bonuses claimed has offline coverage only/);
 a.match(round,/The first and third recipients can claim after funding/);
 a.match(round,/Start from a plan/);
});

test('both live reviewer stages display held amount, deadline and fixed recipient beside the vote',()=>{
 const x=setup(),session=x.records.start(draft.inputs,'1'.repeat(64));
 for(const n of [3,4]){
  const doc=documentMock();
  const out=roundView({doc,snapshot:{session:{...session,completed:n},saved:true},draft:null,proposal:null,received:false,online:false,can:()=>false,canSave:true,canCreate:true,on(){}});
  const nodes=out.walk();
  const line=label=>{const at=nodes.findIndex(z=>z.tagName==='DT'&&z.textContent===label);a.ok(at>=0,label);return nodes[at+1].textContent};
  a.equal(line('Held for recipient 2'),id(5));
  a.equal(line('Held policy amount'),'0.24 test XLM');
  a.equal(line('Decision through ledger · inclusive'),'6,402,400');
  a.equal(line('Claims through ledger · inclusive'),'6,403,600');
  a.equal(line('Amount'),'No transfer');
  a.match(out.textContent,/does not submit a reject vote/);
 }
 a.equal(x.external(),0);
});

test('missing plan and fee choices focus exactly the correct local fields and retain the plan',async()=>{
 const x=setup();await click(x,'review');invalid(x,'plan',/complete JSON file/);
 x.$('plan').files=[file(manifest)];await click(x,'review');invalid(x,'first',/each claim fee/);
 a.ok(x.$('plan').files.length);
 x.$('first').value='reviewer-a-relay';await click(x,'review');invalid(x,'held',/each claim fee/);
 a.equal(x.$('first').value,'reviewer-a-relay');
 x.$('held').value='recipient';await click(x,'review');
 a.equal(x.$('phase').textContent,'Review the terms');
 const agree=x.$('agree-plan');await click(x,'choose');invalid(x,'agree-plan',/tick the confirmation/);
 a.ok(x.$('agree-plan')===agree);
 agree.checked=true;await click(x,'choose');a.equal(x.flow.snapshot().session.completed,0);
 const local=x.$('agree-local');await click(x,'persist');invalid(x,'agree-local',/tick the confirmation/);
 a.ok(x.$('agree-local')===local);local.checked=true;await click(x,'persist');
 a.equal(x.flow.snapshot().saved,true);a.equal(x.external(),0);
});

test('received handoff correction keeps the verified contract field when policy digest or consent is missing',async()=>{
 const x=setup(),s=x.records.start(draft.inputs,'2'.repeat(64)),raw=x.records.serialize(s);
 x.$('file').files=[file(raw)];await click(x,'open');
 const expected=x.$('expected'),digest=x.$('digest'),local=x.$('agree-local');
 await click(x,'persist');invalid(x,'expected',/full matching contract address/);
 expected.value=s.round;await click(x,'persist');invalid(x,'digest',/full policy digest/);
 a.ok(x.$('expected')===expected);a.equal(expected.value,s.round);
 digest.value=s.plan.policyDigest;await click(x,'persist');invalid(x,'agree-local',/tick the confirmation/);
 a.ok(x.$('digest')===digest);a.equal(digest.value,s.plan.policyDigest);
 local.checked=true;await click(x,'persist');a.equal(x.flow.snapshot().saved,true);a.equal(x.external(),0);
});

test('a saved receipt whose separate state read failed prioritizes state reconciliation before new wallet controls',()=>{
 const x=setup(),session=x.records.start(draft.inputs,'3'.repeat(64));
 for(const n of [3,7]){
  const doc=documentMock(),out=roundView({doc,snapshot:{session:{...session,completed:n},saved:true,outcome:'RECEIPT'},draft:null,proposal:null,received:false,online:true,can:()=>true,canSave:true,canCreate:true,on(){}});
  const nodes=out.walk();
  a.match(out.textContent,/Receipt saved; state check needed/);
  a.match(out.textContent,n===7?/before sharing this as a reconciled close/:/Awaiting state reconciliation/);
  a.ok(nodes.some(el=>el.id==='rc-check-state'&&el.className.includes('primary')&&!el.disabled));
  a.ok(!nodes.some(el=>['rc-access','rc-connect','rc-quote','rc-sign','rc-send'].includes(el.id)));
  a.ok(nodes.some(el=>el.id==='rc-handoff'));
 }
 const doc=documentMock(),out=roundView({doc,snapshot:{session:{...session,completed:3},saved:true,outcome:'RECONCILED'},draft:null,proposal:null,received:false,online:true,can:()=>true,canSave:true,canCreate:true,on(){}});
 a.ok(out.walk().some(el=>el.id==='rc-access'&&!el.disabled));a.equal(x.external(),0);
});

test('first-time Testnet participants can find official setup and the exact received-file handoff before signing',()=>{
 const guide=view.guide(false,true,true,true),round=page.page(view.shell);
 for(const html of [guide,round])a.match(html,/https:\/\/developers\.stellar\.org\/docs\/build\/guides\/freighter\/connect-testnet/);
 a.match(guide,/Continue a round<\/strong>.*Open round file<\/strong>/s);
 a.match(guide,/Confirm the contract address independently/);
 a.match(guide,/only the named fee payer needs to use Varial/i);
 a.match(guide,/Save in this browser/);
});
