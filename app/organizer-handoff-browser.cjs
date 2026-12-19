'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {Asset,Networks,StrKey}=require('@stellar/stellar-sdk');
const {createApp}=require('./server.cjs');
const {organizerRound}=require('./organizer-round.cjs');
const {TESTED_WASM}=require('./organizer-testnet-plan.cjs');
const {chromium}=require(require.resolve('playwright-core',{paths:[process.env.ROUND_UI_TOOLS]}));
const g=n=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,n));
const issuer=g(29),sponsor=g(30),reviewers=[g(31),g(32),g(33)],recipients=[g(34),g(35),g(36)];
const asset=new Asset('RCUSD',issuer).contractId(Networks.TESTNET);
const fields={title:'A different civic fund',asset,sponsor,cap:'10',now:'100',decision:'160',claim:'200',
 reviewer1:reviewers[0],reviewer2:reviewers[1],reviewer3:reviewers[2],
 csv:'name,address,amount,lane\nSynthetic Tool Room,'+recipients[0]+',2.50,clear\nSynthetic Garden,'+recipients[1]+',1.25,hold\nSynthetic Library,'+recipients[2]+',3.25,clear'};
let calls=0;
const executeChain=o=>organizerRound(o,{readSnapshot:async p=>{
 calls++;
 return {network:Networks.TESTNET,ledger:105,maxTtl:150000,asset:{contract:asset,issuer,decimals:7,canonical:true},
  code:{hash:TESTED_WASM,available:true},accounts:Object.fromEntries([sponsor,...reviewers,...recipients].map(a=>[a,
   {active:true,assetAuthorized:true,feeReady:true,assetBalance:'120000000',receiveHeadroom:'120000000'}])),
  feePolicy:{estimateStroops:'32857938',capStroops:'40000000',estimateXlm:'3.2857938',capXlm:'4'},
  deploymentSlot:{salt:p.saltHex,source:sponsor,contract:p.round,available:true}};
 },readReceipt:async()=>({status:'NOT_FOUND'})});
async function run(){
 const app=createApp({localOnly:true,organizerChain:executeChain});
 app.listen(0,'127.0.0.1');await once(app,'listening');
 const base='http://127.0.0.1:'+app.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.ROUND_UI_BROWSER_EXECUTABLE,args:['--disable-background-networking','--disable-component-update','--disable-sync']});
 try{
  for(const [width,height] of [[1440,900],[390,844]]){
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
   const outbound=[];
   await context.route('**/*',route=>{
    if(route.request().url().startsWith(base+'/'))return route.continue();
    outbound.push(route.request().url());return route.abort();
   });
   const page=await context.newPage();
   try {
    await page.goto(base+'/organizer?example=1');
    await page.getByRole('button',{name:'Preview draft'}).click();
    await page.getByText('No payment evidence in a draft.').waitFor();
    assert.equal(await page.getByText('Testnet organizer handoff',{exact:true}).count(),0);
    for(const [id,value] of Object.entries(fields))await page.locator('#'+id).fill(value);
    await page.getByRole('button',{name:'Preview draft'}).click();
    await page.getByRole('heading',{name:fields.title,exact:true}).waitFor();
    const chain=page.locator('#testnet-handoff');
    await chain.waitFor();
    assert.equal(await chain.locator('[name=savedDraft]').isVisible(),false);
    await chain.getByLabel('Testnet RCUSD issuer public G address').fill(issuer);
    await chain.getByLabel('Exact deploy salt, 64 lowercase hexadecimal characters').fill('19'.repeat(32));
    await chain.getByRole('button',{name:'Check selected phase'}).click();
    const plan=JSON.parse(await chain.getByLabel('Copy unsigned operation and exact checked terms').inputValue());
    assert.equal(plan.poolBaseUnits,'70000000');
    assert.match(plan.limitation,/No transaction envelope/);
    assert.equal(plan.feePolicy.estimateStroops,'32857938');
    await chain.getByText(/Projected network fee: 3\.2857938 test XLM.*not payment approval/).waitFor();
    assert.equal(await chain.locator('[name=deployFeeCap]').count(),0);
    await chain.getByLabel('Choose one phase').selectOption('attach');
    await chain.getByLabel('Testnet RCUSD issuer public G address').fill(issuer);
    await chain.getByLabel('Exact deploy salt, 64 lowercase hexadecimal characters').fill('19'.repeat(32));
    await chain.getByLabel('Confirmed deploy hash (required for steps 2 and 3)').fill('d1'.repeat(32));
    await chain.getByLabel('Confirmed fund hash (required for step 3)').fill('f1'.repeat(32));
    await chain.getByRole('button',{name:'Check selected phase'}).click();
    await chain.getByRole('alert').getByText('The exact Testnet receipt is not confirmed.').waitFor();
    assert.equal(await page.getByText('Verified funding receipt',{exact:true}).count(),0);
    assert.deepEqual(outbound,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    console.log(width+'x'+height+': named form controls, fictional refusal, exact draft amount, no false funded state, no outbound requests');
   }finally{await context.close();}
  }
  assert.equal(calls,2);
 }finally{await browser.close();app.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
