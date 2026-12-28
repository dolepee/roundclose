'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.join(__dirname,'..'),load=name=>fs.readFileSync(path.join(root,name),'utf8');
const js=load('cloudflare-dist/roundclose-browser.js'),entry=load('cloudflare/browser-entry.js');
function modules(){
 const no=()=>{throw Error('external activity is not part of this test')};
 const ctx=vm.createContext({TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView,Buffer:undefined,console,crypto:crypto.webcrypto,structuredClone,URL,URLSearchParams,fetch:no,AbortSignal,AbortController,Event,EventTarget,MessageEvent,Headers,Request,Response,ReadableStream,TransformStream,Blob,FormData,performance,setTimeout,clearTimeout,atob,btoa});
 vm.runInContext(load('cloudflare-dist/stellar-sdk.min.js'),ctx);
 a.equal(js.split(entry).length,2);
 // Load the real packed modules with a test entry. No extension or message request.
 vm.runInContext(js.replace(entry,'globalThis.proof=RC_REQUIRE("./role-address-proof.cjs");globalThis.panel=RC_REQUIRE("./role-address-panel.cjs");globalThis.loaded=()=>Object.hasOwn(cache,"@stellar/varial-sdk");globalThis.loadVendor=()=>RC_REQUIRE("@stellar/varial-sdk");'),ctx);
 return ctx;
}
test('packed role verifier checks the unmodified official SEP-53 vector in the browser SDK',()=>{
 const c=modules();
 const account='GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L';
 const sig='fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==';
 a.equal(c.proof.verifyMessage(account,'Hello, World!',sig),true);
 a.equal(c.proof.verifyMessage(account,'Hello, World?',sig),false);
 a.equal(c.loaded(),false);
});
test('local, version-pinned Varial library is lazy and private to the bundle',()=>{
 const c=modules(),pins=JSON.parse(load('cloudflare/BUILD-PINS.json'));
 const pin=pins.third.find(t=>t.name==='@stellar/varial-sdk');
 a.equal(pin.version,'7.0.0');a.equal(pin.sha256,'13b83ece9af439c4cd8eef69e6a0ce41ca3ec386ef588312aa433a897a2dc73c');
 a.equal(c.loaded(),false);a.equal(c.freighterApi,undefined);
 const vendor=c.loadVendor();a.equal(c.loaded(),true);a.equal(c.freighterApi,undefined);
 for(const m of ['isConnected','isAllowed','requestAccess','getNetwork','getAddress','signMessage'])a.equal(typeof vendor[m],'function');
 a.match(load('cloudflare-dist/LICENSES.txt'),/@stellar\/varial-sdk 7\.0\.0/);
});
test('role code uses one explicit connection path and no transaction, persistent store or network client',()=>{
 for(const k of ['proof','panel']){
  const source=load('app/role-address-'+k+'.cjs');
  a.doesNotMatch(source,/\b(fetch|postMessage|XMLHttpRequest|WebSocket|localStorage|indexedDB|sessionStorage|setAllowed|disconnect|signTransaction|signAuthEntry|sendTransaction|simulateTransaction)\b/);
 }
 a.equal(load('app/role-address-proof.cjs').split("invoke(t,'requestAccess')").length,2);
 a.ok(!entry.includes('signMessage'));
 a.match(load('cloudflare-dist/policy/index.html'),/<div id="role-proof" hidden><\/div>/);
});
test('panel expiry announces the result without taking focus from the report',()=>{
 // DOM-only rendering test. A notification stub supplies lifecycle states
 // without a wallet, access checks or a signature.
 let emit;
 const host={},doc={visibilityState:'visible',activeElement:null,defaultView:{location:{},addEventListener(){}},addEventListener(){}};
 const elements=new Map();
 const tag=()=>({append(){},replaceChildren(){},setAttribute(){},addEventListener(){},focus(){doc.activeElement=this},
  set id(v){elements.set(v,this)},get id(){return [...elements].find(([,e])=>e===this)?.[0]}});
 doc.createElement=type=>{const t=tag();if(type==='details')t.open=true;return t};
 const deps={scope:()=>({account:'Public address',label:'Reviewer'}),contextOk:()=>true,
  createCheck:({notify})=>{emit=notify;return {invalidate(){}}}};
 const namespace={exports:{}};
 vm.runInNewContext(load('app/role-address-panel.cjs'),{module:namespace,require:k=>{a.equal(k,'./role-address-proof.cjs');return deps}});
 const binding={raw:'',selection:{}};
 Object.assign(host,tag());
 namespace.exports.mount(doc,host,()=>binding).select();
 const status=elements.get('address-proof-status'),start=elements.get('address-proof-start');
 start.focus();emit({phase:'checking'});a.equal(doc.activeElement,status);
 const connect=elements.get('address-proof-connect'),verify=elements.get('address-proof-confirm'),message=elements.get('address-proof-message');
 a.ok(connect.hidden&&connect.disabled&&verify.hidden&&verify.disabled);
 emit({phase:'offer',expiresAt:120000});
 a.ok(!connect.hidden&&!connect.disabled&&verify.hidden&&verify.disabled);
 a.match(status.textContent,/remember this permission/);connect.focus();
 emit({phase:'connecting'});a.ok(connect.hidden&&connect.disabled&&verify.hidden);a.equal(doc.activeElement,status);
 const text='layout sample\nread this exact text';
 emit({phase:'review',text,expiresAt:120000});
 a.ok(!verify.hidden&&!verify.disabled&&connect.hidden);a.equal(message.textContent,text);
 verify.focus();emit({phase:'confirming',text,expiresAt:120000});
 a.equal(doc.activeElement,status);a.equal(message.hidden,false);a.equal(message.textContent,text);
 a.ok(connect.hidden&&verify.hidden&&verify.disabled);a.match(status.textContent,/Compare the message/);
 const report=tag();report.focus();
 emit({phase:'ended',reason:'EXPIRED'});
 a.match(status.textContent,/expired/);a.equal(doc.activeElement,report);
 a.equal(elements.get('address-proof-message').textContent,'');
 a.equal(elements.get('address-proof-confirm').hidden,true);
 a.equal(start.hidden,false);
});
