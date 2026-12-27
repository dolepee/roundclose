'use strict';
(function(){
const sdk=globalThis.StellarSdk, model=RC_REQUIRE('./product-model.cjs'),view=RC_REQUIRE('./product-view.cjs'),reader=RC_REQUIRE('./public-native-round-readonly.cjs'),round='CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q';
const q=(s)=>document.querySelector(s),main=q('#main'), current=location.pathname.replace(/\/$/,'');
function decorate(html){return view.inspectorNav(html,false,true).replace('Private preview','Public Testnet').replace('Local practice is not a transaction.','Practice is not a transaction.');}
function swap(html){const doc=new DOMParser().parseFromString(decorate(html),'text/html');main.replaceChildren(...doc.querySelector('#main').childNodes);if(current==='/workspace'){const p=document.createElement('p'),a=document.createElement('a');a.href='/policy/';a.textContent='Continue to organizer policy handoff →';p.append(a);main.append(p);}}
function fail(msg){const el=q('#browser-notice');if(el)el.textContent=msg;}
if(current==='/policy'){let storage=null;try{storage=localStorage;}catch{}RC_REQUIRE('./organizer-policy-view.cjs').mount(document,RC_REQUIRE('./recorded-operator-snapshots.cjs'),storage);}
if(current==='/workspace'){
 const planner=RC_REQUIRE('./operator-model.cjs');
 const token='browser-local-no-token';
 const planKeys=['action','csrf',...model.CUSTOM_FIELDS];
 let m=model.buildDraft(),notice='Browser-local practice. Leaving this page or refreshing resets the fictional round. Save the validated manifest to keep the plan.',failure=false;
 let dirty=false,editor=null;
 const draftForm=()=>q('form.draft-form:has(input[name="action"][value="plan-custom"])');
 const fundButton=()=>q('form.inline-action:has(input[name="action"][value="fund"]) button');
 // Check entries directly so duplicate names cannot be flattened into a valid form.
 function readForm(form,keys,submitter){
  const entries=new FormData(form,submitter);
  if([...entries.keys()].length!==keys.length||keys.some(key=>!entries.has(key)))throw Error('Unexpected or repeated practice field.');
  const data=Object.fromEntries(entries);
  if(data.csrf!==token)throw Error('Invalid browser-local form.');
  return data;
 }
 function draftFields(){
  const f=readForm(draftForm(),planKeys);
  if(f.action!=='plan-custom')throw Error('Invalid draft action.');
  return Object.fromEntries(model.CUSTOM_FIELDS.map(k=>[k,f[k]]));
 }
 function draftMatches(){
  try{
   const fields=draftFields();
   return !!editor&&editor.matches()&&!q('#manifest-import').value&&model.CUSTOM_FIELDS.every(k=>fields[k]===m.fields[k]);
  }catch{return false;}
 }
 function announce(el,text){if(el.textContent!==text)el.textContent=text;}
 function guard(){
  const button=fundButton(),warning=q('#draft-dirty');
  if(!warning)return;
  const importing=editor?.importing();
  const blocked=dirty||importing||!draftMatches();
  button.disabled=blocked;
  warning.hidden=!blocked;
  announce(warning,importing?'Finish or cancel the CSV import before validating. Funding is disabled.':
   'Unvalidated edits. Fund is disabled until you validate the draft or revert your edits. Totals still show the last validated plan.');
  button.setAttribute('aria-describedby',blocked?'draft-dirty fund-help':'fund-help');
  q('#revert-draft').hidden=!blocked;
  const validate=draftForm().querySelector('button[type="submit"]');
  validate.disabled=!!importing;
  if(importing)validate.setAttribute('aria-describedby','draft-dirty');
  else validate.removeAttribute('aria-describedby');
  const prior=q('#main > .feedback');
  if(prior)prior.hidden=blocked;
 }
 function setDirty(){dirty=true;guard();}
 function alertAt(box,message){
  box.textContent=message;
  box.hidden=false;
  box.focus();
 }
 function unmark(form){
  for(const field of form.querySelectorAll('[aria-invalid]')){
   field.removeAttribute('aria-invalid');
   const ids=field.getAttribute('aria-describedby').split(' ').filter(x=>!['draft-error','csv-error','manifest-error'].includes(x));
   if(ids.length)field.setAttribute('aria-describedby',ids.join(' '));else field.removeAttribute('aria-describedby');
  }
 }
 function mark(field,error){
  if(!field)return;
  field.closest('details')?.setAttribute('open','');
  field.setAttribute('aria-invalid','true');
  const ids=new Set((field.getAttribute('aria-describedby')||'').split(' ').filter(Boolean));
  ids.add(error.id);
  field.setAttribute('aria-describedby',[...ids].join(' '));
 }
 function mountRoster(form){
  const csv=q('#roster-csv'),source=q('#roster-source'),rows=q('#roster-rows'),pane=q('#roster-editor');
  const add=q('#roster-add'),open=q('#csv-open'),apply=q('#csv-apply'),preview=q('#csv-preview');
  const error=q('#draft-error'),importError=q('#csv-error');
  const labels=['Recipient name','Public G address','Amount','Lane'];
  const cols=['name','address','amount','lane'];
  const quote=value=>/[",\r\n]/.test(value)?'"'+value.replaceAll('"','""')+'"':value;
  const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  let header,items,importing=false,reviewed=null;
  const controls=i=>Array.from(rows.children[i].querySelectorAll('[data-col]'));
  const values=i=>controls(i).map(control=>control.value);
  // Preserve original quoting and decimal spelling on untouched rows.
  function record(i){
   const fields=values(i),base=items[i];
   return {fields,separator:base.separator,line:fields.every((v,k)=>v===base.fields[k])?base.line:fields.map(quote).join(',')};
  }
  const encode=()=>header+items.map((item,i)=>item.separator+record(i).line).join('');
  // Textareas expose LF even for imported CRLF or CR. Keep the validated
  // draft spelling separate from that display and retain per-row separators.
  const displayed=text=>text.replace(/\r\n?/g,'\n');
  function sync(){
   csv.value=encode();
   const held=items.filter((_,i)=>values(i)[3]==='hold').length;
   announce(q('#roster-count'),items.length+' awards · '+held+' held'+(held===1?'':' · Choose exactly one'));
  }
  function draw(next){
   items=next;
   rows.replaceChildren();
   items.forEach(({fields},i)=>{
    const row=make('fieldset'),n=i+1;
    row.className='practice-recipient';
    row.append(make('legend','Recipient '+n));
    const grid=make('div');
    grid.className='practice-fields';
    labels.forEach((text,c)=>{
     const label=make('label',text),field=make(c===3?'select':'input');
     label.className='practice-'+cols[c];
     if(c===3)field.append(new Option('Clear','clear'),new Option('Hold for review','hold'));
     if(c===1){field.spellcheck=false;field.autocapitalize='off';}
     if(c===2)field.inputMode='decimal';
     field.required=true;
     field.dataset.col=cols[c];
     field.setAttribute('aria-label',text+' for recipient '+n);
     field.value=fields[c];
     label.append(field);
     grid.append(label);
    });
    const remove=make('button','Remove');
    remove.type='button';
    remove.className='button secondary roster-remove';
    remove.setAttribute('aria-label','Remove recipient '+n);
    remove.setAttribute('aria-describedby','roster-limits');
    remove.disabled=items.length===2;
    remove.addEventListener('click',()=>{
     if(importing||items.length<=2)return;
     draw(items.map((_,j)=>record(j)).filter((_,j)=>j!==i));
     changed();
     controls(Math.min(i,items.length-1))[0].focus();
    });
    grid.append(remove);
    row.append(grid);
    rows.append(row);
   });
   add.disabled=items.length>=16;
   sync();
  }
  // Only parse plans already accepted by the original organizer validator.
  function loadValidated(text){
   const lines=text.split(/\r\n?|\n/),separators=text.match(/\r\n?|\n/g);
   header=lines.shift();
   draw(lines.map((line,i)=>({line,separator:separators[i],fields:planner.lineCells(line)})));
  }
  function invalidate(){
   reviewed=null;
   apply.disabled=true;
   preview.textContent='Preview a valid CSV to enable Apply.';
   importError.hidden=true;
  }
  function changed(){
   unmark(form);
   error.hidden=true;
   invalidate();
   if(!importing)sync();
   setDirty();
  }
  function mode(active){
   importing=active;
   pane.hidden=active;
   source.hidden=!active;
   open.setAttribute('aria-expanded',String(active));
   invalidate();
   guard();
  }
  function rejected(message){
   const target=importing?importError:error;
   unmark(form);
   // Keep ordinary failed edits in place. Preserve the planner's existing
   // protection against retaining recognized credential-like text.
   const unsafe=planner.draftCredentialFields;
   for(const key of model.CUSTOM_FIELDS){
    const field=form.elements.namedItem(key);
    if(!field||!unsafe({[key]:field.value}).length)continue;
    if(key==='csv'&&!importing){
     for(const control of rows.querySelectorAll('[data-col]')){
      if(unsafe({csv:control.value}).length){control.value='';mark(control,target);}
     }
     sync();
    }else{field.value='';mark(field,target);}
   }
   try{
    const checks=planner.inspectDraft(draftFields());
    for(const issue of checks.errors){
     if(issue.field!=='csv'||importing){mark(form.elements.namedItem(issue.field),target);continue;}
     const line=/^Line (\d+):/.exec(issue.message);
     if(!line){for(const lane of rows.querySelectorAll('[data-col="lane"]'))mark(lane,target);continue;}
     const column=/name/.test(issue.message)?0:/amount|cap/i.test(issue.message)?2:/lane/i.test(issue.message)?3:1;
     mark(controls(Number(line[1])-2)[column],target);
    }
   }catch{/* Malformed form metadata gets the form-level error. */}
   if(importing){invalidate();mark(csv,target);}
   else setDirty();
   alertAt(target,message);
  }
  function input(e){
   if(importing&&e.target===csv){
    invalidate();
    unmark(form);
   }else if(!importing&&e.target===csv&&csv.value!==displayed(encode())){
    // A browser-restored raw edit is a pending import, never a silent apply.
    mode(true);
   }else changed();
  }
  function review(){
   if(!importing)return;
   try{
    unmark(form);
    const fields=draftFields(),plan=model.buildCustomDraft(fields);
    reviewed=JSON.stringify(fields);
    importError.hidden=true;
    const list=make('ol');
    plan.grants.forEach(({name,address},i)=>{
     const item=make('li',name+' · '+RC_REQUIRE('./product-evidence.cjs').format(plan.policy.baseline[i])+' · '+(i===plan.policy.dispute?'Held':'Clear'));
     const code=make('code',address);
     code.className='practice-address';
     item.append(code);
     list.append(item);
    });
    preview.replaceChildren(make('strong',plan.grants.length+' awards in CSV order · 1 held'),list);
    apply.disabled=false;
   }catch(x){rejected(x.message);}
  }
  open.addEventListener('click',()=>{mode(true);csv.focus();});
  q('#csv-cancel').addEventListener('click',()=>{
   unmark(form);
   sync();
   mode(false);
   open.focus();
  });
  q('#csv-preview-button').addEventListener('click',review);
  apply.addEventListener('click',()=>{
   if(!importing)return;
   try{
    const fields=draftFields();
    if(!reviewed||JSON.stringify(fields)!==reviewed)throw Error('The draft changed. Preview this CSV again.');
    loadValidated(model.buildCustomDraft(fields).fields.csv);
    dirty=true;
    error.hidden=true;
    mode(false);
    controls(0)[0].focus();
   }catch(x){rejected(x.message);}
  });
  add.addEventListener('click',()=>{
   if(importing||items.length>=16)return;
   draw([...items.map((_,i)=>record(i)),{fields:['','','','clear'],separator:items[0].separator,line:',,,clear'}]);
   changed();
   controls(items.length-1)[0].focus();
  });
  form.noValidate=true;
  form.addEventListener('input',input);
  form.addEventListener('change',input);
  loadValidated(m.fields.csv);
  form.addEventListener('formdata',event=>{
   // Reattach exact row bytes only to an unchanged projection. A different
   // pasted CSV, a missing field or duplicate keys must reach validation as is.
   const entries=event.formData,submitted=entries.getAll('csv');
   if(submitted.length!==1)return;
   const exact=encode();
   if(submitted[0]===displayed(exact)&&submitted[0]!==exact)entries.set('csv',exact);
  });
  q('#csv-actions').hidden=false;
  mode(false);
  return {importing:()=>importing,matches:()=>!importing&&csv.value===displayed(encode()),rejected};
 }
 function render(focus=false){
  dirty=false;
  editor=null;
  swap(view.workspace(m,token,notice,failure));
  if(draftForm()){
   editor=mountRoster(draftForm());
   const manifest=q('#manifest-import'),msg=document.createElement('p');
   msg.id='manifest-error';
   msg.className='feedback bad';
   msg.setAttribute('role','alert');
   msg.tabIndex=-1;
   msg.hidden=true;
   manifest.after(msg);
   manifest.addEventListener('input',()=>{unmark(manifest.form);msg.hidden=true;setDirty();});
   q('#revert-draft').addEventListener('click',()=>{
    notice='Edits reverted. The last validated plan is ready.';
    failure=false;
    render(true);
   });
   guard();
  }
  if(focus){
   const target=q('.feedback[role="status"],.feedback[role="alert"]');
   if(target){target.tabIndex=-1;target.focus();}
  }
 }
 function submit(e){
  const form=e.target;
  if(!(form instanceof HTMLFormElement)||form.getAttribute('action')!=='/workspace')return;
  e.preventDefault();
  const act=new FormData(form).get('action');
  const indexed=['approve','reject','claim-base','claim-tranche'].includes(act);
  try{
   const keys=act==='plan-custom'?planKeys:act==='import-manifest'?['csrf','action','manifest']:indexed?['csrf','action','index']:['csrf','action'];
   const f=readForm(form,keys,e.submitter);
   if(f.action!==act)throw Error('Invalid practice action.');
   if(!m.state.funded&&act!=='reset'&&(editor?.importing()||(!['plan-custom','import-manifest'].includes(act)&&(dirty||!draftMatches())))){
    if(!editor?.importing())dirty=true;
    guard();
    q('#draft-dirty')?.focus();
    return;
   }
   if(act==='plan-custom'){
    if(m.state.funded||form!==draftForm()||!editor.matches())throw Error('Check your roster edits before validating the plan.');
    m=model.buildCustomDraft(draftFields());
    notice='Draft validated in this browser. No funding or ledger action occurred.';
   }else if(act==='import-manifest'){
    if(m.state.funded||form!==q('#manifest-import').form)throw Error('Start a new practice round before importing.');
    m=model.importPracticeManifest(f.manifest);
    notice='Manifest validated. Reopened as a new browser-local practice draft.';
   }else if(act==='reset'){
    m=model.buildDraft();
    notice='A new fictional draft is ready.';
   }else{
    if(indexed&&!/^(?:[0-9]|1[0-5])$/.test(f.index))throw Error('Invalid practice action.');
    m=model.reduce(m,act,indexed?f.index:undefined);
    notice=m.events.at(-1).message+'. Practice only.';
   }
   failure=false;
  }catch(x){
   const message=x.message||'Practice action denied.';
   // Never replace an editable form after a rejection. Rendering would
   // silently restore the last good plan and re-enable its Fund button.
   if(editor){
    if(act==='import-manifest'){
     const field=q('#manifest-import'),box=q('#manifest-error');
     if(planner.draftCredentialFields({csv:field.value}).length)field.value='';
     setDirty();
     mark(field,box);
     alertAt(box,message);
    }else editor.rejected(message);
    return;
   }
   notice=message;
   failure=true;
  }
  render(true);
 }
 document.addEventListener('submit',submit);
 render();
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
