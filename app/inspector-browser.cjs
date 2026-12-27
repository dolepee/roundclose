'use strict';
// Address changes invalidate the entire displayed observation, even while a
// request is in flight. A saved or archived report is never a read fallback.
const H=require('./inspection-history.cjs');
const operator=require('./operator-state-view.cjs');
const reader=require('./public-native-round-readonly.cjs');
const {format}=require('./product-evidence.cjs');

function mount(doc,records){
 const el=id=>doc.getElementById(id);
 const form=el('native-read-form'),button=el('native-read-button'),field=el('round');
 const card=el('history-slot'),grid=el('inspection-grid'),message=el('browser-notice');
 const live=el('read-result'),summary=el('browser-state'),board=el('current-board');
 const reports=el('report-slot');
 const guard=el('guard-history'),guardSlot=el('guard-slot');
 const saved=el('operator-saved-board'),savedPanel=el('saved-reads');
 let storage=null;
 try{storage=doc.defaultView.localStorage;}catch{}
 const register=operator.mountRegister(el('operator-register'),{storage,board:saved});
 savedPanel.hidden=false;
 let epoch=0,selected=null,busy=false,last=-Infinity,expiry=0,checked=null;
 const say=(text,state='idle')=>{
  message.textContent=text;
  message.dataset.state=state;
  if(state==='loading'||state==='error'){
   message.scrollIntoView({block:'nearest',inline:'nearest'});
  }
 };
 function clearObservation(){
  clearTimeout(expiry);
  checked=null;
  live.hidden=true;
  live.removeAttribute('data-freshness');
  summary.replaceChildren();
  board.replaceChildren();
 }
 function sync(openReport=false){
  epoch++;
  clearObservation();
  saved.replaceChildren();savedPanel.open=false;
  const address=field.value;
  if(address===H.archive.approved.round){
   if(!guard.isConnected)guardSlot.append(guard);
  }else{guard.open=false;guard.remove();}
  selected=null;
  card.replaceChildren();reports.replaceChildren();
  card.hidden=true;
  grid.dataset.custom='true';
  for(const key of Object.keys(H.archive)){
   el('recorded-'+key).setAttribute('aria-pressed',String(address===H.archive[key].round));
  }
  try{
   const v=H.selectRecording(records,address);
   if(v){
    // Only the two integrity-checked, fixed historical projections reach this template.
    card.innerHTML=H.history(records,address,{staticPages:true});
    const detail=doc.createElement('details'),toggle=doc.createElement('summary'),body=doc.createElement('div');
    detail.id='historical-detail';detail.className='inspection-detail';
    toggle.textContent='Recorded recipient accounting and downloads';body.id='operator-board';
    detail.append(toggle,body);reports.append(detail);
    operator.mountBoard(body,v,{recorded:true,onSave:null,registerAvailable:false});
    detail.open=openReport;
    selected=v;card.hidden=false;delete grid.dataset.custom;
    say('Showing a dated recording. No live read has been made for this selection.');
    if(openReport){el('record-title').focus();}
   }else{
    say(!address?'Paste a public contract address or choose an example.':
     field.validity.valid?'No recorded example for this address. Choose Read round state to check it.':
     'Enter all 56 characters of a public contract address starting with C.');
   }
  }catch{
   selected=null;card.replaceChildren();reports.replaceChildren();card.hidden=true;grid.dataset.custom='true';
   say('Recorded observation unavailable. You can still open the separate receipt evidence.','error');
  }
 }
 function markAge(){
  clearTimeout(expiry);
  if(!checked)return;
  const left=35001-(Date.now()-Date.parse(checked.closedAt));
  if(left>0&&left<=37001&&live.dataset.freshness==='recent'){
   expiry=setTimeout(markAge,left);return;
  }
  live.dataset.freshness='historical';
  el('observed-kind').textContent='Earlier read · Historical observation';
  say('This earlier read is historical. Request another observation for a current check.');
 }
 function show(v,input){
  H.currentObservation(v,input,Date.now());
  const box=doc.createElement('section');
  box.className='panel proof-panel';box.setAttribute('aria-label','Observed state');
  const add=(tag,text,where=box)=>{
   const child=doc.createElement(tag);child.textContent=text;where.append(child);return child;
  };
  const kind=add('p','Manual read · Point-in-time observation');kind.id='observed-kind';kind.className='eyebrow';
  const title=add('h2',v.state+(v.closed?' · Closed':' · Open'));title.tabIndex=-1;
  add('p','Ledger '+v.ledger.toLocaleString('en-US')+' · '+v.closedAt);
  const dl=add('dl','');dl.className='proof-stats';
  for(const [name,value] of [[v.funded?'Committed pool':'Planned pool (unfunded)',v.committedPool],
    ['Paid',v.paid],['Refunded',v.refunded],['Remaining',v.remaining],
    ['Native balance',v.nativeBalance],['Uncommitted native surplus',v.nativeSurplus]]){
   const d=add('div','',dl);add('dt',name,d);
   add('dd',value===null?'Not returned':format(value)+' test XLM',d);
  }
  for(const [name,value]of [['Round contract',v.round],['Matched ledger header',v.hash]]){
   const p=add('p','');p.className='contract';add('strong',name,p);add('code',value,p);
  }
  add('p','Gateway accounting matched the Horizon ledger header. This does not prove ledger-entry inclusion, individual receipts or permission to claim. A missing balance is unknown. Surplus is excluded from payouts and refunds. There is no rescue function.').className='subtle';
  operator.mountBoard(board,v,{onSave:x=>register.save(x),registerAvailable:register.available()});
  summary.replaceChildren(box);
  if(el('historical-detail'))el('historical-detail').open=false;
  checked=v;
  live.hidden=false;live.dataset.freshness='recent';
  say('Read matched the requested contract and ledger header. This observation does not refresh automatically.','verified');
  markAge();title.focus();
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!event.isTrusted||busy)return;
  const input=field.value;
  if(selected&&input!==selected.round)sync();
  clearObservation();
  try{reader.keys(input);}catch{say('Use an exact Stellar Testnet RoundClose contract address. No request was sent.','error');return;}
  const now=performance.now();
  if(now-last<30000){say('Wait 30 seconds between manual reads in this tab. No new result.','error');return;}
  const generation=epoch;
  busy=true;last=now;button.disabled=true;
  form.setAttribute('aria-busy','true');
  say('Checking Gateway and Horizon. No funds will move.','loading');
  try{
   const view=await reader.open(input);
   if(generation!==epoch)return;
   if(field.value!==input){sync();return;}
   show(view,input);
  }catch(error){
   if(generation!==epoch)return;
   if(field.value!==input){sync();return;}
   clearObservation();say(H.messageFor(error,!!selected),'error');
  }finally{
   busy=false;button.disabled=false;form.removeAttribute('aria-busy');
  }
 });
 field.addEventListener('input',()=>sync());
 field.addEventListener('invalid',()=>{
  sync();say('Use a 56-character public contract address starting with C. No request was sent.','error');
 });
 for(const key of Object.keys(H.archive)){
  el('recorded-'+key).addEventListener('click',()=>{
   field.value=H.archive[key].round;
   sync(true);
  });
 }
 const clear=el('clear-address');
 clear.addEventListener('click',()=>{field.value='';sync();field.focus();});
 doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)markAge();});
 doc.defaultView.addEventListener('pageshow',event=>{if(event.persisted)sync();});
 sync();field.disabled=false;clear.disabled=false;button.disabled=false;
 doc.querySelector('.example-picker').hidden=false;
 el('public-reader').hidden=false;
}
module.exports={mount};
