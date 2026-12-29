'use strict';
// Isolate the transaction workflow from the existing planning, inspection
// and policy surfaces. Include only the dependencies of this route.
const fs=require('node:fs'),path=require('node:path');
const additions=['organizer-testnet-identity','round-observe','round-tx','round-recovery','round-start',
 'round-independent','round-independent-mode','independent-wire','independent-files-markers',
 'round-independent-files','round-records','round-independent-view','round-wallet','round-rpc','round-match','round-statement','round-workflow','round-views','round-panel','round-host'];
const inputs=['cloudflare/round-build.cjs','app/round-page.cjs','app/round-flow.css',...additions.map(a=>'app/'+a+'.cjs')];
function build({code,app,write,decorate,shell,H}){
 const available=new Map(code);
 for(const a of additions)available.set('./'+a+'.cjs',fs.readFileSync(path.join(app,a+'.cjs'),'utf8'));
 const used=new Map();
 function include(k){
  if(used.has(k))return;
  const source=available.get(k);
  if(!source)throw Error('Unknown round module '+k);
  used.set(k,source);
  if(k[0]==='.')for(const match of source.matchAll(/\brequire\(['"]([^'"]+)['"]\)/g))include(match[1]);
 }
 for(const k of ['buffer','base64-js','ieee754','node:crypto','@stellar/stellar-sdk','./round-host.cjs'])include(k);
 for(const a of additions)if(!used.has('./'+a+'.cjs'))throw Error('Unused round module '+a);
 let js="'use strict';\n(function(){\nconst modules=Object.create(null),cache=Object.create(null);let Buffer;\n";
 for(const [name,source] of used)js+='modules['+JSON.stringify(name)+']=function(require,module,exports){\n'+source+'\n};\n';
 js+="function load(name){if(Object.hasOwn(cache,name))return cache[name].exports;if(!Object.hasOwn(modules,name))throw Error('MODULE');const m={exports:{}};cache[name]=m;modules[name](load,m,m.exports);return m.exports;}\nBuffer=load('buffer').Buffer;\nload('./round-host.cjs').boot(window);\n})();\n";
 const page=require('../app/round-page.cjs').page(shell);
 write('round/index.html',decorate(page));write('round/flow.js',js);write('round/flow.css',fs.readFileSync(path.join(app,'round-flow.css')));
 return {sha256:H(js),modules:Object.fromEntries([...used].map(([k,v])=>[k,H(v)]))};
}
function headers(){
 // A separate document policy replaces the wildcard only on the round route.
 // All pre-existing paths retain their original CSP, including the inspector.
 const constraints="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "+
  "form-action 'none'; base-uri 'none'; frame-ancestors 'none'; "+
  'connect-src https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org';
 return ['/round','/round/*'].map(p=>p+'\n  ! Content-Security-Policy\n  Content-Security-Policy: '+constraints+'\n').join('');
}
module.exports={build,inputs,headers};
