'use strict';

// Standalone acceptance route. The normal app, live settlement desk and real
// wallet modules never mount or import this server.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {NativeAttachError,isNativeParticipantFixtureReader}=require('./native-round-read.cjs');
const {tokens}=require('./operator-model.cjs');
const ROUTE='/participant/native-fixture';
const LIMIT=1200, MAX_BODY=LIMIT*3+256;
const headers={
 'Cache-Control':'no-store',
 'Content-Security-Policy':"default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
 'Referrer-Policy':'same-origin',
 'X-Content-Type-Options':'nosniff',
};
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const amount=v=>esc(tokens(BigInt(v)))+' fixture XLM';
const choices={reviewer:'Assigned reviewer in this fixture',recipient:'Assigned recipient in this fixture',unassigned:'No reviewer or recipient assignment in this fixture'};
const invalid=[400,'Use a synthetic participant locator and one checksum-valid public Stellar G address.'];
const unknown=[422,'The fixture receipts and current state could not both be verified. No amounts or assignment are shown.'];
const failures=new Map([
 ['invalid-participant',invalid],
 ['receipt-not-found',[422,'An exact fixture receipt was not found. No amounts or assignment are shown.']],
 ['receipt-outside-retention',[422,'An exact receipt was outside fixture retention. No amounts or assignment are shown.']],
 ['receipt-failed',[422,'An exact fixture transaction failed. No amounts or assignment are shown.']],
 ['state-incomplete',[422,'One fresh pinned fixture state could not be confirmed. No amounts or assignment are shown.']],
 ['ledger-drift',[422,'The fixture advanced without confirming one pinned state. No amounts or assignment are shown.']],
]);
function render({result,error}={}){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Open a participant fixture | RoundClose</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/operator.css"></head>'+
  '<body class="operator native-receipt-view"><a class="op-skip" href="#main">Skip to participant check</a><header class="round-app-header">'+
  '<a class="brand" href="'+ROUTE+'" aria-label="RoundClose participant check"><span class="mark" aria-hidden="true">R</span>RoundClose</a>'+
  '<span class="network">Offline fixture / read only</span></header><main id="main"><h1>Open a round as a participant</h1>'+
  '<p class="lead">Paste a participant locator and enter the public address you want to check.</p>'+
  '<p id="participant-limit"><strong>Synthetic fixture only. This is not live Testnet evidence.</strong> RoundClose does not check wallet ownership or let you vote, claim, sign, or send here.</p>'+
  (error?'<section class="op-errors" id="participant-error" role="alert"><h2>Round not verified</h2><p>'+esc(error)+'</p></section>':'')+
  (result?'<section class="op-notice native-receipt-summary" aria-labelledby="participant-verified"><h2 id="participant-verified">Fixture receipts and fresh state verified</h2>'+
   '<dl class="native-receipt-details"><dt>Round</dt><dd id="participant-round"><code>'+esc(result.round)+'</code></dd>'+
   '<dt>Public address checked</dt><dd id="participant-address"><code>'+esc(result.account)+'</code></dd>'+
   '<dt>Simulated assignment</dt><dd id="participant-role">'+choices[result.assignment]+'</dd>'+
   '<dt>Pinned fixture ledger</dt><dd id="participant-ledger">'+result.ledger+'</dd></dl>'+
   '<dl class="op-lanes"><div><dt>Original round funding</dt><dd id="participant-funded">'+amount(result.fundedStroops)+'</dd></div>'+
   '<div><dt>Funds remaining in round</dt><dd id="participant-remaining">'+amount(result.remainingStroops)+'</dd></div></dl>'+
   '<p>These are whole-round amounts, not a wallet balance, an individual award or a payout receipt.</p></section>':'')+
  '<form class="op-form" method="post" action="'+ROUTE+'" autocomplete="off">'+
   '<label for="locator">Synthetic participant locator</label><p id="locator-help">Paste only the portable locator. Do not paste the private organizer draft, credentials, or transaction data.</p>'+
   '<textarea id="locator" name="locator" required rows="6" maxlength="'+LIMIT+'" spellcheck="false" autocomplete="off" aria-describedby="locator-help"></textarea>'+
   '<label for="account">Public Stellar account to check</label><input id="account" name="account" required minlength="56" maxlength="56" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="participant-limit">'+
   '<button type="submit">Check fixture round and address</button></form></main></body></html>';
}
function send(res,status,body,type='text/html; charset=utf-8'){
 res.writeHead(status,{...headers,'Content-Type':type});res.end(body);
}
async function readForm(req){
 let bytes=0;
 const parts=[];
 for await(const p of req){
  bytes+=p.length;
  if(bytes<=MAX_BODY)parts.push(p);
 }
 if(bytes>MAX_BODY)throw Error();
 const form=new URLSearchParams(Buffer.concat(parts).toString('utf8'));
 const locator=form.get('locator'),account=form.get('account');
 if([...form.keys()].length!==2||!locator||Buffer.byteLength(locator,'utf8')>LIMIT||!account||account.length!==56)throw Error();
 return {locator,account};
}

async function startNativeParticipantFixtureDesk(reader,{port=0}={}){
 if(!isNativeParticipantFixtureReader(reader))throw new TypeError('An explicit offline participant fixture reader is required.');
 const css=new Map(['style.css','operator.css'].map(name=>['/'+name,fs.readFileSync(path.join(__dirname,name))]));
 const plain=(res,s,b)=>send(res,s,b,'text/plain; charset=utf-8');
 const server=http.createServer({requestTimeout:6000},async(req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==origin.slice(7))
   return plain(res,421,'Use the loopback fixture desk.');
  let url;
  try{url=new URL(req.url,origin);}catch{return plain(res,400,'Invalid fixture path.');}
  if(url.origin!==origin||url.search)return plain(res,400,'Use the fixture form, not a URL parameter.');
  if(req.method==='GET'&&url.pathname==='/'){
   res.writeHead(302,{...headers,Location:ROUTE});return res.end();
  }
  if(req.method==='GET'&&css.has(url.pathname))return send(res,200,css.get(url.pathname),'text/css; charset=utf-8');
  if(url.pathname!==ROUTE)return plain(res,404,'Not found in the offline participant desk.');
  if(req.method==='GET')return send(res,200,render());
  if(req.method!=='POST')return plain(res,405,'Use the local fixture form.');
  if(req.headers.origin!==origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))
   return plain(res,403,'Use the same-origin fixture form.');
  if(!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers['content-type']??''))
   return plain(res,415,'Use the participant fixture form.');
  try{
   let input;
   try{input=await readForm(req);}catch{return send(res,invalid[0],render({error:invalid[1]}));}
   const result=await reader.open(input.locator,input.account);
   return send(res,200,render({result}));
  }catch(e){
   const [status,message]=e instanceof NativeAttachError?failures.get(e.code)??unknown:unknown;
   return send(res,status,render({error:message}));
  }
 });
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});
 });
 const origin='http://127.0.0.1:'+server.address().port;
 return {origin,url:origin+ROUTE,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
module.exports={NATIVE_PARTICIPANT_FIXTURE_ROUTE:ROUTE,startNativeParticipantFixtureDesk};
