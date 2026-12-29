'use strict';
(function(){
const model=RC_REQUIRE('./product-model.cjs'),view=RC_REQUIRE('./product-view.cjs');
const q=(s)=>document.querySelector(s),main=q('#main'), current=location.pathname.replace(/\/$/,'');
function decorate(html){return view.inspectorNav(html,false,true).replace('Private preview','Public Testnet').replace('Local practice is not a transaction.','Practice is not a transaction.');}
function swap(html){const doc=new DOMParser().parseFromString(decorate(html),'text/html');main.replaceChildren(...doc.querySelector('#main').childNodes);}
if(current==='/policy'){let storage=null;try{storage=localStorage;}catch{}RC_REQUIRE('./organizer-policy-view.cjs').mount(document,RC_REQUIRE('./recorded-operator-snapshots.cjs'),storage);}
if(current==='/workspace'){
 const planner=RC_REQUIRE('./operator-model.cjs'),{comparePolicyCaps}=RC_REQUIRE('./policy-comparison.cjs');
 const token='browser-local-no-token';
 const planKeys=['action','csrf',...model.CUSTOM_FIELDS];
 let m=model.buildDraft(),notice='',failure=false;
 let dirty=false,editor=null,roundReview=null,comparison=null;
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
  comparison?.guard(blocked);
  q('#manifest-save').disabled=blocked;
  if(blocked&&roundReview)roundReview.reset();
  q('#plan-share').hidden=blocked;
  q('#plan-pending').hidden=!blocked;
  if(blocked)q('#manifest-status').textContent='';
  q('#fund-terms').hidden=blocked;
  q('#fund-blocked').hidden=!blocked;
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
 // Comparison results are temporarily rendered in the browser, independent
 // of the original model and any live-wallet review or plan export.
 function mountComparison(){
  const form=q('#comparison-form'),cap=q('#comparison-cap'),button=q('#comparison-preview'),sample=q('#comparison-load-giveth');
  const results=q('#comparison-results'),error=q('#comparison-error'),blocked=q('#comparison-blocked');
  function clear(){
   results.replaceChildren();
   results.hidden=true;
   error.textContent='';
   error.hidden=true;
   cap.removeAttribute('aria-invalid');
   cap.setAttribute('aria-describedby','comparison-help');
  }
  function isBlocked(){return !!(m.state.funded||dirty||editor?.importing()||!draftMatches());}
  function guardComparison(isBlocked){
   button.disabled=isBlocked;
   sample.disabled=isBlocked;
   cap.disabled=isBlocked;
   blocked.hidden=!isBlocked;
   if(isBlocked){cap.value='';clear();}
  }
  cap.addEventListener('input',clear);
  cap.addEventListener('change',clear);
  form.addEventListener('submit',e=>{
   e.preventDefault();
   clear();
   if(isBlocked()){guard();return;}
   try{
    const preview=comparePolicyCaps(m,cap.value);
    const doc=new DOMParser().parseFromString(view.comparisonResults(preview,m.policy.asset),'text/html');
    results.replaceChildren(...doc.body.childNodes);
    results.hidden=false;
    q('#comparison-result-title').focus();
   }catch(x){
    // No alternative is written to the active draft, and invalid input is
    // never echoed in the error. Discard recognized credential-like text.
    if(planner.draftCredentialFields({cap:cap.value}).length)cap.value='';
    cap.setAttribute('aria-invalid','true');
    cap.setAttribute('aria-describedby','comparison-help comparison-error');
    alertAt(error,x.message||'Comparison unavailable.');
   }
  });
  sample.addEventListener('click',()=>{
   if(isBlocked()){guard();return;}
   // 2025 Giveth published positive allocations, scaled 1:1,000. All
   // addresses below are fictional planner identifiers, not actual payees.
   const fields={"title":"2025 Giveth illustration (practice only)","asset":"CAOZEVVFAQ2OYO4M2JULLF2OTYZT3XM3DXXUVORSRRU6VR3AK5LPFQGU","sponsor":"GBUIOHHKZUJSBO4BC5WIATEBXGJTQKHTS3PEQJI3XQ37KNRZOH3LTYKT","cap":"5","now":"6200000","decision":"6200600","claim":"6201200","reviewer1":"GBGOWTYKYSZWG2TMKSGQEMZAOGV6RVJYLIL7ZGEZOUGNTUSFZXN6ZL4O","reviewer2":"GCEC5UKYOBZZP7KFTHSTTI24TDATWYTEDXKJMYDLMCN7KHZFF4426GBU","reviewer3":"GBS3H54NJJBGESFZLONDU3AQYVDHVQFNLGGV4HRM35SH4LY4X2CNJTBW","csv":"name,address,amount,lane\nAward 1,GARW4WOGBGFWDQW3DO4BGEV34W4SAHC7G3ZDU6QN2IIF6IOEPKHGACYY,5,clear\nAward 2,GBFHAWWDFTBLGLX2A3CPRLESRB7B53ZGHKIKN3NJHMQDSUXOPUMYEK7Q,5,clear\nAward 3,GAX4YXQNAJEZMZIQJ5KDYGFYAKRGKDL5C6VPPLS5DT2UTVTJLCTPGTVD,5,clear\nAward 4,GDDE5W2C2OPKF7CUPYJU2EQS6BOG5E35TEULDCIKKYCJ2W2RCVBAZQPM,4.98793,clear\nAward 5,GCVPHMFDZQ3V67MHJOI4LHVIIOLYM6XQYW27CBNO2X5WMVKQSRXUQ7ZC,4.548,clear\nAward 6,GDTYOIHJSX6HELUOHAGKZK44D7KGSZY6IR4LTW436MRHBILGPU3TKMPV,4.49183,clear\nAward 7,GC2ZAJNUD4EX6HMW3AK32GZGHYE2QVVODXZIAQXWNCWE3E25ULPZ2L2G,4.28566,clear\nAward 8,GBQGE4YPQZOL3AUY5NSS5HTCAPFAOUOMCXY7X65PXFUVJYFDTEGI72FD,4.06386,clear\nAward 9,GATR2WSROFAVCH4WMNBH4JVXFU66DTTDPSUKEDZVVZ7QO7UI52CU3K3U,2.46461,clear\nAward 10,GCQJ5TDMOSYKGULI565ZH2D22X6W4FLQB6LHFSFHIABFDXMM54GHNAWW,1.85016,clear\nAward 11,GCQIROH23PRRROK2GWMZUTXO3GEKK5AD34HX55U7OEFMOVFR7BXALE35,1.64525,clear\nAward 12,GBXGVUK4R6QLSKTWKHAYUT5GCAFL2W2G53X2LTCONTVGK5E6AC2J6UU2,1.49264,clear\nAward 13,GDQLOBMTNN6I3VG7BQIVHHLQULQFZIEKFHQJST5LCG63NV63GFBX4XAR,1.41469,hold\nAward 14,GDXWOOTN44ENYL2I55XA6HFQIRSNBQ46CUP2WUA7H7PBUYM6SDTPMI2T,1.31288,clear\nAward 15,GDXF66NSSV7LVJAWSE6N2CZ7ZPS4UYH5OLP5YASYYFEKJYJYLIAKLLT2,1.28684,clear\nAward 16,GBXIAE7DVZQ26O2GTL2RBTPXC75QL4SIPKW3VU3G44GRAOA53QALEAHA,1.15565,clear"};
   let next;
   try{next=model.buildCustomDraft(fields);}catch{
    clear();
    alertAt(error,'The illustration could not be validated; your current plan is unchanged.');
    return;
   }
   m=next;
   notice='Validated fictional Giveth illustration loaded. The 5-unit cap remains the active practice plan.';
   failure=false;
   render();
   q('#comparison-cap').value='5.5';
   q('#comparison-cap').focus();
  });
  return {guard:guardComparison,clear};
 }
 function savePlan(e){
  if(!e.isTrusted||e.currentTarget!==q('#manifest-save'))return;
  if(!m.state.funded&&(dirty||editor?.importing()||!draftMatches())){
   guard();
   q('#draft-dirty')?.focus();
   return;
  }
  const status=q('#manifest-status');
  try{
   // Regenerate from the validated model. The copy field is never an input.
   const plan=model.exportPracticeManifest(m);
   const raw=JSON.stringify(plan,null,2)+'\n';
   const a=document.createElement('a'),url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   a.href=url;
   a.download='roundclose-plan-'+plan.draftSha256.slice(0,10)+'.json';
   document.body.append(a);
   try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
   status.textContent='Download requested. Open Check my role to review any policy, or Run a round for the supported three-recipient native Testnet plan.';
  }catch{
   status.textContent='Download unavailable. Copy the validated plan JSON below instead.';
  }
 }
 function reviewDraft(){
  if(!m.state.funded&&(dirty||editor?.importing()||!draftMatches()))return null;
  return JSON.stringify(model.exportPracticeManifest(m),null,2)+'\n';
 }
 // Preserve the invoking role and the action's visual position when rebuilding
 // the practice UI. Other draft/loading/reset feedback remains at the top.
 function actionOrigin(form){
  const section=form.closest('.practice-step'),act=form.elements.namedItem('action')?.value;
  if(!section||!['claim-base','claim-tranche','approve','reject','decision-passed','expire','claim-passed','close','fund'].includes(act))return null;
  const anchor=form.closest('.award-row,.review-row')||form;
  return {section:section.id,act,index:form.elements.namedItem('index')?.value||'',top:Math.max(0,anchor.getBoundingClientRect().top)};
 }
 function placeActionFeedback(target,origin){
  if(!origin)return false;
  const section=document.getElementById(origin.section);
  if(!section)return false;
  const matching=[...section.querySelectorAll('form.inline-action')].find(f=>f.elements.namedItem('action')?.value===origin.act&&(f.elements.namedItem('index')?.value||'')===origin.index);
  const anchor=matching?.closest('.award-row,.review-row,.right-actions,.stack-actions')||matching;
  if(anchor)anchor.before(target);else section.prepend(target);
  target.tabIndex=-1;
  target.focus({preventScroll:true});
  const top=Math.max(12,Math.min(origin.top,window.innerHeight-target.offsetHeight-12));
  window.scrollBy(0,target.getBoundingClientRect().top-top);
  return true;
 }
 function render(focus=false,origin=null){
  if(roundReview){roundReview.destroy();roundReview=null}
  dirty=false;
  editor=null;
  comparison=null;
  swap(view.workspace(m,token,notice,failure));
  q('#manifest-save').addEventListener('click',savePlan);
  if(draftForm()){
   editor=mountRoster(draftForm());
   comparison=mountComparison();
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
  roundReview=RC_REQUIRE('./organizer-round-view.cjs').mount(document,main,reviewDraft);
  if(focus){
   const target=q('.feedback[role="status"],.feedback[role="alert"]');
   if(target&&!placeActionFeedback(target,origin)){target.tabIndex=-1;target.focus();}
  }
 }
 function submit(e){
  const form=e.target;
  if(!(form instanceof HTMLFormElement)||form.getAttribute('action')!=='/workspace')return;
  e.preventDefault();
  const act=new FormData(form).get('action'),origin=actionOrigin(form);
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
  render(true,origin);
 }
 document.addEventListener('submit',submit);
 render();
 const jump=location.hash.slice(1);
 if(jump==='round-review')roundReview.open();
 window.addEventListener('pagehide',()=>{roundReview?.reset();comparison?.clear();});
 if(['sponsor','reviewers','recipients','cutoffs','fund-help','policy-comparison'].includes(jump)){
  const target=document.getElementById(jump);
  if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
 }
}
if(current==='/inspect'){
 const guardPanel=q('#closed-guard-live');if(guardPanel)RC_REQUIRE('./closed-round-probe-ui.cjs').mount({container:guardPanel,probe:RC_REQUIRE('./closed-round-probe.cjs')});
 RC_REQUIRE('./inspector-browser.cjs').mount(document,RC_REQUIRE('./recorded-operator-snapshots.cjs'));
}
})();
