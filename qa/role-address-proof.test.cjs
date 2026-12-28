'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const P=require('../app/organizer-policy-artifact.cjs');
const M=require('../app/role-address-proof.cjs');
const plan=require('../evidence/3gry/intended-policy.json');
const roster=[plan.policy.sponsor,...plan.policy.reviewers,...plan.policy.recipients];
const passphrase='Test SDF Network ; September 2015';
const address=roster[0];
const raw=JSON.stringify(plan,null,2);
function bind(address=roster[0],rawText=raw){
 const {artifactSha256,role,index}=P.checkRole(rawText,address);
 const selection=Object.freeze({address,artifactSha256,role,index});
 return Object.freeze({raw:rawText,selection});
}
const context=()=>({origin:'https://roundclose.dolepee.com',secure:true,visible:true,top:true,path:'/policy/',search:'',hash:'#open-plan'});
const once=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {resolve,promise}};
function fixture(){
 const x={selection:bind(),env:context(),now:1900000000000,tick:7,events:[],calls:[],ids:new Set(),providerLoads:0};
 // These doubles return no valid signatures. Nothing touches an installed wallet.
 x.impl={
  isConnected:()=>({isConnected:true}),isAllowed:()=>({isAllowed:true}),
  requestAccess:()=>({error:{code:-1}}),
  getNetwork:()=>({network:'TESTNET',networkPassphrase:passphrase}),
  getAddress:()=>({address}),signMessage:()=>({error:{code:-1}})
 };
 x.sdk=Object.freeze(Object.fromEntries(Object.keys(x.impl).map(k=>[k,(...args)=>{
  x.calls.push({k,args});return x.impl[k](...args);
 }])));
 x.check=M.createCheck({selection:()=>x.selection,environment:()=>x.env,provider:()=>{x.providerLoads++;return x.sdk},
  wall:()=>x.now,monotonic:()=>x.tick,random:()=>new Uint8Array(24).fill(190),
  notify:v=>{a.ok(Object.isFrozen(v));a.ok(['paymentAuthority','currentEligibilityVerified','currentAccountVerified','authenticatedSession','mayQuote','maySignTransaction','maySend','mayAdvance'].every(f=>v[f]===false));x.events.push(v)},
  delay:(fn,d)=>{a.equal(d,120000);x.ids.add(fn);return fn},cancelDelay:id=>{a.ok(x.ids.delete(id))}});
 x.advance=ms=>{x.now+=ms;x.tick+=ms};
 x.ended=reason=>{const e=x.events.at(-1);a.equal(e.phase,'ended');a.equal(e.reason,reason);a.equal('text' in e,false);a.equal(x.ids.size,0);a.equal(x.events.some(v=>v.phase==='checked'),false)};
 x.signed=()=>x.calls.filter(y=>y.k==='signMessage').length;
 return x;
}
test('SEP-53 published verification vector works only for its exact key, message and canonical bytes',()=>{
 // Public test case in stellar/stellar-protocol ecosystem/sep-0053.md. No private material.
 const account='GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L';
 const sig='fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==';
 const text='Hello, World!',bytes=Buffer.from(sig,'base64');
 for(const encoded of [sig,bytes,bytes.toString('hex')])a.equal(M.verifyMessage(account,text,encoded),true);
 for(const encoded of [null,'',sig+' ',sig.slice(0,-3)+'B==',bytes.slice(1),Buffer.alloc(64)])a.equal(M.verifyMessage(account,text,encoded),false);
 a.equal(M.verifyMessage(account,text+'!',sig),false);
 a.equal(M.verifyMessage(address,text,sig),false);
});
test('all seven listed roles use exact full account, digest and zero-based index',()=>{
 const labels=['Sponsor','Reviewer 1','Reviewer 2','Reviewer 3','Recipient 1','Recipient 2','Recipient 3'];
 for(const [i,account] of roster.entries()){
  const b=bind(account),r=M.scope(raw,b.selection);
  a.equal(r.account,account);a.equal(r.label,labels[i]);a.equal(r.network,passphrase);
  a.equal(r.policy,plan.artifactSha256);a.equal(r.index,[null,0,1,2,0,1,2][i]);
  for(const mod of [{index:r.index===null?0:null},{artifactSha256:'0'.repeat(64)},{role:'outsider'}])
   a.throws(()=>M.scope(raw,{...b.selection,...mod}));
 }
 a.throws(()=>M.scope(raw,bind('GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L').selection));
});
test('a valid plan outside this route stays a valid plan but cannot open a check',async()=>{
 const p=plan.policy;
 for(const candidate of [
  P.createArtifact(p,'retrospective-example'),P.createArtifact(p,'fictional-example'),
  P.createArtifact({...p,dispute:2},plan.origin),
  P.createArtifact({...p,baseline:['9223372036854775807','1','1'],recipient_cap:'9223372036854775807'},plan.origin),
  P.createArtifact({...p,baseline:['4000000','3000000'],recipients:p.recipients.slice(0,2),recipient_cap:'7000000'},plan.origin)
 ]){
  const x=fixture();x.selection=bind(address,JSON.stringify(candidate));
  a.equal(await x.check.checkAccess(),false);x.ended('PLAN');a.equal(x.providerLoads,0);
 }
});
test('provider remains untouched for foreign, framed, hidden or ambiguous page and invalid selection',async()=>{
 for(const change of [{path:'/workspace/'},{origin:'https://roundclose.dolepee.com.invalid'},{origin:'http://127.0.0.1:48721'},{hash:'#other'},{search:'?query'},{visible:false},{top:false},{secure:false}]){
  const x=fixture();Object.assign(x.env,change);
  a.equal(await x.check.checkAccess(),false);x.ended('CONTEXT');a.equal(x.providerLoads,0);
 }
 for(const bad of [null,{...bind()},Object.freeze({raw,selection:{...bind().selection}})]){
  const x=fixture();x.selection=bad;a.equal(await x.check.checkAccess(),false);x.ended('CHANGED');a.equal(x.providerLoads,0);
 }
});
test('missing wallet or site access, mainnet, incorrect passphrase and address stop before signing',async()=>{
 for(const [method,value,reason,n] of [
  ['isConnected',{isConnected:false},'CONNECTED',1],['isAllowed',{isAllowed:'false'},'PROVIDER',2],
  ['getNetwork',{network:'PUBLIC',networkPassphrase:passphrase},'NETWORK',3],
  ['getNetwork',{network:'TESTNET',networkPassphrase:'wrong'},'NETWORK',3],
  ['getAddress',{address:roster[1]},'ACCOUNT',4],['getAddress',{error:true},'PROVIDER',4]
 ]){
  const x=fixture();x.impl[method]=()=>value;
  a.equal(await x.check.checkAccess(),false);x.ended(reason);a.equal(x.calls.length,n);a.equal(x.signed(),0);
 }
 const x=fixture();x.sdk=null;a.equal(await x.check.checkAccess(),false);x.ended('PROVIDER');
});
test('review precedes a separate explicit message action with exact original terms and a single challenge',async()=>{
 const x=fixture();a.equal(x.providerLoads,0);
 a.equal(await x.check.confirm(),false);a.equal(await x.check.checkAccess(),true);
 a.equal(await x.check.checkAccess(),false);a.equal(x.signed(),0);
 const r=x.events.at(-1);a.equal(r.phase,'review');
 a.equal(r.expiresAt,x.now+M.maxMs);
 for(const part of [address,plan.artifactSha256,'Listed role: Sponsor','Challenge: '+'be'.repeat(24),x.env.origin,passphrase,new Date(r.expiresAt).toISOString()])a.ok(r.text.includes(part));
 a.equal(await x.check.confirm(),false);x.ended('DISMISSED');
 const c=x.calls.at(-1);a.deepEqual(c,{k:'signMessage',args:[r.text,{address,networkPassphrase:passphrase}]});
 a.deepEqual(x.events.filter(e=>e.phase==='confirming').map(e=>[e.text,e.expiresAt]),[[r.text,r.expiresAt]]);
 a.equal(x.calls.some(c=>c.k==='requestAccess'),false);
 a.equal(await x.check.confirm(),false);a.equal(x.signed(),1);
});
async function offered(){
 const x=fixture();x.impl.isAllowed=()=>({isAllowed:false});
 a.equal(await x.check.connect(),false);a.deepEqual(x.calls,[]);
 a.equal(await x.check.checkAccess(),false);
 a.deepEqual(x.calls.map(c=>c.k),['isConnected','isAllowed']);
 a.equal(x.events.at(-1).phase,'offer');a.equal(await x.check.confirm(),false);
 a.equal(await x.check.checkAccess(),false);a.equal(x.calls.length,2);
 return x;
}
test('first use stops at the choice and one connection can only reach message review',async()=>{
 const x=await offered();
 x.impl.requestAccess=()=>{x.impl.isAllowed=()=>({isAllowed:true});return {address}};
 a.equal(await x.check.connect(),true);
 a.deepEqual(x.calls.map(c=>c.k),['isConnected','isAllowed','isConnected','isAllowed','requestAccess','isConnected','isAllowed','getNetwork','getAddress']);
 a.deepEqual(x.calls[4].args,[]);
 a.equal(x.events.at(-1).phase,'review');a.ok(x.events.at(-1).text.includes(address));
 a.equal(await x.check.connect(),false);a.equal(x.signed(),0);
 x.check.invalidate();x.ended('CANCELLED');
});
test('denied, changed, malformed and wrong-network connections stop without another request or signature',async()=>{
 for(const [result,grant,change,reason] of [
  [{error:{code:-1}},false,()=>{},'ACCESS_DENIED'],
  [{address:roster[1]},true,()=>{},'ACCOUNT'],
  [{},true,()=>{},'ACCOUNT'],
  [{address},false,()=>{},'NOT_ALLOWED'],
  [{address},true,x=>x.impl.getNetwork=()=>({network:'PUBLIC',networkPassphrase:passphrase}),'NETWORK'],
  [{address},true,x=>x.impl.getAddress=()=>({address:roster[4]}),'ACCOUNT']
 ]){
  const x=await offered();
  x.impl.requestAccess=()=>{x.impl.isAllowed=()=>({isAllowed:grant});change(x);return result};
  a.equal(await x.check.connect(),false);x.ended(reason);
  a.equal(await x.check.connect(),false);a.equal(await x.check.confirm(),false);
  a.equal(x.calls.filter(c=>c.k==='requestAccess').length,1);a.equal(x.signed(),0);
 }
});
test('expired or changed offers and uninstalled extensions cannot trigger a permission request',async()=>{
 for(const [change,reason] of [
  [x=>x.advance(M.maxMs),'EXPIRED'],[x=>x.selection=bind(),'CHANGED'],
  [x=>x.env.visible=false,'CONTEXT'],[x=>x.impl.isAllowed=()=>({isAllowed:true}),'CHANGED'],
  [x=>x.impl.isConnected=()=>({isConnected:false}),'CONNECTED'],
  [x=>x.check.invalidate(),'CANCELLED']
 ]){
  const x=await offered();change(x);a.equal(await x.check.connect(),false);x.ended(reason);
  a.equal(x.calls.some(c=>c.k==='requestAccess'||c.k==='signMessage'),false);
 }
});
test('duplicate clicks and late permission responses cannot reopen a cleared or expired review',async()=>{
 for(const [change,reason] of [
  [x=>x.check.invalidate(),'CANCELLED'],[x=>x.selection=bind(roster[1]),'CHANGED'],
  [x=>x.advance(M.maxMs),'EXPIRED'],[x=>x.env.top=false,'CONTEXT']
 ]){
  const x=await offered(),ready=once(),pending=once();
  x.impl.requestAccess=()=>{ready.resolve();return pending.promise};
  const wait=x.check.connect();await ready.promise;
  a.equal(await x.check.connect(),false);a.equal(await x.check.confirm(),false);
  change(x);pending.resolve({address});a.equal(await wait,false);x.ended(reason);
  a.equal(x.calls.filter(c=>c.k==='requestAccess').length,1);a.equal(x.signed(),0);
  a.equal(x.events.some(e=>e.text),false);
 }
});
test('a new binding even with the same policy, a new provider, lost access or different address invalidates the review',async()=>{
 for(const [mutate,reason] of [
  [x=>x.selection=bind(),'CHANGED'],[x=>x.selection=bind(roster[2]),'CHANGED'],
  [x=>x.selection=null,'CHANGED'],[x=>x.env.visible=false,'CONTEXT'],
  [x=>x.sdk={...x.sdk},'PROVIDER'],[x=>x.impl.isAllowed=()=>({isAllowed:false}),'NOT_ALLOWED'],
  [x=>x.impl.getAddress=()=>({address:roster[3]}),'ACCOUNT'],
  [x=>x.impl.getNetwork=()=>({network:'PUBLIC',networkPassphrase:passphrase}),'NETWORK']
 ]){
  const x=fixture();a.equal(await x.check.checkAccess(),true);mutate(x);
  a.equal(await x.check.confirm(),false);x.ended(reason);a.equal(x.signed(),0);
 }
});
test('an untrusted error, absent signer, different signer or malformed signature cannot authenticate',async()=>{
 for(const [response,why] of [
  [()=>{throw {get message(){throw Error('untrusted detail')}}},'UNVERIFIED'],
  [()=>({signedMessage:'opaque'}),'ACCOUNT'],[()=>({signerAddress:roster[1],signedMessage:'opaque'}),'ACCOUNT'],
  [()=>({signerAddress:address,signedMessage:Buffer.alloc(64)}),'UNVERIFIED']
 ]){
  const x=fixture();x.impl.signMessage=response;
  await x.check.checkAccess();a.equal(await x.check.confirm(),false);x.ended(why);a.equal(x.signed(),1);
  a.doesNotMatch(JSON.stringify(x.events),/opaque|untrusted detail|signedMessage/);
 }
});
test('absolute and elapsed expiry, rollback and timeout invalidate the same two-minute window',async()=>{
 for(const [update,why] of [[x=>x.tick+=120000,'EXPIRED'],[x=>x.now+=120000,'EXPIRED'],[x=>x.advance(-1),'CLOCK'],[x=>x.tick-=1,'CLOCK'],[x=>[...x.ids][0](),'EXPIRED']]){
  const x=fixture();await x.check.checkAccess();x.advance(119999);
  a.equal(x.check.revalidate(),true);update(x);
  a.equal(x.check.revalidate(),false);a.equal(await x.check.confirm(),false);x.ended(why);a.equal(x.signed(),0);
 }
});
test('pending check cannot be replaced by a late callback from an earlier selection',async()=>{
 const x=fixture(),p=once();x.impl.isConnected=()=>p.promise;
 const pending=x.check.checkAccess();a.equal(await x.check.checkAccess(),false);
 x.check.invalidate('CHANGED');x.ended('CHANGED');
 x.impl.isConnected=()=>({isConnected:true});x.selection=bind();a.equal(await x.check.checkAccess(),true);
 p.resolve({isConnected:true});a.equal(await pending,false);a.equal(x.events.at(-1).phase,'review');
 a.equal(x.check.revalidate(),true);x.check.invalidate();x.ended('CANCELLED');
});
test('hide, expiry and explicit cancellation while a reply is pending cannot leave a reusable prompt',async()=>{
 for(const [update,why] of [[x=>x.env.visible=false,'CONTEXT'],[x=>x.advance(120000),'EXPIRED'],[x=>x.check.invalidate(),'CANCELLED']]){
  const x=fixture(),call=once(),arrived=once();
  x.impl.signMessage=()=>{arrived.resolve();return call.promise};
  await x.check.checkAccess();const pending=x.check.confirm();await arrived.promise;
  a.equal(await x.check.confirm(),false);update(x);call.resolve({signerAddress:address,signedMessage:Buffer.alloc(64)});
  a.equal(await pending,false);x.ended(why);a.equal(x.signed(),1);
 }
});
