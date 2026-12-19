'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {rpc,Networks,TransactionBuilder,Contract,Asset,scValToNative}=require('@stellar/stellar-sdk');
const {render,renderUnavailable}=require('./view.cjs');
const {organizerRound}=require('./organizer-round.cjs');
const {createOfficialOrganizerReader}=require('./organizer-round-reader.cjs');
const {deployFeeCapFromSetting}=require('./organizer-readiness.cjs');
const {createOperatorHandler}=require('./operator-server.cjs');
const {renderReview,renderReviewUnavailable,account,ballot}=require('./reviewer.cjs');
const {practice}=require('./reviewer-practice.cjs');
const {prepareBallot,readBallotReceipt,ReviewError}=require('./reviewer-wallet.cjs');
const file=path.resolve(__dirname,'../evidence',process.env.ROUND_PROOF_FILE||'issued-gate-01.json');
const target=process.env.ROUND_KEY||'A';
const port=Number(process.env.PORT||8721);
const api=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:13000});
const css=['style.css','reviewer-style.css','navigation.css'].map(name=>fs.readFileSync(path.join(__dirname,name),'utf8')).join('\n');
let recent;
async function model({fresh=false}={}){
 if(!fresh&&recent&&Date.now()-recent.at<4000)return recent.data;
 const proof=JSON.parse(fs.readFileSync(file));
 if(proof.network!==Networks.TESTNET)throw new Error('Testnet proof only');
 if(proof.asset?.code!=='RCUSD'||new Asset(proof.asset.code,proof.asset.issuer).contractId(Networks.TESTNET)!==proof.asset.sac)throw new Error('Unrecognized Testnet fixture asset');
 const r=proof.rounds[target];if(!r)throw new Error('Round not available');
 const sources=[proof.recipients[0],proof.recipients[1],proof.transactions.find(x=>x.label==='deploy '+target)?.source].filter(Boolean);
 let result,last;
 for(const source of sources) {
  try{
   const read=await api.getAccount(source);
   const tx=new TransactionBuilder(read,{fee:'1000',networkPassphrase:Networks.TESTNET}).setTimeout(30)
    .addOperation(new Contract(r.id).call('inspect')).build();
   result=await api.simulateTransaction(tx);
   if(rpc.Api.isSimulationSuccess(result))break;
   last=new Error('Read simulation rejected: '+result.error);
  }catch(e){last=e;}
 }
 if(!result || !rpc.Api.isSimulationSuccess(result))throw last||new Error('Public testnet read failed');
 const [policy,state,bonuses,pool]=scValToNative(result.result.retval);
 if(policy.asset!==proof.asset.sac)throw new Error('Issued-asset identity mismatch');
 const data={id:r.id,roundName:target,policy,state,bonuses,pool,asset:proof.asset,ledger:result.latestLedger,
  receipts:proof.transactions.filter(x=>x.status==='SUCCESS' && (x.label==='fund '+target || x.label.startsWith(target+' fixed payout '))).slice(0,4)};
 recent={at:Date.now(),data};return data;
}

const postPaths=new Set(['/review/assignment','/review/prepare','/review/receipt','/review/practice/prepare']);
class BadForm extends Error{}
async function form(req){
 if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))throw new BadForm();
 if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')throw new BadForm();
 if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)throw new BadForm();
 if(Number(req.headers['content-length'])>4096)throw new BadForm();
 let body='',size=0;
 for await(const chunk of req){size+=Buffer.byteLength(chunk);if(size>4096)throw new BadForm();body+=chunk;}
 const parsed=new URLSearchParams(body), fields=Object.create(null);
 for(const [key,value] of parsed){
  if(!['reviewer','round','vote','hash','expected_hash'].includes(key)||Object.hasOwn(fields,key))throw new BadForm();
  fields[key]=value.trim();
 }
 return fields;
}

function createApp({readModel=model,prepare=(m,a,v)=>prepareBallot(api,m,a,v),receipt=(read,a,h)=>readBallotReceipt(api,read,a,h),localOnly=false,organizerChain}={}){
 const organizer=createOperatorHandler({integrated:true,executeChain:organizerChain});
 return http.createServer(async(req,res)=>{
  const html=(status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});res.end(body);};
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  // Same-origin forms keep their Origin; external wallet/explorer sites get no referrer.
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const u=new URL(req.url,'http://localhost');
  if(['/organizer','/organizer/guide','/organizer/preview','/organizer/reopen','/organizer/chain','/operator.css'].includes(u.pathname))return organizer(req,res);
  if(req.method==='GET'&&u.pathname==='/style.css'){res.writeHead(200,{'Content-Type':'text/css; charset=utf-8'});return res.end(css);}
  if(u.pathname==='/'&&req.method==='GET'){
   if(localOnly)return html(200,render(practice('reject-held').model,{example:true}));
   try{return html(200,render(await readModel()));}catch{return html(502,renderUnavailable());}
  }
  if(u.pathname==='/review/practice'&&req.method==='GET'){
   const p=practice(u.searchParams.get('phase'),u.searchParams.get('case')==='assigned');
   return html(200,renderReview(p.model,{...p,sample:true,localOnly}));
  }
  if(req.method==='GET'&&u.pathname==='/review'){
   if(localOnly){res.writeHead(302,{Location:'/review/practice'});return res.end();}
   try{return html(200,renderReview(await readModel()));}catch{return html(502,renderReviewUnavailable());}
  }
  if(localOnly&&['/review/assignment','/review/prepare','/review/receipt'].includes(u.pathname)){
   res.writeHead(403);return res.end('Use reviewer practice in the local preview. No vote was prepared.');
  }
  if(!postPaths.has(u.pathname)){
   res.writeHead(req.method==='GET'?404:405);return res.end('Not found');
  }
  if(req.method!=='POST'){res.setHeader('Allow','POST');res.writeHead(405);return res.end('POST required');}
  let f;
  try{f=await form(req);}catch{res.writeHead(400);return res.end('The form could not be read. Open it again and retry.');}
  if(u.pathname==='/review/practice/prepare'){
   const p=practice('start',true);
   if(!ballot(f.vote)||f.reviewer!==p.address||f.round!==p.model.id){
    return html(400,renderReview(p.model,{...p,sample:true,localOnly,error:'Choose one of the practice decisions before reviewing.'}));
   }
   return html(200,renderReview(p.model,{...p,sample:true,localOnly,ballotProof:{choice:f.vote}}));
  }
  let view;
  const address=account(f.reviewer)?f.reviewer:'';
  const route=u.pathname;
  try{
   view=await readModel({fresh:true});
   const assigned=address&&view.policy?.reviewers?.includes(address);
   if(!assigned) return html(400,renderReview(view,{error:'Enter a public Stellar wallet address assigned to this dispute.',errorField:'reviewer'}));
   if(route==='/review/assignment')return html(200,renderReview(view,{address}));
   if(f.round!==view.id)return html(409,renderReview(view,{address,error:'The selected round is not current. Reopen the assigned dispute before continuing.'}));
   if(route==='/review/prepare')return html(200,renderReview(view,{address,ballotProof:await prepare(view,address,f.vote)}));
   if(route==='/review/receipt'){
    const exactHash=(f.hash||'').toLowerCase(), expected=(f.expected_hash||'').toLowerCase();
    if(expected&&(!/^[a-f0-9]{64}$/.test(expected)||expected!==exactHash)){
     return html(400,renderReview(view,{address,error:'This hash does not match the prepared vote. No receipt was looked up.',errorField:'receipt'}));
    }
    const found=await receipt(readModel,address,exactHash);
    if(found.model.id!==f.round)return html(409,renderReview(found.model,{address,error:'The round changed while checking the receipt. Reopen the assigned dispute.'}));
    return html(200,renderReview(found.model,{address,receipt:found.receipt,receiptHash:exactHash,expectedHash:expected}));
   }
  }catch(e){
   if(view&&e instanceof ReviewError)return html(400,renderReview(view,{address,error:e.message,errorField:route==='/review/receipt'?'receipt':''}));
   return html(502,renderReviewUnavailable());
  }
 });
}

if(require.main===module){
 const live=process.env.ROUND_ENABLE_TESTNET_READS==='1';
 const handoff=live&&process.env.ROUND_ENABLE_ORGANIZER_HANDOFF==='1';
 const deployFeeCap=handoff?deployFeeCapFromSetting(process.env.ROUND_TESTNET_DEPLOY_MAX_FEE_XLM):undefined;
 const organizerChain=handoff?
  draft=>organizerRound(draft,createOfficialOrganizerReader(draft.assetIssuer,{deployFeeCap})):undefined;
 createApp({localOnly:!live,organizerChain}).listen(port,'127.0.0.1',()=>console.log('RoundClose local preview: http://127.0.0.1:'+port));
}
module.exports={createApp};
