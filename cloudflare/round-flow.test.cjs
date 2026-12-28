'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),{createHash}=require('node:crypto');
const host=require('../app/round-host.cjs'),builder=require('./round-build.cjs');
const load=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const page=file=>load('cloudflare-dist/'+file);
const sha=s=>createHash('sha256').update(s).digest('hex');
const root='https://roundclose.dolepee.com';
function example(){
 const w={location:{origin:root,pathname:'/round/',search:'',hash:''},isSecureContext:true,document:{visibilityState:'visible'},
  navigator:{locks:{request(){}},userActivation:{isActive:false}},crypto:{getRandomValues(){}}};
 w.top=w;
 return w;
}
test('only an exact visible top-level release page is eligible to offer each Testnet control',()=>{
 const w=example();
 for(const task of ['clock','check-state','lookup','retire','access','connect','quote','sign','send'])a.equal(host.permitted(w,task),true);
 for(const task of ['transaction','estimate',undefined,'constructor','__proto__',{},false])a.equal(host.permitted(w,task),false);
 for(const change of [{origin:'https://example.invalid'},{pathname:'/workspace/'},{search:'?mode=send'},{hash:'#wallet'}]){
  const alt=example();Object.assign(alt.location,change);for(const name of ['clock','connect','quote','access','sign','send'])a.equal(host.permitted(alt,name),false);
 }
 const frame=example();frame.top={};a.equal(host.permitted(frame,'check-state'),false);
 const hidden=example();hidden.document.visibilityState='hidden';a.equal(host.permitted(hidden,'lookup'),false);
 const local=example();local.isSecureContext=false;a.equal(host.permitted(local,'clock'),false);
});
test('full wallet capabilities also require user activation support, locks and secure randomness',()=>{
 for(const [drop,clock,state] of [
  [w=>delete w.navigator.locks,true,false],
  [w=>delete w.navigator.userActivation,false,false],
  [w=>w.navigator.userActivation={},false,false],
  [w=>delete w.crypto,true,true]
 ]){
  const w=example();drop(w);
  for(const cap of ['access','connect','quote','sign','send'])a.equal(host.permitted(w,cap),false);
  for(const cap of ['check-state','lookup','retire'])a.equal(host.permitted(w,cap),state);
  a.equal(host.permitted(w,'clock'),clock);
 }
 const w=example();
 for(const field of ['hidden','prerender']){
  w.document.visibilityState=field;
  for(const cap of ['access','connect','quote','sign','send'])a.equal(host.permitted(w,cap),false);
 }
 w.document.visibilityState='visible';w.document.prerendering=true;
 a.equal(host.permitted(w,'send'),false);
});
test('no access, state or recovery gesture can sign, simulate or send. Signing cannot send',()=>{
 const w=example(),state=['getNetwork','getLedgerEntries','getLedgers','horizonPoint'];
 const payer=['isAllowed','isConnected','getAddress','getNetwork:wallet'];
 const expected={'check-state':state,retire:state,clock:['getNetwork','getLatestLedger','getLedgers','horizonPoint'],
  access:payer,connect:[...payer,'requestAccess'],lookup:[...state,'getTransaction'],
  quote:[...state,...payer,'simulateTransaction'],sign:[...state,...payer,'signTransaction'],send:[...state,...payer,'sendTransaction']};
 for(const op of [null,'transaction',...Object.keys(expected)]){
  for(const fn of new Set(['signMessage','getSecret','getAccount','setAllowed','signAuthEntry','send','sign',...Object.values(expected).flat()])){
   a.equal(host.allows(w,op,fn),expected[op]?.includes(fn)===true,String(op)+' '+fn);
   const hidden=example();hidden.document.visibilityState='hidden';
   a.equal(host.allows(hidden,op,fn),false);
  }
 }
});
test('only the round document uses the official reader CSP and its own local script',()=>{
 const headers=page('_headers'),narrow=builder.headers();
 a.ok(headers.endsWith(narrow));
 const broad=headers.slice(0,-narrow.length);
 a.ok(!broad.includes('https://soroban-testnet.stellar.org'));
 a.match(broad,/connect-src https:\/\/soroban-rpc.testnet.stellar.gateway.fm https:\/\/horizon-testnet.stellar.org/);
 for(const rule of ['/round\n','/round/*\n'])a.ok(narrow.includes(rule+'  ! Content-Security-Policy\n  Content-Security-Policy: '));
 a.equal(narrow.split('connect-src https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org\n').length,3);
 for(const value of ["default-src 'none'","script-src 'self'","style-src 'self'","frame-ancestors 'none'","base-uri 'none'","form-action 'none'"])a.ok(narrow.includes(value));
 for(const f of ['index.html','workspace/index.html','inspect/index.html','policy/index.html','evidence/index.html'])
  a.doesNotMatch(page(f),/src="\/round\/flow\.js"/);
 const doc=page('round/index.html');
 a.match(doc,/src="\/round\/flow.js"/);a.match(doc,/<noscript>.*3gry/);
 for(const src of ['index.html','guide/index.html','workspace/index.html'])a.match(page(src),/href="\/round\/"/);
 a.doesNotMatch(doc,/onclick=|action=|src="https?:/);
});
test('the round bundle contains only pinned modules and has no private server or lookup shortcuts',()=>{
 const js=page('round/flow.js'),pins=JSON.parse(load('cloudflare/BUILD-PINS.json')).roundFlow;
 a.equal(sha(js),pins.sha256);
 for(const [k,digest] of Object.entries(pins.modules)){
  if(k.startsWith('./')&&k!=='./product-evidence.cjs')a.equal(sha(load('app/'+k.slice(2))),digest,k);
 }
 for(const n of ['round-host','round-tx','round-observe','round-recovery','round-wallet','round-match','round-rpc','round-workflow','round-statement'])
  a.ok(pins.modules['./'+n+'.cjs']);
 for(const secret of ['/Users/','127.0.0.1:','/api/prepare-role','owner-lifecycle','/api/sign','/api/broadcast','@private/'])
  a.ok(!js.includes(secret),secret);
 a.doesNotMatch(js,/\bS[A-Z2-7]{55}\b/);
 a.doesNotMatch(page('roundclose-browser.js'),/modules\["\.\/round-(tx|wallet|recovery|rpc)\.cjs"\]/);
});
