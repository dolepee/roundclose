'use strict';

// Use a separate installed Chromium in headless mode and a disposable browser context.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createApp}=require('./server.cjs');
const tools=process.env.ROUND_UI_TOOLS, executablePath=process.env.ROUND_UI_BROWSER_EXECUTABLE;
if(!tools||!executablePath) throw Error('Set ROUND_UI_TOOLS and ROUND_UI_BROWSER_EXECUTABLE for isolated local browser QA');
const {chromium}=require(require.resolve('playwright-core',{paths:[tools]}));

async function run(){
 let reads=0,attemptedLive=0;
 const app=createApp({localOnly:true,readModel:async()=>{reads++;throw Error('Unexpected RPC');},
  prepare:async()=>{attemptedLive++;throw Error('Unexpected live preparation');},
  receipt:async()=>{attemptedLive++;throw Error('Unexpected live receipt check');}});
 app.listen(0,'127.0.0.1');
 await once(app,'listening');
 const base='http://127.0.0.1:'+app.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-component-update','--disable-sync']});
  const summary=[];
  for(const [width,height] of [[1440,900],[390,844]]){
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
   const outbound=[],errors=[];
   await context.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(base+'/'))return route.continue();
    outbound.push(url);return route.abort();
   });
   const page=await context.newPage();page.setDefaultTimeout(12000);
   page.on('pageerror',error=>errors.push(error.message));
   const heading=name=>page.getByRole('heading',{name,exact:true});
   const nav=()=>page.getByRole('navigation',{name:'RoundClose',exact:true});
   const goto=async (name)=>{
    await nav().getByRole('link',{name,exact:true}).click();
    await page.waitForLoadState('domcontentloaded');
    assert.equal(await nav().getByRole('link',{name,exact:true}).getAttribute('aria-current'),'page');
   };
   const fit=async()=>{
    assert.equal(await page.locator('h1').count(),1);
    assert.equal(await page.locator('script').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'no horizontal page overflow');
   };
   assert.equal((await page.goto(base+'/')).status(),200);
   await page.getByText(/Fictional practice board/).waitFor(); await fit();
   await goto('Organizer worksheet');
   await heading('Prepare a grant round').waitFor(); await fit();
   await page.getByRole('link',{name:'Load fictional round'}).click();
   await page.getByText(/Fictional data loaded/).waitFor();
   const [preview]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/organizer/preview'),
    page.getByRole('button',{name:'Preview draft'}).click()]);
   assert.equal(preview.status(),200,(await page.getByRole('alert').allTextContents()).join(' ')||'sample preview status');
   await heading('River District Repair Fund').waitFor(); await fit();
   await page.getByText('No payment evidence in a draft.').waitFor();
   const csv=page.getByRole('textbox',{name:'Paste CSV rows'});
   await csv.fill((await csv.inputValue()).replace(',hold',',paid'));
   await page.getByRole('button',{name:'Preview draft'}).click();
   await heading('Fix these items before previewing').waitFor();
   assert.equal(await csv.getAttribute('aria-invalid'),'true'); await fit();
   await goto('Reviewer desk');
   await heading('Open your assigned dispute').waitFor(); await fit();
   await page.getByRole('button',{name:'Open the sample dispute'}).click();
   await page.getByRole('radio',{name:/^Reject this award/}).check();
   await page.getByRole('button',{name:'Review exact vote'}).click();
   await heading('Reject this award').waitFor(); await fit();
   assert.equal(await page.getByText('Get the unsigned wallet request').count(),0);
   await page.getByRole('button',{name:'Preview the result of one vote'}).click();
   await heading('Disputed award still held').waitFor();
   await page.getByRole('link',{name:'Two rejects · transfer pending'}).click();
   await heading('Rejected, redistribution in progress').waitFor();
   await page.getByRole('link',{name:'Redistribution complete'}).click();
   await heading('Disputed award redistributed').waitFor(); await fit();
   await goto('Payout board');
   await page.getByText(/Fictional practice board/).waitFor(); await fit();
   assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
   summary.push({viewport:width+'x'+height,organizerImport:true,invalidDraftBlocked:true,reviewerPractice:true,roundTripNavigation:true,overflow:false});
   await context.close();
  }
  assert.deepEqual([reads,attemptedLive],[0,0]);
  console.log(JSON.stringify({browser:browser.version(),checks:summary,ledgerRequests:reads,liveActions:attemptedLive},null,2));
 }finally{
  if(browser)await browser.close();
  await new Promise(done=>app.close(done));
 }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
