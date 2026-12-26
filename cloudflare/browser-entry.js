'use strict';
(function(){
const sdk=globalThis.StellarSdk, model=RC_REQUIRE('./product-model.cjs'),view=RC_REQUIRE('./product-view.cjs'),reader=RC_REQUIRE('./public-native-round-readonly.cjs'),round='CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q';
const q=(s)=>document.querySelector(s),main=q('#main'), current=location.pathname.replace(/\/$/,'');
function decorate(html){return view.inspectorNav(html,false,true).replace('Private preview','Public Testnet').replace('Local practice is not a transaction.','Practice is not a transaction.');}
function swap(html){const doc=new DOMParser().parseFromString(decorate(html),'text/html');main.replaceChildren(...doc.querySelector('#main').childNodes);if(current==='/workspace'){const p=document.createElement('p'),a=document.createElement('a');a.href='/policy/';a.textContent='Continue to organizer policy handoff →';p.append(a);main.append(p);}}
function fail(msg){const el=q('#browser-notice');if(el)el.textContent=msg;}
if(current==='/policy'){let storage=null;try{storage=localStorage;}catch{}RC_REQUIRE('./organizer-policy-view.cjs').mount(document,RC_REQUIRE('./recorded-operator-snapshots.cjs'),storage);}
if(current==='/workspace'){
 let m=model.buildDraft(),notice='Browser-local practice. Leaving this page or refreshing resets the fictional round; save the validated manifest if needed (not action history).',failure=false,dirty=false;
 const draftForm=()=>q('form.draft-form:has(input[name="action"][value="plan-custom"])');
 const fundButton=()=>q('form.inline-action:has(input[name="action"][value="fund"]) button');
 function setDirty(){dirty=true;const b=fundButton(),el=q('#draft-dirty');if(b)b.disabled=true;if(el)el.hidden=false;}
 function draftMatches(){const f=draftForm();if(!f)return true;const values=new FormData(f);return model.CUSTOM_FIELDS.every(k=>values.get(k)===m.fields[k]);}
 const render=(focus=false)=>{dirty=false;swap(view.workspace(m,'browser-local-no-token',notice,failure));if(focus){const target=q('.feedback[role="status"],.feedback[role="alert"]');if(target){target.tabIndex=-1;target.focus();}}};
 document.addEventListener('input',e=>{if(draftForm()?.contains(e.target))setDirty();});
 document.addEventListener('change',e=>{if(draftForm()?.contains(e.target))setDirty();});
 function submit(e){if(!(e.target instanceof HTMLFormElement)||e.target.getAttribute('action')!=='/workspace')return;e.preventDefault();const f=Object.fromEntries(new FormData(e.target,e.submitter)),keys=Object.keys(f).sort().join(','),exact=k=>keys===k.sort().join(',');
 try{
  if(f.action==='fund'&&(dirty||!draftMatches())){setDirty();q('#draft-dirty')?.focus();return;}
  if(f.csrf!=='browser-local-no-token')throw Error('Invalid browser-local form.');
  if(f.action==='plan-custom'){if(!exact(['action','csrf',...model.CUSTOM_FIELDS])||m.state.funded)throw Error('The locked practice policy cannot be modified.');m=model.buildCustomDraft(Object.fromEntries(model.CUSTOM_FIELDS.map(k=>[k,f[k]])));notice='Draft validated in this browser. No funding or ledger action occurred.';}
  else if(f.action==='import-manifest'){if(!exact(['action','csrf','manifest'])||m.state.funded)throw Error('Start a new practice round before importing.');m=model.importPracticeManifest(f.manifest);notice='Manifest validated. Reopened as a new browser-local practice draft.';}
  else if(f.action==='reset'){if(!exact(['action','csrf']))throw Error('Invalid reset.');m=model.buildDraft();notice='A new fictional draft is ready.';}
  else{const indexed=['approve','reject','claim-base','claim-tranche'].includes(f.action);if(!exact(indexed?['csrf','action','index']:['csrf','action'])||(indexed&&!/^(?:[0-9]|1[0-5])$/.test(f.index)))throw Error('Invalid practice action.');m=model.reduce(m,f.action,indexed?f.index:undefined);notice=m.events.at(-1).message+'. Practice only.';}
  failure=false;
 }catch(x){notice=x.message||'Practice action denied.';failure=true;}render(true);
 }
 document.addEventListener('submit',submit);render();
}
if(current==='/inspect'){
 const guardPanel=q('#closed-guard-live');if(guardPanel)RC_REQUIRE('./closed-round-probe-ui.cjs').mount({container:guardPanel,probe:RC_REQUIRE('./closed-round-probe.cjs')});
 let busy=false,last=-Infinity;
 const form=q('#native-read-form'),button=q('#native-read-button'),message=q('#browser-notice'),out=q('#browser-state'),board=q('#operator-board'),savedBoard=q('#operator-saved-board'),operator=RC_REQUIRE('./operator-state-view.cjs');let storage=null;try{storage=localStorage;}catch{}const register=operator.mountRegister(q('#operator-register'),{storage,board:savedBoard});const addressInput=q('#round');function addressChanged(){if(busy)return;out.replaceChildren();board.replaceChildren();message.textContent='Address selected. Read round state for a current observation.';}addressInput.addEventListener('input',addressChanged);for(const [id,addr] of [['#native-example-sbr7q',round],['#native-example-timeout','CBDZTTTNPIRMOZMV3SQ4YTCXMCPVC5QKBPMUYIM4LTQL3VAMBVCPITOT']]){q(id)?.addEventListener('click',e=>{if(!e.isTrusted||busy)return;addressInput.value=addr;addressChanged();});}
 function result(x,{recorded=false}={}){if(!x||x.schema!=='roundclose/read-only-state/v1'||x.network!=='Stellar Testnet'||x.receiptProvenanceVerified!==false||x.maySign!==false||x.maySend!==false||x.mayAdvance!==false)throw Error('STATE');
 const fmt=RC_REQUIRE('./product-evidence.cjs').format,box=document.createElement('section');box.className='panel proof-panel';box.setAttribute('aria-label','Observed state');
 const title=document.createElement('h2');title.textContent=(recorded?'Recorded historical round state · ':'Observed round state · ')+x.state+(x.closed?' · Closed':' · Not closed');box.append(title);
 const p=document.createElement('p');p.textContent='Ledger '+x.ledger.toLocaleString('en-US')+' · '+x.closedAt;box.append(p);
 const dl=document.createElement('dl');dl.className='proof-stats';for(const [label,value] of [[x.funded?'Committed pool':'Planned pool (not funded)',x.committedPool],['Paid',x.paid],['Refunded',x.refunded],['Remaining',x.remaining],['Native balance',x.nativeBalance],['Uncommitted native surplus',x.nativeSurplus]]){const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value===null?'Not returned':fmt(value)+' test XLM';div.append(dt,dd);dl.append(div);}box.append(dl);
 for(const [label,value] of [['Round contract',x.round],['Matched ledger header',x.hash]]){const p=document.createElement('p'),b=document.createElement('strong'),c=document.createElement('code');p.className='contract';b.textContent=label;c.textContent=value;p.append(b,c);box.append(p);}
 const caveat=document.createElement('p');caveat.className='subtle';caveat.textContent='Internally reconciled Gateway state with a ledger header cross-checked against Horizon. Not cryptographic ledger-entry inclusion proof, individual receipt provenance or a permission to claim. Native balance absent is not a historical zero. Surplus beyond the committed remainder is uncommitted, not eligible for payouts or the sponsor refund; no surplus rescue function exists.';box.append(caveat);if(!x.reconciliation)throw Error('RECIPIENT_REPORT_MISSING');operator.mountBoard(board,x,{recorded,onSave:recorded?null:v=>register.save(v),registerAvailable:register.available()});out.replaceChildren(box);
 }
 const recordedSnapshots=RC_REQUIRE('./recorded-operator-snapshots.cjs');for(const id of ['approved','timeout'])q('#recorded-'+id).addEventListener('click',e=>{if(!e.isTrusted||busy)return;out.replaceChildren();board.replaceChildren();try{result(recordedSnapshots[id],{recorded:true});message.textContent='Recorded historical snapshot opened. Current-read address unchanged; no provider request or local save.';const panel=board.firstElementChild;panel.tabIndex=-1;panel.focus();}catch{out.replaceChildren();board.replaceChildren();message.textContent='Recorded snapshot unavailable or inconsistent.';}});
 form.addEventListener('submit',async e=>{e.preventDefault();out.replaceChildren();board.replaceChildren();message.textContent='';const input=q('#round').value;try{reader.keys(input);}catch{message.textContent='Use an exact canonical native-XLM RoundClose contract address.';return;}if(busy||performance.now()-last<30000){message.textContent='Wait 30 seconds before another manual read in this tab.';return;}busy=true;last=performance.now();button.disabled=true;addressInput.disabled=true;message.textContent='Reading public Testnet state from the official providers…';try{const x=await reader.open(input);if(x.round!==input)throw Error('IDENTITY');result(x);message.textContent='Gateway state internally reconciled; ledger header cross-checked.';}catch{message.textContent='Round state unavailable, wrong contract, or stale/unreconciled data. No current result and no write occurred. Recorded receipt evidence remains available.';}finally{busy=false;button.disabled=false;addressInput.disabled=false;}});
 button.disabled=false;
}
})();
