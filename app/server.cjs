'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {rpc,Networks,TransactionBuilder,Contract,scValToNative}=require('@stellar/stellar-sdk');
const {render}=require('./view.cjs');
const file=path.resolve(__dirname,'../evidence',process.env.ROUND_PROOF_FILE||'issued-gate-01.json');
const target=process.env.ROUND_KEY||'A';
const port=Number(process.env.PORT||8721);
const api=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:13000});
const css=fs.readFileSync(path.join(__dirname,'style.css'),'utf8');
let recent;
async function model(){
 if(recent&&Date.now()-recent.at<4000)return recent.data;
 const proof=JSON.parse(fs.readFileSync(file));
 if(proof.network!==Networks.TESTNET)throw new Error('Testnet proof only');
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
 const data={id:r.id,policy,state,bonuses,pool,asset:proof.asset,ledger:result.latestLedger,
  receipts:proof.transactions.filter(x=>x.status==='SUCCESS' && (x.label==='fund '+target || x.label.startsWith(target+' fixed payout '))).slice(0,4)};
 recent={at:Date.now(),data};return data;
}
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'");
 if(req.method!=='GET'){res.writeHead(405);return res.end();}
 if(req.url==='/style.css'){res.writeHead(200,{'Content-Type':'text/css; charset=utf-8'});return res.end(css);}
 if(req.url!=='/'){res.writeHead(404);return res.end('Not found');}
 try{
  const view=await model();
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(render(view));
 }catch(e){
  console.error('Read error:',e.message);
  res.writeHead(502,{'Content-Type':'text/plain; charset=utf-8'});
  res.end('Stellar testnet could not confirm the latest round state. Wait a moment and refresh. No payment has been requested.');
 }
}).listen(port,'127.0.0.1',()=>console.log('Private public-read preview: http://127.0.0.1:'+port));
