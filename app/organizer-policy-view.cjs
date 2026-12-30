'use strict';
// Lookup and comparison stay offline. Only a separate, optional control can check a wallet message.
const A=require('./organizer-policy-artifact.cjs'),Reg=require('./operator-state-register.cjs'),{sample,DRAFT_LIMIT}=require('./operator-model.cjs'),{buildCustomDraft}=require('./product-model.cjs');
const {createSettlementHandoff,importedReport}=require('./policy-settlement-handoff.cjs');
// Keep the original raw text for duplicate-key, size and digest checks.
function openPolicy(raw){
 return JSON.parse(raw)?.schema===A.SCHEMA?A.parseArtifact(raw):A.fromManifest(raw);
}
async function readPolicyFile(file){
 if(!file||!file.size||file.size>DRAFT_LIMIT+1024)throw Error('Invalid file size.');
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength!==file.size)throw Error('Incomplete file.');
 return openPolicy(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
}
async function readReportFile(file){
 const {LIMIT}=require('./operator-state-change.cjs');
 if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>LIMIT)throw Error('Invalid report size.');
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength!==file.size)throw Error('Incomplete report.');
 const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
 return {raw,...importedReport(raw)};
}
function example(){
 const rows=sample.csv.split('\n').slice(1).map(r=>r.split(','));
 const csv=['name,address,amount,lane',...[480,300,200,120].map((n,i)=>['Example award '+(i+1),rows[i][1],n,i===3?'hold':'clear'].join(','))].join('\n');
 return A.createArtifact(buildCustomDraft({...sample,asset:A.NATIVE,cap:'500',csv}).policy,'fictional-example');
}
function roleBox(){
 return `<section class="panel policy-panel role-box" aria-labelledby="role-title">
  <h2 id="role-title">2. Check my role</h2>
  <p id="role-limit"><strong>Address match only.</strong> A match shows a place in the plan. It cannot prove account ownership, payment or current eligibility.</p>
  <p id="role-ready" class="subtle">Open a policy first. Address checks require JavaScript.</p>
  <div class="role-heading"><label for="role-address">Public Stellar account address</label>
   <label class="pick-label" for="role-pick">Choose from the policy</label>
   <select id="role-pick" autocomplete="off" disabled><option value="">Choose a listed address</option></select>
  </div>
  <div class="role-lookup">
   <textarea id="role-address" rows="2" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="role-help role-limit" disabled></textarea>
   <button class="button primary" id="role-check" type="button" disabled>Check my role</button>
   <button class="button secondary" id="role-clear" type="button" disabled>Clear address</button>
  </div>
  <p id="role-help" class="subtle">Use a 56-character public G address. Never paste a secret key. Your lookup stays on this device.</p>
  <p id="role-status" role="status" aria-live="polite" aria-atomic="true"></p>
  <div id="role-result"></div>
  <div id="role-proof" hidden></div>
  <button class="button secondary" id="role-jump" type="button" disabled hidden>Compare with a record</button>
 </section>`;
}
function mountRole(doc,el,units,checkedPolicy,selected){
 const q=id=>doc.getElementById(id);
 const input=q('role-address'),button=q('role-check'),clear=q('role-clear'),pick=q('role-pick');
 const status=q('role-status'),result=q('role-result'),ready=q('role-ready');
 function forget(){
  selected(null);
  result.replaceChildren();
  status.textContent='';
  input.removeAttribute('aria-invalid');
  input.setAttribute('aria-describedby','role-help role-limit');
 }
 function reset(a){
  forget();
  input.value='';
  input.disabled=button.disabled=clear.disabled=pick.disabled=!a;
  pick.replaceChildren(el('option','Choose a listed address'));
  pick.firstChild.value='';
  if(a){
   // The full value is checked after explicit confirmation. A label never sets the matched role.
   const add=(label,address)=>{
    const opt=el('option',label+' · '+address.slice(0,5)+'…'+address.slice(-6));
    opt.value=address;
    pick.append(opt);
   };
   add('Sponsor',a.policy.sponsor);
   a.policy.reviewers.forEach((address,i)=>add('Reviewer '+(i+1),address));
   a.policy.recipients.forEach((address,i)=>add('Recipient '+(i+1),address));
  }
  ready.textContent=a?'Loaded '+({'practice-manifest':'Practice policy','fictional-example':'fictional example','retrospective-example':'reconstructed historical policy'})[a.origin]+' · '+a.policy.recipients.length+' recipients · '+a.artifactSha256.slice(0,12)+'…':
    'Open a policy first. Address checks require JavaScript.';
 }
 function invalid(){
  input.value='';
  pick.value='';
  input.setAttribute('aria-invalid','true');
  input.setAttribute('aria-describedby','role-help role-limit role-status');
  status.textContent='Use one valid public G address with all 56 characters and no spaces. The entry was cleared.';
  input.focus();
 }
 function describe(a,x){
  const p=a.policy,amt=n=>units(n,p.asset),row=x.award;
  const held=amt(a.branches.timeoutSponsorReturn);
  const slot=x.index===null?'':String(x.index+1);
  const title=x.role==='sponsor'?'Sponsor':x.role==='reviewer'?'Reviewer '+slot:
    row?'Recipient '+slot+' · '+(row.lane==='held'?'Held award':'Clear award'):'No assigned role';
  const heading=el('h4',title);
  const intro=x.role==='sponsor'?'The sponsor would authorize the full '+amt(a.branches.pool)+' pool once. After funding, the sponsor cannot redirect awards or decide their release.':
   x.role==='reviewer'?'This is one of three reviewers. Each may vote once while the funded round is open and undecided. A split vote leaves the decision pending. Reviewers receive no award for voting.':
   row?(row.lane==='held'?'This address is the fixed payee of the held award. It needs two approvals before a claim.':'This address is the fixed payee of a clear award. Its base can be claimed once after funding, independently of voting.'):
   'This address is outside the sponsor, reviewer and recipient lists. It has no assigned award or vote. Check the address and policy if you expected a match.';
  const facts=el('dl');
  function fact(k,v){const line=el('div');line.append(el('dt',k),el('dd',v));facts.append(line);}
  if(row){
   fact('Base allocation',amt(row.base));
   fact('Before decision',amt(row.beforeDecision));
   fact('If approved',amt(row.approval));
   fact('If rejected',amt(row.rejection));
   fact('If timed out',amt(row.timeout));
  }else{
   fact('If approved','The held recipient could claim '+held+'.');
   fact('If rejected',held+' would be reallocated to eligible clear rows within the cap.');
   fact('If timed out','Expiry would return '+held+' to the sponsor.');
  }
  const notes=[];
  if(row)notes.push(row.lane==='held'?
   'Rejection reallocates this award to clear rows. If the decision times out, expiry returns the held amount to the sponsor.':
   (row.rejectionBonus==='0'?'This row gets no rejection bonus.':
    'The rejection total includes a separate '+amt(row.rejectionBonus)+' bonus. It could be claimed even if the base had already been paid.')+
   ' Approval leaves the base unchanged. Timeout returns only the held amount to the sponsor on expiry.');
  notes.push('Funding and voting are possible through ledger '+p.decision_end+', inclusive. Two of three reviewers must agree. Afterward, anyone can trigger expiry if the funded round is still open and undecided.');
  notes.push('In a funded, open round, claims run through ledger '+p.claim_end+', inclusive. Anyone can relay a claim. Payment goes only to the listed recipient.');
  notes.push('A vote or cutoff alone moves no funds. Only after ledger '+p.claim_end+' can anyone close the funded round. The sponsor gets the pool balance after payments and prior refunds.');
  const key=el('code','Policy artifact '+x.artifactSha256);
  const caveat=el('p',row?'Conditional totals for this row. Do not add the scenarios together.':'Conditional rules for the whole pool. This address has no recipient allocation.');
  caveat.className='subtle';
  const detail=el('details');
  detail.className='policy-more';
  detail.append(el('summary','Deadlines, voting and full policy ID'),...notes.map(v=>el('p',v)));
  if(x.index!==null)detail.append(el('p',(row?'Recipient':'Reviewer')+' index in the policy file · '+x.index));
  detail.append(key);
  result.replaceChildren(heading,el('p',intro),caveat,facts,detail);
  status.textContent='Address match only · '+title+'. Conditional policy rules follow.';
 }
 function lookup(){
  forget();
  const a=checkedPolicy();
  if(!a){reset(null);return;}
  const address=input.value;
  let match;
  try{match=A.checkRole(JSON.stringify(a),address);}
  catch{invalid();return;}
  describe(a,match);
  if(match.role!=='outsider'){
   // Keep the original match digest and the exact address submitted to checkRole.
   // Never infer a beneficiary from a transaction source or a role label.
   selected(Object.freeze({artifactSha256:match.artifactSha256,role:match.role,index:match.index,address}));
  }
 }
 pick.addEventListener('change',e=>{
  forget();
  input.value=e.isTrusted?pick.value:'';
  if(input.value)status.textContent='Address selected. Check the role to see the planned terms.';
 });
 input.addEventListener('input',()=>{
  forget();
  pick.value='';
  if(input.value&&(input.value.length>56||input.value[0]!=='G'||/[^A-Z2-7]/.test(input.value)))invalid();
 });
 input.addEventListener('keydown',e=>{
  if(e.isTrusted&&e.key==='Enter'&&!e.isComposing){e.preventDefault();lookup();}
 });
 button.addEventListener('click',e=>{if(e.isTrusted)lookup();});
 function clearAddress(){forget();input.value='';pick.value='';}
 clear.addEventListener('click',e=>{if(e.isTrusted){clearAddress();input.focus();status.textContent='Address cleared.';}});
 doc.defaultView?.addEventListener('pagehide',clearAddress);
 doc.defaultView?.addEventListener('pageshow',clearAddress);
 reset(null);
 return {reset,clearAddress};
}
function page(shell){
 return shell('/policy','Check my role',`
 <section class="pagehead role-intro"><div>
  <p class="eyebrow">Round policy · Stellar Testnet</p>
  <h1>Check your role in a round.</h1>
  <p>See what a policy means for an address. Compare it with the recorded outcome, without signing in or connecting a wallet.</p>
 </div></section>
 <noscript><p class="notice">JavaScript is off. Policy validation, address matching, downloads and comparisons are unavailable. You can still read <a href="/award/#closed-recipients">recorded award notices</a> and <a href="/evidence/">recorded evidence</a>.</p></noscript>
 <section class="panel policy-panel policy-open" aria-labelledby="policy-title">
  <h2 id="policy-title">1. Open a policy</h2>
  <div class="policy-setup">
  <div class="policy-examples" id="sbwd">
   <h3 id="jdbs">Try an example</h3>
   <div class="actions" id="o3e3">
    <button class="button secondary" id="policy-demo-o3e3" disabled type="button">Recorded split vote · O3E3</button>
    <button class="button secondary" id="policy-demo-jdbs" disabled type="button">Recorded rejection · JDBS</button>
    <button class="button secondary" id="policy-demo-sbwd" disabled type="button">Recorded approval · SBWD</button>
    <button class="button secondary" id="policy-demo-approved" disabled type="button">Recorded approval · SBR7Q</button>
    <button class="button secondary" id="policy-demo-3gry" disabled type="button">Recorded approval · 3GRY</button>
    <button class="button secondary" id="policy-demo-timeout" disabled type="button">Recorded timeout · ITOT</button>
    <button class="button secondary" id="policy-fiction" disabled type="button">Load fictional cap example</button>
   </div>
   <p class="subtle">Each example reconstructs a policy from its dated report. O3E3 shows what happened during a tie. JDBS shows rejection and SBWD shows approval on the public site. SBR7Q and 3GRY are separate historical rounds. Choose an address and compare to see the recorded outcome.</p>
  </div>
  <div class="policy-paste" id="open-plan" tabindex="-1">
  <h3>Use your own plan</h3>
  <noscript><p>Enable JavaScript to open a file, or <a href="/award/#closed-recipients">read recorded awards</a>.</p></noscript>
  <p id="policy-file-help">Choose a saved <a href="/workspace/">practice plan</a> or intended policy. The file stays on this device.</p>
  <button class="button primary" id="policy-choose" type="button" aria-describedby="policy-file-help policy-input-status" disabled>Open JSON file</button>
  <input id="policy-file" type="file" accept=".json,application/json" aria-label="Select one RoundClose plan or policy" hidden disabled>
  <p id="policy-input-status" role="status" aria-live="polite"></p>
  <label for="policy-input">Or paste the plan or policy JSON</label>
  <textarea id="policy-input" aria-describedby="policy-input-status" disabled rows="3" autocomplete="off" maxlength="33792" spellcheck="false" placeholder="Paste the complete JSON here"></textarea>
  <div class="actions">
   <button class="button secondary" id="policy-import" disabled type="button">Validate and open</button>
   <button class="button secondary" id="policy-export" type="button" disabled>Download intended policy JSON</button>
  </div>
  </div>
  </div>
  <p class="subtle policy-scope"><strong>Not a commitment or signature.</strong> A policy lists public addresses and amounts without private roster labels. A match cannot establish who wrote it or when.</p>
  <details class="policy-more" id="policy-terms" hidden>
   <summary>Review all recipients and possible outcomes</summary>
   <div id="policy-preview"></div>
  </details>
 </section>`+roleBox()+`
 <section class="panel policy-panel policy-history" aria-labelledby="history-title">
  <h2 id="history-title">3. Compare with a historical record</h2>
  <p>Choose a recorded Testnet round or a public observation saved in this browser from <a href="/inspect/">Inspect</a>. No live request is made here.</p>
  <div id="report-import" hidden>
   <p class="subtle" id="report-help">Have a file from another device? Use the state-only JSON from Inspect. The file stays in this tab. Anyone can edit it, so check the round address and receipts separately.</p>
   <button class="button secondary" id="report-choose" type="button" aria-describedby="report-help policy-status" disabled>Open a state report</button>
   <input id="report-file" type="file" accept=".json,application/json" aria-label="Select one state report" hidden disabled>
  </div>
  <label for="policy-observation">Historical observation</label>
  <select id="policy-observation" autocomplete="off" disabled><option value="">Choose observed round</option></select>
  <div class="actions">
   <button class="button primary" id="policy-compare" type="button" disabled>Compare policy to selected observation</button>
   <button class="button secondary" id="policy-export-result" type="button" disabled>Download comparison packet JSON</button>
  </div>
  <p id="policy-status" role="status" aria-live="polite" aria-atomic="true"></p>
  <section id="role-settlement" tabindex="-1" aria-labelledby="role-outcome-title" hidden></section>
  <div id="policy-comparison"></div>
  <p class="subtle">A comparison includes the policy and historical round data. It omits your address lookup. Check the exported packet against an independently obtained observation.</p>
 </section>`);
}
// Present one role's state from a verified comparison. Never read from the lookup field here.
function showSettlement(box,el,units,x){
 const {selection:s,observation:v,settlement:r}=x;
 const saved=v.source==='browser-local-saved-observation';
 const imported=v.source==='user-supplied-state-report';
 const fmt=n=>units(n,v.asset);
 const tiedRole=r&&v.source==='retained-provider-observation'&&v.round==='CCGRJKNLFU2CE7CDACFG76UUDTYVNCV5FK4TME3CODNNA3J6F7XDO3E3'&&s.role==='reviewer';
 const who=tiedRole?['Reviewer A','Reviewer B','Reviewer C · Tie-breaker'][s.index]:
   s.role==='sponsor'?'Sponsor':(s.role==='reviewer'?'Reviewer ':'Recipient ')+(s.index+1);
 const header=el('p',(imported?'Imported report':saved?'Saved in this browser':'Recorded Testnet')+' · Ledger '+v.ledger);
 header.className='eyebrow';
 const heading=el('h3',who+(imported?' · Reported outcome':' · Historical outcome'));
 heading.id='role-outcome-title';
 const time=el('time',v.closedAt.replace('T',' ').replace(/(\.000)?Z$/,' UTC'));
 time.dateTime=v.closedAt;
 const identity=el('p');
 if(r)identity.append(s.address.slice(0,7)+'…'+s.address.slice(-7),el('span',' · '));
 identity.append(time);
 identity.className='subtle';
 const explanation=el('p');
 const facts=el('dl');
 const add=(name,value)=>{const line=el('div');line.append(el('dt',name),el('dd',value));facts.append(line);};
 box.replaceChildren(header,heading,identity);
 if(!r){
  const mismatch=x.status==='POLICY_MISMATCH';
  heading.textContent=mismatch?'No payment history linked':'Matching policy, round unfunded';
  explanation.textContent=mismatch?
   'The selected round has different terms. Review the differences below or choose another observation.':
   'The policy matched, but this observation showed no funding. The amounts in the plan are conditional.';
 }else if(r.type==='sponsor-accounting'){
  add('Committed pool',fmt(r.committedStroops));
  add('Paid to recipients',fmt(r.paidToRecipientsStroops));
  add('Returned to sponsor',fmt(r.returnedToSponsorStroops));
  add('Remaining',fmt(r.remainingStroops));
  explanation.textContent='This is the balance of the committed pool at that ledger. A return to the sponsor is separate from recipient payments.';
 }else if(r.type==='reviewer-state'){
  add('Vote recorded',{'approved':'Approved','rejected':'Rejected','none-observed':'No vote recorded'}[r.vote]);
  add('Round decision',r.decision);
  add('Decision cutoff','Ledger '+r.decisionCutoffLedger);
  explanation.textContent='This vote belongs to the listed reviewer. Relaying a claim does not change who receives the award.';
 }else{
  const n=r.notice.observed;
  add('Paid to recipient',fmt(n.paidStroops));
  add('Eligible then',fmt(n.eligibleStroops));
  add('Returned to sponsor',fmt(n.refundAttributionStroops));
  add('Remaining',fmt(n.remainingStroops));
  if(n.refundAttributionStroops!=='0'){
   explanation.textContent=(n.paidStroops==='0'?'No payment to this recipient was recorded. ':'')+
    'The round state shows this award’s share of the sponsor refund. It does not establish a separate recipient transfer.';
  }else explanation.textContent=n.interpretation;
 }
 if(r){
  const decision=v.decision==='Rejected'?'Held award rejected':v.decision;
  const state=el('p',decision+' · '+(v.closed?'Closed':'Open')+' at this ledger');
  state.className='history-state';
  box.append(state);
  if(x.intentOrigin!=='retrospective-example'){
   const distinction=el('p',imported?'The file describes the selected round. Check its address against your own records.':'These amounts belong to the selected historical round. Matching terms do not prove that your plan was funded.');
   distinction.className='history-origin';
   box.append(distinction);
  }
  box.append(facts);
 }
 box.append(explanation);
 if(r?.recordedNoticePath){
  const link=el('a','Open recorded award notice');
  link.href=r.recordedNoticePath;
  link.className='button secondary';
  box.append(link);
 }else if(r&&v.source==='retained-provider-observation'&&v.round==='CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY'){
  const link=el('a','Open 3GRY record and notices');
  link.href='/evidence/3gry/#reports';
  link.className='button secondary';
  box.append(link);
 }
 if(r&&v.source==='retained-provider-observation'&&v.round==='CALZ6YTFTLILJN2BVPS55AV2SRBMTJ4Q6XI3QCENNRDW4PLJTGQOSBWD'){
  const link=el('a','Open SBWD record and notices');
  link.href='/evidence/sbwd/#awards';
  link.className='button secondary';
  box.append(link);
 }
 if(r&&v.source==='retained-provider-observation'&&v.round==='CCGRJKNLFU2CE7CDACFG76UUDTYVNCV5FK4TME3CODNNA3J6F7XDO3E3'){
  const link=el('a','Open O3E3 record and notices');
  link.href='/evidence/o3e3/'+(r.type==='recipient-state'?'#award-'+(r.recipientIndex+1):'#split');
  link.className='button secondary';
  box.append(link);
 }
 if(r&&v.source==='retained-provider-observation'&&v.round==='CD7ANXTDTEK7P55HQDSKT3JIXXXS4RX44MSFZOZJ4E6WPDARQDJSJDBS'){
  const link=el('a','Open JDBS record and notices');
  link.href='/evidence/jdbs/'+(r.type==='recipient-state'?'#award-'+(r.recipientIndex+1):'#actions');
  link.className='button secondary';
  box.append(link);
 }
 const scope=el('p',imported?'Amounts and votes come from the supplied file. No receipt, account access or current eligibility has been verified.':!r?'This comparison concerns the selected observation only. It says nothing about other rounds.':saved?'Locally saved historical data. No transaction receipts are attached.':
  'Historical state only. Check individual receipts separately. This does not verify current eligibility or ownership.');
 scope.className='subtle';
 const round=el('code','Round '+v.round);
 box.append(scope,round);
 box.hidden=false;
}
function mount(doc,recorded,storage){
 const q=s=>doc.querySelector(s),input=q('#policy-input'),out=q('#policy-preview'),result=q('#policy-comparison'),status=q('#policy-status'),selection=q('#policy-observation'),exportPolicy=q('#policy-export'),compare=q('#policy-compare'),exportResult=q('#policy-export-result');
 let artifact=null,comparison=null,packet=null;
 function el(tag,text){const x=doc.createElement(tag);if(text!==undefined)x.textContent=text;return x;}
 const units=(v,asset)=>{if(asset!==A.NATIVE)return String(v)+' base units (precision unverified)';const n=BigInt(v),whole=n/10000000n,frac=String(n%10000000n).padStart(7,'0').replace(/0+$/,'');return String(whole)+(frac?'.'+frac:'')+' test XLM';};
 const rowText=(v,asset)=>v===null?'Not in this policy':v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'index')&&Object.hasOwn(v,'base')?'Slot '+(v.index+1)+' · '+v.lane+' · '+units(v.base,asset):Array.isArray(v)?v.map((x,i)=>(i+1)+'. '+x).join('\n'):String(v);
 function table(headers,rows){const t=el('table');t.className='table';t.setAttribute('role','table');const head=el('thead'),h=el('tr');head.setAttribute('role','rowgroup');h.setAttribute('role','row');headers.forEach(x=>{const th=el('th',x);th.scope='col';th.setAttribute('role','columnheader');h.append(th);});head.append(h);const body=el('tbody');body.setAttribute('role','rowgroup');for(const row of rows){const tr=el('tr');tr.setAttribute('role','row');row.forEach((x,i)=>{const td=el('td');td.setAttribute('role','cell');const label=el('span',headers[i]);label.className='policy-cell-label';label.setAttribute('aria-hidden','true');td.append(label,el('span',String(x)));tr.append(td);});body.append(tr);}t.append(head,body);const wrap=el('div');wrap.className='policy-scroll';wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',headers[0]==='Field'?'Immutable policy differences':headers.includes('Policy match')?'Recipient policy comparison':headers.includes('Paid at observation')?'Matched historical recipient accounting':'Intended recipient policy');wrap.append(t);return wrap;}
 const feedback=q('#policy-input-status'),terms=q('#policy-terms');
 const file=q('#policy-file'),choose=q('#policy-choose');
 let revision=0;
 const box=q('#role-settlement'),jump=q('#role-jump'),address=q('#role-address');
 const register=storage?{getItem:key=>storage.getItem(key)}:null;
 const reportFile=q('#report-file'),reportChoose=q('#report-choose');
 let supplied=null,reportRevision=0,readingReport=false;
 const desk=createSettlementHandoff(recorded,register,()=>supplied?.raw);
 const choices=new Map();
 let current=null,comparedKey='',priorRegister=null,availability='initial';
 // The lookup, signature check and settlement report cannot contribute to one another.
 let proofInput=null;
 const wallet=require('./role-address-panel.cjs').mount(doc,q('#role-proof'),()=>{
  if(!proofInput||!artifact||current!==proofInput.selection||current.address!==address.value||
    input.value!==proofInput.raw||JSON.stringify(artifact,null,2)!==proofInput.raw)return null;
  return proofInput;
 });
 function option(key,label,view,source){
  choices.set(key,{view,source});
  const o=el('option',key.startsWith('saved:')?'Saved · '+view.round.slice(-6)+' · '+view.ledger:label);
  o.title=view.round+' · Ledger '+view.ledger;
  o.value=key;
  selection.append(o);
 }
 const recordingNames={o3e3:'Recorded split vote · O3E3',jdbs:'Recorded rejection · JDBS',sbwd:'Recorded approval · SBWD',approved:'Recorded approval · SBR7Q','3gry':'Recorded approval · 3GRY',timeout:'Recorded timeout · ITOT'};
 for(const [key,v] of Object.entries(recorded))option(key,recordingNames[key],v,'retained-provider-observation');
 function clearPersonal(){
  box.hidden=true;
  box.replaceChildren();
  jump.disabled=jump.hidden=!current;
  jump.textContent='Compare with a record';
 }
 function invalidateResult(){
  wallet.stop('CHANGED');
  comparison=null;
  packet=null;
  comparedKey='';
  result.replaceChildren();
  exportResult.disabled=true;
  clearPersonal();
  status.textContent='';
 }
 function forgetReport(){
  reportRevision++;
  readingReport=false;
  if(supplied){
   choices.delete(supplied.key);
   for(const item of Array.from(selection.options))if(item.value===supplied.key)item.remove();
  }
  supplied=null;
  reportFile.value='';
  reportChoose.removeAttribute('aria-invalid');
 }
 function chooseAgain(){
  forgetReport();
  selection.value='';
  compare.disabled=true;
  invalidateResult();
 }
 function watchRegister(){
  if(!register)return false;
  let raw=null,rows=[],mode='ok';
  try{
   raw=register.getItem(Reg.KEY);
   if(availability==='ok'&&raw===priorRegister)return false;
   rows=Reg.load({getItem:()=>raw});
  }catch{
   mode='unavailable';
   raw=null;
   if(availability===mode)return false;
  }
  const wasReady=availability!=='initial';
  priorRegister=raw;
  availability=mode;
  if(wasReady)chooseAgain();
  for(const o of Array.from(selection.options))if(o.value.startsWith('saved:')){
   choices.delete(o.value);
   o.remove();
  }
  for(const {view,report} of rows)option('saved:'+view.round,'Saved in this browser',
    {...view,reconciliation:report},'browser-local-saved-observation');
  if(mode==='unavailable')status.textContent='Saved observations are unavailable. Recorded examples are still available.';
  else if(wasReady)status.textContent='Saved observations changed. Select a record and compare again.';
  return wasReady;
 }
 function currentPolicy(){
  if(artifact&&input.value===JSON.stringify(artifact,null,2))return artifact;
  invalidateDraft();
  feedback.textContent='Validate the changed policy first.';
  return null;
 }
 function ensureCurrent(){
  if(!currentPolicy())return false;
  if(current&&current.address!==address.value)roleUI.clearAddress();
  if(watchRegister())return false;
  if(packet&&comparedKey!==selection.value){
   invalidateResult();
   compare.disabled=!selection.value;
   status.textContent='Observation changed. Compare again.';
   return false;
  }
  return true;
 }
 function refreshPersonal(){
  clearPersonal();
  if(!current||!packet)return;
  // ensureCurrent may clear a selection restored by the browser.
  if(!ensureCurrent()||!current)return;
  try{
   const verified=desk.review({artifactRaw:JSON.stringify(artifact),packetRaw:JSON.stringify(packet),
    observationKey:comparedKey,selection:current});
   showSettlement(box,el,units,verified);
   jump.textContent='See the historical comparison';
  }catch{
   chooseAgain();
   status.textContent='This comparison could not be verified. Select the observation and compare again.';
  }
 }
 const roleUI=mountRole(doc,el,units,currentPolicy,value=>{
  current=value;
  proofInput=current?Object.freeze({raw:input.value,selection:current}):null;
  wallet.select();
  refreshPersonal();
 });
 function invalidateDraft(){
  revision++;
  file.removeAttribute('aria-invalid');
  artifact=null;
  reportChoose.disabled=true;
  roleUI.reset(null);
  terms.open=false;
  terms.hidden=true;
  out.replaceChildren();
  exportPolicy.disabled=true;
  chooseAgain();
 }
 function reconcile(){
  if(artifact&&!currentPolicy())return;
  if(current&&current.address!==address.value)roleUI.clearAddress();
  if(watchRegister())return;
  if(packet&&comparedKey!==selection.value)chooseAgain();
 }
 doc.defaultView?.addEventListener('storage',e=>{if(e.key===null||e.key===Reg.KEY){wallet.stop('CHANGED');reconcile();}});
 doc.defaultView?.addEventListener('focus',reconcile);
 doc.defaultView?.addEventListener('pageshow',reconcile);
 doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='visible')reconcile();});
 watchRegister();
 function preview(a){chooseAgain();artifact=a;roleUI.reset(a);terms.hidden=false;terms.open=false;out.replaceChildren(el('h3','Intended policy — uncommitted'),el('p','Origin: '+a.origin+' · Exact pool '+units(a.branches.pool,a.policy.asset)+' · Clear before decision '+units(a.branches.clearBeforeDecision,a.policy.asset)+' · Timeout held return '+units(a.branches.timeoutSponsorReturn,a.policy.asset)),el('p','Asset '+a.policy.asset),el('p','Sponsor '+a.policy.sponsor),...a.policy.reviewers.map((v,i)=>el('p','Reviewer '+(i+1)+': '+v)),el('p','Cap '+units(a.policy.recipient_cap,a.policy.asset)+' · Decision cutoff '+a.policy.decision_end+' · Claim cutoff '+a.policy.claim_end),el('code',a.artifactSha256),table(['Recipient','Lane','Base','Before decision','Approval','Rejection','Timeout','Reject bonus','Cap headroom'],a.branches.rows.map(r=>[r.address,r.lane,...[r.base,r.beforeDecision,r.approval,r.rejection,r.timeout,r.rejectionBonus,r.rejectionHeadroom].map(x=>units(x,a.policy.asset))])));exportPolicy.disabled=false;compare.disabled=!selection.value;}
 function set(a, focus=true){
  revision++;
  file.removeAttribute('aria-invalid');
  input.value=JSON.stringify(a,null,2);
  input.removeAttribute('aria-invalid');
  preview(a);
  reportChoose.disabled=reportFile.disabled;
  feedback.textContent='Policy loaded. Check a public address or choose a historical observation.';
  if(focus)q('#role-pick').focus();
 }
 function bind(id,fn,output=status){
  q(id).addEventListener('click',e=>{
   if(!e.isTrusted)return;
   try{fn();}
   catch(err){output.textContent=err.message||'Operation unavailable.';}
  });
 }
 input.addEventListener('input',()=>{
  invalidateDraft();
  input.removeAttribute('aria-invalid');
  feedback.textContent='Validate the edited policy before checking an address, comparing or exporting.';
 });
 selection.addEventListener('change',()=>{
  if(selection.value!==supplied?.key)forgetReport();
  invalidateResult();
  compare.disabled=!artifact||!selection.value;
  const picked=choices.get(selection.value)?.view;
  status.textContent=picked?'Ledger '+picked.ledger+' · '+picked.round:'Choose an observation.';
 });
 bind('#role-jump',()=>{
  if(!ensureCurrent()||!current)return;
  (box.hidden?selection:box).focus();
 });
 // A file never carries a previous address, comparison or authority. A later
 // edit, example or file choice always wins over an earlier pending read.
 if(typeof Blob!=='undefined'&&typeof Blob.prototype.arrayBuffer==='function'&&typeof TextDecoder==='function'){
  file.disabled=choose.disabled=false;
  reportFile.disabled=false;
  q('#report-import').hidden=false;
  bind('#report-choose',()=>{if(currentPolicy())reportFile.click();});
  reportFile.addEventListener('change',async e=>{
   if(!e.isTrusted||!reportFile.files?.length)return;
   const picked=reportFile.files.length===1?reportFile.files[0]:null;
   chooseAgain();
   if(!currentPolicy())return;
   const request=reportRevision,plan=revision;
   readingReport=true;
   status.textContent='Checking the state report on this device…';
   let item;
   try{item=await readReportFile(picked);}
   catch{
    if(request!==reportRevision||plan!==revision)return;
    readingReport=false;
    status.textContent='Could not open this report. Choose the original state report JSON from Inspect, up to 128 KiB.';
    reportChoose.setAttribute('aria-invalid','true');
    reportChoose.focus();
    return;
   }
   if(request!==reportRevision||plan!==revision||!ensureCurrent())return;
   readingReport=false;
   supplied=item;
   const v=item.view;
   option(item.key,'File · '+v.round.slice(-4)+' · '+v.ledger,v,item.source);
   selection.value=item.key;
   compare.disabled=false;
   status.textContent='Imported report · Ledger '+v.ledger+' · '+v.round+'. Check the round address before comparing.';
   compare.focus();
  });
  bind('#policy-choose',()=>file.click(),feedback);
  file.addEventListener('change',async e=>{
   if(!e.isTrusted||!file.files?.length)return;
   const selected=file.files.length===1?file.files[0]:null;
   file.value='';
   invalidateDraft();
   const request=revision;
   input.value='';
   input.removeAttribute('aria-invalid');
   feedback.textContent='Checking this file on your device…';
   let a;
   try{a=await readPolicyFile(selected);}
   catch{
    if(request!==revision)return;
    file.setAttribute('aria-invalid','true');
    feedback.textContent='Could not open this file. Use a saved plan (up to 33 KiB) or intended policy (up to 32 KiB) in JSON format.';
    choose.focus();
    return;
   }
   if(request===revision)set(a);
  });
  doc.defaultView?.addEventListener('pagehide',()=>{revision++;file.value='';if(supplied||readingReport)chooseAgain();});
 }else{
  choose.hidden=true;
  feedback.textContent='Paste the saved JSON to open it in this browser.';
 }
 bind('#policy-import',()=>{
  invalidateDraft();
  let a;
  try{
   a=openPolicy(input.value);
  }catch{
   input.setAttribute('aria-invalid','true');
   feedback.textContent='This file could not be validated. Paste the full saved Practice manifest or intended policy JSON.';
   input.focus();
   return;
  }
  set(a);
 },feedback);
 bind('#policy-fiction',()=>set(example()),feedback);
 function loadRecorded(k,focus=true){
   const v=recorded[k];
   if(!v)throw Error('Recorded example unavailable.');
   set(A.createArtifact(v.reconciliation.policy,'retrospective-example'),focus);
   // Selecting an example chooses the matching exact historical report. The
   // comparison still requires the explicit Compare action.
   selection.value=k;
   compare.disabled=false;
   status.textContent='Ledger '+v.ledger+' · '+v.round;
   feedback.textContent=recordingNames[k]+' loaded with its dated state report. Choose an address and compare. No current read.';
 }
 for(const k of ['approved','3gry','timeout','sbwd','jdbs','o3e3']){
  bind('#policy-demo-'+k,()=>loadRecorded(k),feedback);
 }
 function download(name,value){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'})),a=el('a');a.href=url;a.download=name;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 bind('#policy-export',()=>{
  if(currentPolicy())download('roundclose-intended-policy-'+artifact.artifactSha256.slice(0,10)+'.json',artifact);
 },feedback);
 bind('#policy-compare',()=>{
  invalidateResult();
  if(!ensureCurrent())return;
  const v=choices.get(selection.value);
  if(!v)throw Error('Open a policy and select an observation.');
  const next=A.exportComparison(artifact,v.view,v.source);
  A.verifyComparison(next,v.view,v.source);
  comparedKey=selection.value;
  packet=next;
  comparison=packet.comparison;
  const c=comparison;
  const imported=v.source==='user-supplied-state-report';
  const title=c.status==='POLICY_MISMATCH'?'Policy mismatch':
   imported?(c.status==='POLICY_MATCH_UNFUNDED'?'Policy matches an unfunded report':'Policy matches the imported report'):
   c.status==='POLICY_MATCH_UNFUNDED'?'Policy matches — observed unfunded':'Policy matches — historical funding observed';
  const summary=el('h3','Whole round · '+title);
  summary.tabIndex=-1;
  const full=el('details');
  full.className='policy-more';
  full.open=!!c.policyDiffs.length;
  full.append(el('summary',c.policyDiffs.length?'Review differences and recipient order':'Review the full round comparison'),
   el('p','Round '+c.round+' · ledger '+c.ledger+' · '+c.closedAt),el('p',c.caveat),
   el('p','Observed '+c.observedState.decision+' · '+(c.observedState.closed?'Closed':'Open')),
   el('code',c.comparisonSha256));
  if(c.policyDiffs.length)full.append(table(['Field','Intended','Observed'],c.policyDiffs.map(d=>[
   d.field,d.field==='recipient_cap'?units(d.intended,artifact.policy.asset):rowText(d.intended,artifact.policy.asset),
   d.field==='recipient_cap'?units(d.observed,c.asset):rowText(d.observed,c.asset)])));
  full.append(table(['Recipient','Intended row','Observed row','Policy match'],c.rows.map(r=>[
   r.address,rowText(r.intended,artifact.policy.asset),rowText(r.observed,c.asset),r.match?'Yes':'No'])));
  if(c.matchedAccounting&&c.status==='POLICY_MATCH_FUNDED_OBSERVED')
   full.append(table(['Recipient','Paid at observation','Sponsor refund attribution','Remaining','Status'],
    c.matchedAccounting.map(r=>[r.address,units(r.paid,c.asset),units(r.sponsorRefundAttribution,c.asset),units(r.remaining,c.asset),r.status])));
  result.append(summary,full);
  exportResult.disabled=false;
  status.textContent=(imported?'Imported report':comparedKey.startsWith('saved:')?'Locally saved':'Recorded')+' · Ledger '+c.ledger+
   (c.policyDiffs.length?' · '+c.policyDiffs.length+' differences in the policy.':' · All policy terms match.');
  refreshPersonal();
  if(packet)(box.hidden?summary:box).focus();
 });
 bind('#policy-export-result',()=>{
  if(!ensureCurrent()||!packet)return;
  const v=choices.get(comparedKey);
  if(!v){chooseAgain();return;}
  try{A.verifyComparison(packet,v.view,v.source);}
  catch{chooseAgain();status.textContent='Select the observation and compare again.';return;}
  download('roundclose-policy-comparison-'+comparison.comparisonSha256.slice(0,10)+'.json',packet);
 });
 for(const id of ['#policy-input','#policy-import','#policy-fiction','#policy-demo-approved','#policy-demo-3gry','#policy-demo-timeout','#policy-observation'])q(id).disabled=false;
 for(const name of ['sbwd','jdbs','o3e3']){
  if(!recorded[name])continue;
  q('#policy-demo-'+name).disabled=false;
  if(doc.defaultView?.location?.hash==='#'+name)loadRecorded(name,false);
 }
}
module.exports={page,mount,example,openPolicy,readPolicyFile,readReportFile};
