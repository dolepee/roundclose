'use strict';
// Reuse the selected public policy role, never a bearer login or previously
// verified message. Only the signed original transaction can prove its source.
const {Networks}=require('@stellar/stellar-sdk');
const {expectedRole}=require('./round-start.cjs');
const {isIndependent,selected}=require('./independent-wire.cjs');
const {currentStep}=require('./round-deadline.cjs');
const F=Object.freeze;
const required=F(['isConnected','isAllowed','requestAccess','getNetwork','getAddress','signTransaction']);
const must=(x,c)=>{if(!x)throw Error(c)};
function createWallet({provider}){
 const used=new WeakSet();
 function visit(session,guard){
  const {account,network}=expectedRole(session);
  const sdk=provider();
  must(network===Networks.TESTNET&&sdk&&required.every(k=>typeof sdk[k]==='function'),'VARIAL');
  const f=Object.fromEntries(required.map(k=>[k,sdk[k]]));
  function check(){
   guard();
   must(provider()===sdk&&required.every(k=>f[k]===sdk[k]),'PROVIDER_CHANGED');
  }
  async function call(key,...args){
   check();let result;
   try{result=await f[key].call(sdk,...args)}catch{throw Error('WALLET_CANCELLED')}
   check();
   must(result&&!result.error,'WALLET_CANCELLED');
   return result;
  }
  async function allowed(){
   must((await call('isConnected')).isConnected===true,'VARIAL');
   const value=(await call('isAllowed')).isAllowed;
   must(typeof value==='boolean','VARIAL');
   return value;
  }
  async function identity(){
   const n=await call('getNetwork');
   must(n.network==='TESTNET'&&n.networkPassphrase===network,'WALLET_NETWORK');
   must((await call('getAddress')).address===account,'WALLET_ACCOUNT');
  }
  async function verify(){
   must(await allowed(),'WALLET_PERMISSION');
   await identity();check();
  }
  return {allowed,identity,verify,call,account,network,check};
 }
 async function access(s,guard,allowRequest=false){
  const v=visit(s,guard);
  const granted=await v.allowed();
  if(!granted&&!allowRequest)return 'permission';
  if(allowRequest){
   must(!granted,'PERMISSION_CHANGED');
   const answer=await v.call('requestAccess');
   must(answer.address===v.account,'WALLET_ACCOUNT');
   await v.verify();
  }else await v.identity();
  v.check();return 'match';
 }
 async function verify(s,guard){await visit(s,guard).verify();}
 async function sign(s,q,guard,beforePrompt){
  const v=visit(s,guard);
  must(Object.isFrozen(q)&&!used.has(q)&&q.actor===v.account&&q.networkPassphrase===v.network&&
    q.txHash===s.pending?.txHash&&s.pending.sent===false&&q.round===s.round&&q.ordinal===s.completed&&
    q.policyDigest===s.plan.policyDigest&&q.reviewSha256===s.plan.reviewSha256,'SIGNED_SCOPE');
  if(isIndependent(s.plan)){
   const {binding,step}=selected(s,q.ledger);
   must(s.pending.selection===s.selection&&s.pending.actionSha256===binding.actionSha256&&
    s.pending.historySha256===binding.historySha256&&s.pending.roundIdentitySha256===binding.roundIdentitySha256&&
    s.pending.feeStroops===q.feeStroops&&s.pending.sequence===q.sequence&&q.method===step.method&&
    Object.is(q.index,step.index)&&q.role===step.role&&Object.entries(binding).every(([k,v])=>Object.is(q[k],v)),
    'SIGNED_SCOPE');
  }else if(s.pending.deadlineClose||q.deadlineClose){
   const step=currentStep(s);
   must(s.deadlineClose&&s.pending.deadlineClose===true&&q.deadlineClose===true&&
    q.method==='close'&&q.index===null&&q.role===step.role&&q.actor===step.actor&&
    q.destination===step.destination&&q.amountStroops===step.amountStroops&&
    q.feeStroops===s.pending.feeStroops&&q.sequence===s.pending.sequence,'SIGNED_SCOPE');
  }
  used.add(q);
  await v.verify();
  beforePrompt();
  const reply=await v.call('signTransaction',q.unsignedXdr,F({networkPassphrase:v.network,address:v.account}));
  must(reply.signerAddress===v.account&&typeof reply.signedTxXdr==='string'&&reply.signedTxXdr.length>0&&
    reply.signedTxXdr.length<=500000,'SIGNER');
  await v.verify();
  return reply.signedTxXdr;
 }
 return F({access,verify,sign});
}
module.exports=F({createWallet});
