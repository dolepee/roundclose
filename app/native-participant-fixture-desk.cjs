'use strict';

// Explicit standalone loopback desks. Neither mode is mounted by the normal
// app. The factory chosen by the caller fixes the reader and provenance.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {NativeAttachError,isNativeParticipantFixtureReader,createOfficialNativeParticipantReader,createNativeReceiptReader}=require('./native-round-read.cjs');
const {tokens}=require('./operator-model.cjs');
const {createNativeCurrentRoundDesk,NATIVE_CURRENT_ROUND_ROUTE,NATIVE_PHASE_REFERENCE_LIMIT}=require('./native-current-round-desk.cjs');
const {FIXTURE_PATH:FIXTURE_ROUTE,PARTICIPANT_PATH:LIVE_ROUTE,PUBLIC_SAMPLE,locatorFromCompact}=require('./native-round-share-link.cjs');
const LIMIT=1200, MAX_BODY=LIMIT*3+256;
const headers={
 'Cache-Control':'no-store',
 'Content-Security-Policy':"default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
 'Referrer-Policy':'same-origin',
 'X-Content-Type-Options':'nosniff',
};
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const amount=(v,live)=>esc(tokens(BigInt(v)))+(live?' test XLM':' fixture XLM');
const choices={reviewer:'Assigned reviewer in this fixture',recipient:'Assigned recipient in this fixture',unassigned:'No reviewer or recipient assignment in this fixture'};
const invalid=live=>[400,'Use a '+(live?'Stellar Testnet':'synthetic')+' participant locator and one checksum-valid public Stellar G address.'];
const unknown=[422,'The fixture receipts and current state could not both be verified. No amounts or assignment are shown.'];
const failures=new Map([
 ['receipt-not-found',[422,'An exact fixture receipt was not found. No amounts or assignment are shown.']],
 ['receipt-outside-retention',[422,'An exact receipt was outside fixture retention. No amounts or assignment are shown.']],
 ['receipt-failed',[422,'An exact fixture transaction failed. No amounts or assignment are shown.']],
 ['state-incomplete',[422,'One fresh pinned fixture state could not be confirmed. No amounts or assignment are shown.']],
 ['ledger-drift',[422,'The fixture advanced without confirming one pinned state. No amounts or assignment are shown.']],
]);
const liveFailures=new Map([
 ['receipt-not-found',[422,'An exact receipt was not found on Stellar Testnet. No amounts or assignment are shown.']],
 ['receipt-outside-retention',[422,'An exact receipt was outside current Stellar Testnet history. No amounts or assignment are shown.']],
 ['receipt-failed',[422,'An exact transaction failed on Stellar Testnet. No amounts or assignment are shown.']],
 ['state-incomplete',[422,'One fresh Testnet ledger could not be confirmed. No amounts or assignment are shown.']],
 ['ledger-drift',[422,'Stellar Testnet advanced before verification finished. Try checking again. No amounts or assignment are shown.']],
 ['rpc-unavailable',[503,'Official Stellar Testnet evidence is temporarily unavailable. No amounts or assignment are shown.']],
]);
const liveChoices={reviewer:'Assigned reviewer for this round',recipient:'Assigned recipient for this round',unassigned:'No reviewer or recipient assignment for this round'};
function renderLiveResult(result){
 const receipt=(name,ref)=>'<dt>'+name+'</dt><dd><a href="https://horizon-testnet.stellar.org/transactions/'+
  esc(ref.hash)+'">Open Testnet receipt</a> · ledger '+esc(ref.ledger)+'</dd>';
 return '<section class="op-notice native-receipt-summary" aria-labelledby="participant-role">'+
  '<h2 id="participant-role">'+liveChoices[result.assignment]+'</h2>'+
  '<p>'+ (result.closed?'This round is closed.':'This round has not closed.')+
  ' This check does not verify your wallet ownership or an individual award or payout.</p>'+
  '<p>Public address checked: <code id="participant-address">'+esc(result.account)+'</code></p>'+
  '<details><summary id="participant-verified">See verified Testnet evidence</summary>'+
  '<dl class="native-receipt-details"><dt>Round</dt><dd id="participant-round"><code>'+esc(result.round)+'</code></dd>'+
  '<dt>Verified Testnet ledger</dt><dd id="participant-ledger">'+esc(result.ledger)+'</dd>'+
  receipt('Deployment',result.deploy)+receipt('Funding',result.fund)+'</dl>'+
  '<dl class="op-lanes"><div><dt>Original round funding</dt><dd id="participant-funded">'+amount(result.fundedStroops,true)+'</dd></div>'+
  '<div><dt>Funds remaining in round</dt><dd id="participant-remaining">'+amount(result.remainingStroops,true)+'</dd></div></dl>'+
  '<p>These are whole-round amounts, not a wallet balance.</p></details></section>';
}
function render(live,{result,error,share}={}){
 const route=live?LIVE_ROUTE:FIXTURE_ROUTE;
 const title=live?'Check a Testnet assignment':'Open a participant fixture';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>'+title+' | RoundClose</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/operator.css">'+
  (share?'<script src="/native-round-share.js" defer></script>':
   live?'<script src="/participant-wallet.js" defer></script>':'')+'</head>'+
  '<body class="operator native-receipt-view"><a class="op-skip" href="#main"'+(share?' id="round-skip"':'')+
  '>Skip to participant check</a><header class="round-app-header">'+
  '<a class="brand" href="'+route+'" aria-label="RoundClose participant check"><span class="mark" aria-hidden="true">R</span>RoundClose</a>'+
  '<span class="network">'+(live?'Stellar Testnet / read only':'Offline fixture / read only')+'</span></header><main id="main"'+(share?' tabindex="-1"':'')+'><h1>Open a round as a participant</h1>'+
  '<p class="lead">'+(share?'Use a RoundClose link or paste the public locator, then enter the public address to check.':'Paste a participant locator and enter the public address you want to check.')+'</p>'+
  (share?'<p><a href="'+NATIVE_CURRENT_ROUND_ROUTE+'">Organizer: share a verified round</a></p>'+
   (live?'<p><a id="round-rehearsal" href="'+PUBLIC_SAMPLE.path+'">Try the public Testnet rehearsal</a>. A separate example, not your round.</p>':'')+
   '<p id="round-link-status" role="status">Open a shared link with JavaScript enabled, or paste the public locator below.</p>'+
   '<p><a id="round-manual-link" href="'+route+'" hidden>Open a manual check</a></p>':'')+
  '<p id="participant-limit">'+(live?'<strong>Stellar Testnet only.</strong> ':'<strong>Synthetic fixture only. This is not live Testnet evidence.</strong> ')+
  'RoundClose does not check wallet ownership or let you vote, claim, sign, or send here.</p>'+
  (error?'<section class="op-errors" id="participant-error" role="alert"><h2>Round not verified</h2><p>'+esc(error)+'</p></section>':'')+
  (result?'<div id="participant-result">'+(live?renderLiveResult(result):'<section class="op-notice native-receipt-summary" aria-labelledby="participant-verified"><h2 id="participant-verified">Fixture receipts and fresh state verified</h2>'+
   '<dl class="native-receipt-details"><dt>Round</dt><dd id="participant-round"><code>'+esc(result.round)+'</code></dd>'+
   '<dt>Public address checked</dt><dd id="participant-address"><code>'+esc(result.account)+'</code></dd>'+
   '<dt>Simulated assignment</dt><dd id="participant-role">'+choices[result.assignment]+'</dd>'+
   '<dt>Pinned fixture ledger</dt><dd id="participant-ledger">'+esc(result.ledger)+'</dd></dl>'+
   '<dl class="op-lanes"><div><dt>Original round funding</dt><dd id="participant-funded">'+amount(result.fundedStroops,false)+'</dd></div>'+
   '<div><dt>Funds remaining in round</dt><dd id="participant-remaining">'+amount(result.remainingStroops,false)+'</dd></div></dl>'+
   '<p>These are whole-round amounts, not a wallet balance, an individual award or a payout receipt.</p></section>')+'</div>':'')+
  '<form class="op-form" method="post" action="'+route+'" autocomplete="off"'+
   (share?' id="round-share-form" data-link-mode="'+(live?'live':'fixture')+'"'+
    (live?' data-sample-address="'+PUBLIC_SAMPLE.address+'"':''):'')+'>'+
   '<label for="locator">'+(live?'Stellar Testnet participant locator':'Synthetic participant locator')+'</label><p id="locator-help">Use only the public locator. Do not paste the private organizer draft, credentials, or transaction data.</p>'+
   '<textarea id="locator" name="locator" required rows="6" maxlength="'+LIMIT+'" spellcheck="false" autocomplete="off" aria-describedby="locator-help"></textarea>'+
   '<label for="account">Public Stellar account to check</label><input id="account" name="account" required minlength="56" maxlength="56" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="participant-limit">'+
   (live&&!share?'<div data-participant-wallet><button type="button" disabled>Read my Varial Testnet address</button><p role="status">Or paste your public address from any Stellar wallet. Nothing is signed.</p></div>':'')+
   '<button type="submit">'+(live?'Check Testnet round and address':'Check fixture round and address')+'</button></form></main></body></html>';
}
async function readForm(req,limit=MAX_BODY){
 let bytes=0;
 const parts=[];
 for await(const p of req){
  bytes+=p.length;
  if(bytes<=limit)parts.push(p);
 }
 if(bytes>limit)throw Error();
 return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}
async function participantForm(req){
 const form=await readForm(req);
 const locator=form.get('locator'),account=form.get('account');
 if([...form.keys()].length!==2||!locator||Buffer.byteLength(locator,'utf8')>LIMIT||!account||account.length!==56)throw Error();
 return {locator,account};
}

async function startDesk(reader,{port=0,live=false,readOrganizer}={}){
 const route=live?LIVE_ROUTE:FIXTURE_ROUTE;
 const share=typeof readOrganizer==='function';
 const html=model=>render(live,{...model,share});
 const send=(res,status,body,type='text/html; charset=utf-8')=>{
  const csp=headers['Content-Security-Policy']+(live||share?"; script-src 'self'":'');
  res.writeHead(status,{...headers,'Content-Security-Policy':csp,'Content-Type':type});
  res.end(body);
 };
 let checking=false;
 const shareJs=share?fs.readFileSync(path.join(__dirname,'native-round-share.js')):undefined;
 const walletJs=live&&!share?fs.readFileSync(path.join(__dirname,'native-participant-wallet.js')):undefined;
 const css=new Map(['style.css','operator.css'].map(name=>['/'+name,fs.readFileSync(path.join(__dirname,name))]));
 const plain=(res,s,b)=>send(res,s,b,'text/plain; charset=utf-8');
 const server=http.createServer({requestTimeout:6000},async(req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==origin.slice(7))
   return plain(res,421,'Use the RoundClose loopback desk.');
  let url;
  try{url=new URL(req.url,origin);}catch{return plain(res,400,'Invalid participant path.');}
  if(url.origin!==origin||url.search)return plain(res,400,'Use the participant form, not a URL parameter.');
  if(req.method==='GET'&&url.pathname==='/'){
   res.writeHead(302,{...headers,Location:route});return res.end();
  }
  if(req.method==='GET'&&css.has(url.pathname))return send(res,200,css.get(url.pathname),'text/css; charset=utf-8');
  if(share&&req.method==='GET'&&url.pathname==='/native-round-share.js')return send(res,200,shareJs,'text/javascript; charset=utf-8');
  if(live&&!share&&req.method==='GET'&&url.pathname==='/participant-wallet.js')return send(res,200,walletJs,'text/javascript; charset=utf-8');
  if(share&&url.pathname===NATIVE_CURRENT_ROUND_ROUTE){
   const organizer=createNativeCurrentRoundDesk({read:readOrganizer,fixture:!live,participantShareOrigin:origin});
   if(req.method==='GET'){
    const result=organizer.form();return send(res,result.status,result.body);
   }
   if(req.method!=='POST')return plain(res,405,'Use the local organizer form.');
   if(req.headers.origin!==origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))
    return plain(res,403,'Use the same-origin organizer form.');
   if(!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers['content-type']??''))
    return plain(res,415,'Use the organizer form.');
   if(checking)return plain(res,429,'A round check is already running. Try again shortly.');
   checking=true;
   try{
    let fields;
    try{fields=await readForm(req,NATIVE_PHASE_REFERENCE_LIMIT*6+64);}catch{}
    const result=fields&&fields.size===2&&fields.has('deployReference')&&fields.has('fundReference')?
     await organizer.checkReferences(fields.get('deployReference'),fields.get('fundReference')):organizer.invalid();
    return send(res,result.status,result.body);
   }finally{checking=false;}
  }
  if(url.pathname!==route)return plain(res,404,'Not found in the participant desk.');
  if(req.method==='GET')return send(res,200,html());
  if(req.method!=='POST')return plain(res,405,'Use the local participant form.');
  if(req.headers.origin!==origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))
   return plain(res,403,'Use the same-origin participant form.');
  if(!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers['content-type']??''))
   return plain(res,415,'Use the participant form.');
  let input;
  try{
   input=await participantForm(req);
   if(share&&!input.locator.trimStart().startsWith('{'))input.locator=locatorFromCompact(input.locator,!live);
  }catch{const [status,message]=invalid(live);return send(res,status,html({error:message}));}
  if((live||share)&&checking)return send(res,429,html({error:'Another Testnet check is running. Try again after it finishes.'}));
  checking=true;
  try{
   const result=await reader.open(input.locator,input.account);
   return send(res,200,html({result}));
  }catch(e){
   const fallback=live?[422,'The Testnet receipts and current state could not both be verified. No amounts or assignment are shown.']:unknown;
   const [status,message]=e instanceof NativeAttachError?
    e.code==='invalid-participant'?invalid(live):(live?liveFailures:failures).get(e.code)??fallback:fallback;
   return send(res,status,html({error:message}));
  }finally{checking=false;}
 });
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});
 });
 const origin='http://127.0.0.1:'+server.address().port;
 return {origin,url:origin+route,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
async function startNativeParticipantFixtureDesk(reader,{port=0}={}){
 if(!isNativeParticipantFixtureReader(reader))throw new TypeError('An explicit offline participant fixture reader is required.');
 return startDesk(reader,{port});
}
function startNativeParticipantTestnetDesk({port=0}={}){
 return startDesk(createOfficialNativeParticipantReader(),{port,live:true});
}
function startNativeRoundSharingDesk({port=0}={}){
 return startDesk(createOfficialNativeParticipantReader(),{port,live:true,readOrganizer:createNativeReceiptReader().reopen});
}
async function startNativeRoundSharingFixtureDesk({reader,readOrganizer,port=0}={}){
 if(!isNativeParticipantFixtureReader(reader)||typeof readOrganizer!=='function')
  throw TypeError('An explicit isolated organizer and participant fixture is required.');
 return startDesk(reader,{port,readOrganizer});
}
module.exports={startNativeRoundSharingDesk,startNativeRoundSharingFixtureDesk,NATIVE_PARTICIPANT_FIXTURE_ROUTE:FIXTURE_ROUTE,NATIVE_PARTICIPANT_TESTNET_ROUTE:LIVE_ROUTE,
 startNativeParticipantFixtureDesk,startNativeParticipantTestnetDesk};
