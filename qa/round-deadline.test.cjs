'use strict';
// Fictional, already expired SDK calls. Exercise the public fixed routes,
// durable handoffs and independent state decoder without a provider or wallet.
// The generic test oracle creates arbitrary call sequences and ledger data.
// Only its raw calls and practice inputs are used, never an independent plan
// or an independent handoff as a substitute for a reviewed v1/v2 session.
const test=require('node:test'),a=require('node:assert/strict');
const {xdr:X,scValToNative:to}=require('@stellar/stellar-sdk');
const {scenario}=require('./independent-receipts-fixture.cjs');
const {observationInput,wireInput}=require('./independent-observe-fixture.cjs');
const {memory,alter}=require('./independent-handoff-fixture.cjs');
const {profile}=require('./independent-workflow-fixture.cjs');
const {reviewPlan}=require('../app/organizer-round-intake.cjs');
const {verifyReceiptPrefix}=require('../app/organizer-round-receipts.cjs');
const {createRecords}=require('../app/round-records.cjs');
const {createStatements}=require('../app/round-statement.cjs');
const {verifyProgress}=require('../app/organizer-round-progress.cjs');
const {fromSelection}=require('../app/organizer-round-files.cjs');
const {canEnd,closeAt,currentStep}=require('../app/round-deadline.cjs');
const {expectedRole}=require('../app/round-start.cjs');
const {compare,available,checkQuote}=require('../app/round-match.cjs');
const {keys}=require('../app/public-native-round-readonly.cjs');
const observe=require('../app/round-observe.cjs'),tx=require('../app/round-tx.cjs');
const J=JSON.stringify,B=x=>x.toXDR('base64'),read=x=>JSON.parse(x).result;
const relay='reviewer-a-relay';
const routes={
 approve:['base0','A','B','held'],
 'reject-residual':['base0','base2','A','B','bonus2'],
 'reject-all':['base0','base2','A','B','bonus0','bonus2']
};
function sample(path,n,options={},branch=scenario()){
 const order=routes[path].slice(0,n-2);
 const x=branch(path==='approve'?'YY':'NN',{order,...options});
 const {manifestRaw,artifactRaw}=x.inputs;
 const inputs={manifestRaw,artifactRaw,claimModes:n===2?['recipient','recipient']:[relay,relay],
  ...(path==='approve'?{}:{path})};
 return {inputs,plan:reviewPlan(inputs),round:x.round,saltHex:x.saltHex,rawReceipts:x.rawReceipts,n};
}
const book=(storage=memory())=>createRecords({storage,deriveRound:tx.deriveRound,isQuote:tx.isQuote,isObservation:observe.isObservation});
function pack(r,f,count=f.n){
 return alter(r.serialize(r.start(f.inputs,f.saltHex)),{rawReceipts:f.rawReceipts.slice(0,count)});
}
const open=(r,f,count)=>r.save(r.reopen(pack(r,f,count)));
const check=(s,l)=>observe.inspect(observationInput(s,l));
const join=(s,o)=>compare(s,o,o.checkedAtMs,observe.isObservation);
function exported(s){
 const input=observationInput(s),o=join(s,observe.inspect(input));
 const statements=createStatements();
 statements.remember(s,o,read(input.batchRaw),{horizonRaw:input.horizonRaw,checkpointRaw:input.checkpointRaw});
 const data=statements.exportData(s,o),receipts=statements.receipts(s);
 const history={round:s.round,rawReceipts:JSON.parse(receipts).rawReceipts,reportRaw:data.report};
 const {progress}=verifyProgress(data.progress,s.inputs,history);
 return {o,receipts,...data,record:progress};
}
const file=raw=>{const b=Buffer.from(raw);return {size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}};
function replay(f,rawReceipts=f.rawReceipts){
 return verifyReceiptPrefix({plan:f.plan,round:f.round,rawReceipts});
}
function capture(s,ledger){
 const {networkRaw:getNetwork,batchRaw:getLedgerEntries,checkpointRaw:getLedgers,horizonRaw:horizon,nowMs}=observationInput(s,ledger);
 return {getNetwork,getLedgerEntries,getLedgers,horizon,nowMs};
}
function desk(f){
 const r=book(),s=open(r,f),last=f.rawReceipts.at(-1),w=wireInput(s,last),receipt=read(last);
 const after=open(r,f,f.n+1);
 const frame={step:{...f.plan.stages.at(-1),ordinal:f.n},before:capture(s,w.ledger),
  after:capture(after,receipt.ledger),nowMs:w.nowMs,estimate:w.simulationRaw,hash:receipt.txHash,
  receipt:J({jsonrpc:'2.0',id:6,result:receipt}),envelope:receipt.envelopeXdr};
 return {frame,...profile(f,frame)};
}

for(const [path,order] of Object.entries(routes)){
 test(path+' closes each funded prefix with only actual receipts, masks, row credits and sponsor residual',async()=>{
  const branch=scenario();
  for(let n=2;n<=2+order.length;n++){
   const f=sample(path,n,{},branch),r=book(),s=open(r,f);
   const {plan:p}=s,late=n<p.stages.length-1,o=join(s,check(s,3201));
   const paid=path==='approve'?[0,4,4,4,7][n-2]:[0,4,6,6,6,path==='reject-all'?7:8,9][n-2];
   const refund=String((9-paid)*1000000);
   a.equal(o.remainingStroops,refund);
   const decision=n>=(path==='approve'?5:6)?(path==='approve'?'Approved':'Rejected'):'Expired';
   a.equal(canEnd(p,n),late);
   if(late){
    a.throws(()=>available(s,o),/REVIEW_ENDED/);
    a.throws(()=>r.reviewClose(s,check(s,3200),o.checkedAtMs),/WAIT_FOR_CLAIM_END/);
   }
   const chosen=late?r.reviewClose(s,o,o.checkedAtMs):s,step=currentStep(chosen);
   a.equal(step.method,'close');a.equal(step.ordinal,n);
   a.deepEqual(step.allowed,{after:3200,through:null});
   a.deepEqual(step.argumentList,[]);
   a.equal(step.amountStroops,refund);
   a.equal(step.destination,refund==='0'?null:p.policy.sponsor);
   a.equal(available(chosen,o).id,p.policy.reviewers[0]);
   a.equal(expectedRole(chosen).account,p.policy.reviewers[0]);
   a.equal(chosen.plan,s.plan);
   a.equal(r.serialize(chosen),r.serialize(s));
   a.equal(r.load(f.round).deadlineClose,undefined);
   const w=wireInput(chosen,f.rawReceipts[n]),q=tx.assemble(w);
   a.equal(q.txHash,read(f.rawReceipts[n]).txHash);
   a.equal(tx.checkSigned(q,read(f.rawReceipts[n]).envelopeXdr),true);
   a.equal(checkQuote(chosen,q,tx.isQuote,w.nowMs,w.observation),q);
   a.equal(q.transferSource,refund==='0'?null:f.round);
   const pending=r.original(chosen,q,w.observation);
   a.equal(!!pending.pending.deadlineClose,late);
   const sent=r.markSent(pending);
   const restored=r.load(f.round);
   a.equal(currentStep(restored).method,'close');
   a.equal(currentStep(restored).amountStroops,refund);
   a.throws(()=>r.reviewClose(sent,o,o.checkedAtMs));
   const done=r.append(restored,f.rawReceipts[n]);
   a.equal(done.completed,n+1);a.equal(done.proof.stages.at(-1).method,'close');
   a.equal(currentStep(done),null);a.throws(()=>expectedRole(done));
   a.throws(()=>r.original(done,q,w.observation));
   a.throws(()=>r.save(r.reopen(pack(r,f))));
   a.equal(r.serialize(r.load(f.round)),r.serialize(done));
   const imported=book().reopen(r.serialize(done));
   const {o:closed,record,statement,report,receipts}=exported(imported);
   a.equal(closed.state.closed,true);
   a.equal(closed.state.tranche_expired,decision==='Expired');
   a.deepEqual(closed.state.decision,[decision]);
   a.deepEqual([closed.state.base_paid,closed.state.tranche_paid,closed.state.approvals,closed.state.rejections],
    [o.state.base_paid,o.state.tranche_paid,o.state.approvals,o.state.rejections]);
   a.equal(closed.remainingStroops,'0');a.equal(closed.nativeBalanceStroops,'0');
   a.equal(closed.state.total_refunded,refund);
   a.equal(closed.state.total_paid,String(paid*1000000));
   a.equal(record.observation.refundToSponsorStroops,refund);
   a.equal(record.observation.decision,decision);
   a.deepEqual(record.next,{status:'CLOSED_IN_FILES',step:null});
   a.equal(record.receiptCount,n+1);
   a.equal(record.reportedFeesStroops,String(1000*(n+1)));
   a.equal(record.observation.recipients.reduce((sum,row)=>sum+BigInt(row.refundAttributionStroops),0n),BigInt(refund));
   a.equal(record.receiptProvenanceVerified,false);a.equal(record.mayAdvance,false);
   a.equal(statement.match(/<article id="step-/g).length,n+1);
   if(late)a.match(statement,/Closed after the claim cutoff/);
   if(decision==='Expired')a.match(statement,/expired without two matching votes/);
   if(refund==='0')a.match(statement,/Closed with no transfer/);
   const reopened=await fromSelection({manifestRaw:imported.inputs.manifestRaw,policyFile:file(imported.inputs.artifactRaw),
    claimModes:imported.plan.claimModes,path:imported.plan.path,history:{round:f.round,report:file(report),receipts:[file(receipts)]}});
   a.equal(reopened.statement,statement);
  }
 });
}

test('a missed vote needs a separate close selection, fresh payer checks and an exact original after a lost response',async()=>{
 const f=sample('approve',4),d=desk(f),{workflow:w,records:r,test:io,frame}=d;
 await d.open(pack(r,f));
 a.deepEqual(io.log,['getNetwork','getLedgerEntries','getLedgers','horizon']);
 await a.rejects(w.access(),/REVIEW_ENDED/);
 const before=r.serialize(w.snapshot().session);
 const stage=await w.reviewClose();
 a.equal(stage.actor,f.plan.policy.reviewers[0]);
 a.equal(stage.amountStroops,'5000000');
 a.equal(io.log.length,4);
 a.equal(w.snapshot().identity,null);
 a.equal(r.serialize(w.snapshot().session),before);
 a.equal(r.load(f.round).deadlineClose,undefined);
 const s=w.snapshot().session,o=w.snapshot().observation;
 const statement=d.statements.exportData(s,o);
 a.equal(JSON.parse(statement.progress).observation.closed,false);
 a.equal(JSON.parse(statement.report).state.decision[0],'Pending');
 a.equal(await w.access(),'match');
 const q=await w.estimate('0.1');
 a.equal(q.txHash,frame.hash);
 a.equal(io.log.includes('prompt'),false);
 a.equal(r.load(f.round).pending,null);
 a.equal(await w.sign(q),frame.hash);
 a.equal(io.log.at(-1),'prompt');
 a.equal(io.log.includes('sendTransaction'),false);
 a.equal(r.load(f.round).pending.sent,false);
 io.interrupt=true;
 await a.rejects(w.send(q),/RESPONSE_LOST/);
 a.equal(io.log.filter(k=>k==='sendTransaction').length,1);
 a.equal(r.load(f.round).pending.deadlineClose,true);
 a.equal(r.load(f.round).pending.sent,true);
 const restart=profile(f,frame,{storage:d.storage}),x=restart.workflow;
 x.select(restart.records.load(f.round),true);
 for(const fn of [()=>x.reviewClose(),()=>x.access(),()=>x.estimate('0.1'),()=>x.sign(q),()=>x.send(q)])
  await a.rejects(fn,/ORIGINAL_ONLY/);
 restart.test.receipt='NOT_FOUND';a.equal(await x.lookup(),'NOT_FOUND');
 a.equal(x.snapshot().canRetire,false);
 await a.rejects(x.retire(),/ORIGINAL_ONLY/);
 restart.included();restart.test.receipt='SUCCESS';restart.test.readFailure=true;
 await a.rejects(x.lookup(),/TEST_READ/);
 a.equal(x.snapshot().outcome,'RECEIPT');
 a.equal(x.snapshot().session.completed,5);
 a.equal(r.load(f.round).proof.stages.at(-1).txHash,q.txHash);
 a.equal(currentStep(x.snapshot().session),null);
 await a.rejects(x.reviewClose(),/ORIGINAL_ONLY/);
 await a.rejects(x.access(),/ORIGINAL_ONLY/);
 restart.test.readFailure=false;
 const closed=await x.checkState();
 a.equal(closed.state.decision[0],'Expired');
 a.equal(closed.state.total_refunded,'5000000');
 const saved=restart.statements.exportData(x.snapshot().session,closed);
 a.match(saved.statement,/Closed after the claim cutoff/);
 a.equal(JSON.parse(saved.progress).receiptCount,5);
 a.equal(restart.test.log.includes('sendTransaction'),false);
});

test('stale selection, stale ledger, rejected payer, tampered quote and mismatched transaction cannot reserve a close',async()=>{
 const f=sample('reject-all',7),d=desk(f),{workflow:w,records:r,test:io}=d;
 await d.open(pack(r,f));
 const first=w.snapshot().session,seen=w.snapshot().observation;
 a.throws(()=>r.reviewClose(first,seen,seen.closedAtMs+35001),/STALE_LEDGER/);
 a.throws(()=>r.reviewClose(first,Object.freeze({...seen}),seen.checkedAtMs),/OTHER_ROUND/);
 const selected=await w.reviewClose();
 const active=w.snapshot().session,wire=wireInput(active,f.rawReceipts.at(-1));
 const q=tx.assemble(wire);
 for(const change of [{session:Object.freeze({...active})},{session:first},{ordinal:6},{ledger:3200},{sequence:'0'},
  {observation:Object.freeze({...wire.observation})},{saltHex:'2'.repeat(64)}])
  a.throws(()=>tx.prepare({...wire,...change}));
 const wrong=JSON.parse(wire.simulationRaw);
 wrong.result.results[0].xdr=B(X.ScVal.scvU64(1000000n));
 a.throws(()=>tx.assemble({...wire,simulationRaw:J(wrong)}),/RETURN_VALUE/);
 a.throws(()=>tx.assemble({...wire,feeCapStroops:'1'}),/FEE_CAP/);
 a.throws(()=>tx.assemble({...wire,feeCapStroops:'1000001'}),/CREATION_REVIEW/);
 a.equal(q.amountStroops,'2000000');
 a.equal(selected.destination,f.plan.policy.sponsor);
 a.equal(tx.isQuote(q,active),true);
 w.invalidate();a.equal(tx.isQuote(q,active),false);
 a.throws(()=>r.original(active,q,wire.observation));
 a.equal(w.snapshot().session,first);
 await a.rejects(w.reviewClose(),/STATE_REQUIRED/);
 await w.checkState();await w.reviewClose();
 const next=w.snapshot().session;
 a.equal(tx.isQuote(q,next),false);
 a.throws(()=>r.original(next,q,wire.observation));
 io.address=f.plan.policy.sponsor;
 await a.rejects(w.access(),/WALLET_ACCOUNT/);
 a.equal(w.snapshot().session.deadlineClose,undefined);
 a.equal(io.log.includes('prompt'),false);a.equal(r.load(f.round).pending,null);
});

test('non-funded, wrong round, wrong state, wrong native balance or unavailable sponsor credit stay on hold',()=>{
 const f=sample('reject-residual',5),r=book(),s=open(r,f),at=3201,o=check(s,at);
 for(const n of [-0,1,1.5,7,8,0xffffffff,'2'])a.throws(()=>closeAt(s.plan,n));
 for(const n of [0,1]){
  const other=book(),short=open(other,f,n);
  a.throws(()=>other.reviewClose(short,check(short,at),o.checkedAtMs));
 }
 const foreign=sample('reject-residual',5);
 a.throws(()=>compare(s,check(open(book(),foreign),at),o.checkedAtMs,observe.isObservation),/OTHER_ROUND/);
 a.throws(()=>compare({...s,proof:{...s.proof}},o,o.checkedAtMs,observe.isObservation),/RECEIPT_WRITES/);
 a.throws(()=>join({...s,round:foreign.round},o),/OTHER_ROUND/);
 const input=observationInput(s,at),k=keys(f.round);
 function alterEntry(which,edit){
  const batch=JSON.parse(input.batchRaw);
  for(const row of batch.result.entries){
   const value=X.LedgerEntryData.fromXDR(row.xdr,'base64');
   const key=value.type==='account'?Buffer.from(value.account.accountId.ed25519.value).toString('hex'):row.key;
   if(key===which){edit(value,row);row.xdr=B(value);return {...input,batchRaw:J(batch)}}
  }
  a.fail('fixture key missing');
 }
 const account=id=>Buffer.from(require('@stellar/stellar-sdk').StrKey.decodeEd25519PublicKey(id)).toString('hex');
 const reviewerA=account(s.plan.policy.reviewers[0]),reviewerB=account(s.plan.policy.reviewers[1]);
 const disable=v=>{v.account.thresholds=X.Thresholds.fromXDR(Buffer.from([0,0,0,0]));};
 a.throws(()=>observe.inspect(alterEntry(reviewerA,disable)),/ACTOR_THRESHOLD/);
 a.throws(()=>join(s,observe.inspect(alterEntry(reviewerA,v=>{v.account.seqNum=1n}))),/SEQUENCE_CHANGED/);
 a.equal(join(s,observe.inspect(alterEntry(reviewerB,disable))).ledger,at);
 a.throws(()=>observe.inspect(alterEntry(account(s.plan.policy.sponsor),v=>{v.account.balance=(1n<<63n)-1n})),/DESTINATION_CAPACITY/);
 a.throws(()=>observe.inspect(alterEntry(k.balance,v=>{v.contractData.val.map[0].val.i128.lo=123n})),/NATIVE_BALANCE/);
 a.throws(()=>observe.inspect(alterEntry(k.round,v=>{
  const state=v.contractData.val.instance.storage[3].val;
  state.map.find(x=>to(x.key)==='rejections').val=X.ScVal.scvU32(3);
 })),/INSTANCE_POLICY_OR_STATE/);
 a.throws(()=>observe.inspect(alterEntry(k.round,(_v,row)=>{row.liveUntilLedgerSeq--})),/CODE_AND_INSTANCE_LIFETIME/);
 const wrongLedger=observe.inspect(alterEntry(k.round,(_v,row)=>{row.lastModifiedLedgerSeq++}));
 a.throws(()=>join(s,wrongLedger),/INSTANCE_WRITE/);
 a.equal(r.load(f.round).pending,null);
});

test('unknown calls, late claim, close at the cutoff, altered expiry and post-close records cannot pass as a timeout',()=>{
 const branch=scenario(),f=sample('approve',4,{},branch);
 for(const bad of [
  sample('approve',4,{order:['base2','A']},branch),
  sample('approve',4,{order:['A','base0']},branch),
  sample('approve',4,{order:['base0','B']},branch),
  sample('approve',4,{ledgers:[1300,1400,1500,1600,3200]},branch),
  sample('approve',3,{exactWire:false,ledgers:[1300,1400,3201,3220]},branch)]){
  a.throws(()=>replay(bad),/Receipt review stopped/);
 }
 const repeated=[...f.rawReceipts,f.rawReceipts.at(-1)];
 a.throws(()=>replay(f,repeated));
 const changed=JSON.parse(f.rawReceipts.at(-1)),m=X.TransactionMeta.fromXDR(changed.result.resultMetaXdr,'base64');
 const state=m.v4.operations[0].changes[1].updated.data.contractData.val.instance.storage[3].val;
 state.map.find(x=>to(x.key)==='tranche_expired').val=X.ScVal.scvBool(false);
 changed.result.resultMetaXdr=B(m);
 a.throws(()=>replay(f,[...f.rawReceipts.slice(0,-1),J(changed)]),/STAGE_STATE/);
 const other=sample('approve',4),sameValues=other.rawReceipts.at(-1);
 a.throws(()=>replay(f,[...f.rawReceipts.slice(0,-1),sameValues]));
});

test('the same ordinal cannot lose a pending claim, switch actors or accept a different close on import',()=>{
 const branch=scenario(),f=sample('approve',5,{},branch),long=sample('approve',6,{},branch);
 const r=book(),s=open(r,f),w=wireInput(s,long.rawReceipts[5]),q=tx.assemble(w);
 const pending=r.markSent(r.original(s,q,w.observation)),fresh=check(pending,3210);
 a.throws(()=>r.reviewClose(pending,fresh,fresh.checkedAtMs),{code:'RECOVERY_UNRESOLVED'});
 a.throws(()=>r.save(r.reopen(pack(r,f,6))),{code:'RECOVERY_ORIGINAL'});
 a.equal(r.load(f.round).pending.txHash,q.txHash);
 const later=r.append(pending,long.rawReceipts[5]);
 a.equal(currentStep(later).method,'close');
 a.equal(currentStep(later).amountStroops,'2000000');
 const another=book(),base=open(another,f),o=check(base,3210);
 const selected=another.reviewClose(base,o,o.checkedAtMs);
 const intended=wireInput(selected,f.rawReceipts[5]),close=tx.assemble(intended);
 const locked=another.original(selected,close,intended.observation);
 const raw=another.serialize(locked),p=locked.pending;
 for(const change of [{deadlineClose:false},{deadlineClose:undefined},{deadlineClose:'yes'},
  {actor:f.plan.policy.sponsor},{ledger:3200},{ordinal:4},{maxLedger:p.ledger+15},{feeStroops:'1000001'}])
  a.throws(()=>another.reopen(alter(raw,{pending:{...p,...change}})));
 a.throws(()=>another.append(locked,long.rawReceipts[5]),{code:'RECOVERY_ORIGINAL'});
 const outsider=book(),imported=outsider.save(outsider.reopen(raw));
 a.throws(()=>outsider.markSent(imported));
 a.throws(()=>outsider.expireNeverSent(imported,check(imported,3400), intended.nowMs+900000));
 a.throws(()=>outsider.reviewClose(imported,o,o.checkedAtMs));
 const expiry=check(locked,3400);
 const cleared=another.expireNeverSent(locked,expiry,expiry.checkedAtMs);
 a.equal(cleared.pending,null);a.equal(cleared.deadlineClose,undefined);
 a.equal(another.load(f.round).retired[0].original.deadlineClose,true);
 a.equal(another.reviewClose(cleared,expiry,expiry.checkedAtMs).deadlineClose.amountStroops,'5000000');
});

// Tiny local document used only to exercise the existing mount/render/gesture
// path. It provides no external APIs, real browser click or extension access.
function panel(d){
 const {mount}=require('../app/round-panel.cjs');
 const doc={visibilityState:'visible',addEventListener(){},createElement:()=>new Node(),
  getElementById:id=>doc.body.all().find(x=>x.id===id)};
 class Node{
  children=[];listeners={};value='';label='';
  get textContent(){return this.label+this.children.map(x=>x.textContent).join(' ')}
  set textContent(v){this.label=String(v);this.children=[]}
  all(){return [this,...this.children.flatMap(x=>x.all())]}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(){}removeAttribute(){}
  addEventListener(k,fn){this.listeners[k]=fn}
  focus(){doc.focus=this.id}
  get isConnected(){return doc.body.all().includes(this)}
 }
 doc.body=new Node();
 const w={navigator:{locks:{request(){}},userActivation:{isActive:true}},crypto:{getRandomValues(){}},
  addEventListener(){},clearInterval(){},setInterval(){return 1}};
 w.top=w;
 for(const id of ['mode','app','message','entry','jump','stage','review','open','last','load','independent-last','path']){
  const el=new Node();el.id='rc-'+id;if(id==='path')el.value='approve';doc.body.append(el);
 }
 const find=id=>doc.getElementById('rc-'+id);
 mount({doc,w,flow:d.workflow,records:d.records,statements:d.statements,enabled:()=>true});
 async function click(id){
  const button=find(id);a.ok(button&&!button.disabled,id);
  button.listeners.click({isTrusted:true,currentTarget:button});
  await new Promise(resolve=>setImmediate(resolve));
 }
 return {doc,w,find,click};
}

test('clearing a late review removes expired instructions until a new state check',async()=>{
 const f=sample('approve',4),d=desk(f),{workflow:w,records:r,test:io}=d;
 const session=open(r,f);w.select(session,true);
 const {find,click}=panel(d);
 io.data=capture(session,3210);io.now=io.data.nowMs-1000;
 await click('check-state');
 await click('review-close');
 a.match(find('stage').textContent,/Returned so far/);
 a.match(find('stage').textContent,/Return at close/);
 await click('discard');
 a.match(find('phase').textContent,/Check the round before continuing/);
 a.doesNotMatch(find('stage').textContent,/Cast the second approval|Use Varial|Return at close/);
 a.equal(find('access'),undefined);a.equal(find('review-close'),undefined);
 a.equal(io.log.length,4);
 await click('check-state');
 a.ok(find('review-close'));a.equal(io.log.length,8);
});

test('ordinary mounted preset shows no wallet path for an expired step, then separate review, sign, send and exact close receipt',async()=>{
 const f=sample('reject-all',5),d=desk(f),{workflow:w,records:r,test:io}=d;
 const session=open(r,f);w.select(session,true);
 const {doc,find,click}=panel(d);
 for(const ledger of [2200,3200,3210]){
  io.data=capture(session,ledger);
  io.now=io.data.nowMs-1000;
  await click('check-state');
  a.equal(find('access'),undefined);
  a.equal(!!find('review-close'),ledger>3200);
  a.equal(w.snapshot().session.deadlineClose,undefined);
 }
 a.match(find('phase').textContent,/unclaimed balance/);
 a.match(find('stage').textContent,/0\.3 test XLM/);
 a.ok(find('stage').textContent.includes(f.plan.policy.sponsor));
 const prior=io.log.length;
 await click('review-close');
 a.equal(doc.focus,'rc-phase');
 a.equal(io.log.length,prior);
 a.ok(find('access'));a.equal(find('sign'),undefined);
 a.match(find('phase').textContent,/Close after the claim cutoff/);
 a.doesNotMatch(find('stage').textContent,/rejection · both bonuses claimed/i);
 await click('access');find('approve-estimate').checked=true;
 await click('quote');
 a.ok(find('sign'));a.equal(find('send'),undefined);
 find('confirm-fee').checked=true;await click('sign');
 a.equal(io.log.includes('sendTransaction'),false);
 find('confirm-send').checked=true;await click('send');
 a.equal(io.log.filter(x=>x==='sendTransaction').length,1);
 a.equal(find('review-close'),undefined);a.equal(find('access'),undefined);
 d.included();await click('lookup');
 a.match(find('phase').textContent,/6 receipts recorded/);
 a.match(find('stage').textContent,/0\.6 test XLM paid and 0\.3 test XLM returned/);
 a.equal(find('access'),undefined);a.equal(find('review-close'),undefined);
 a.ok(find('statement'));a.ok(find('state'));a.ok(find('receipts'));
 a.equal(w.snapshot().session.proof.stages.length,6);
});

test('a failed refresh clears the previous close choice without letting the ledger roll back',async()=>{
 const f=sample('approve',3),d=desk(f),{workflow:w,records:r,test:io}=d;
 await d.open(pack(r,f));
 a.equal(w.snapshot().observation.ledger,3210);
 io.readFailure=true;
 await a.rejects(w.checkState(),/TEST_READ/);
 a.equal(w.snapshot().observation,null);
 await a.rejects(w.reviewClose(),/STATE_REQUIRED/);
 await a.rejects(w.access(),/STATE_REQUIRED/);
 io.readFailure=false;
 io.data=capture(w.snapshot().session,3209);
 await a.rejects(w.checkState(),/STALE_LEDGER/);
 io.data=capture(w.snapshot().session,3210);
 await w.checkState();
 io.now+=35001;
 await a.rejects(w.reviewClose(),/STALE_LEDGER/);
 a.equal(w.snapshot().observation,null);
 a.equal(io.log.includes('prompt'),false);
 a.equal(io.log.includes('simulateTransaction'),false);
});
