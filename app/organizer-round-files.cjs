'use strict';
// The receipt file is a transport envelope only. Its network, address and
// successes must still agree with the independently selected files.
const Policy=require('./organizer-policy-artifact.cjs');
const {pretty}=require('./organizer-round-progress.cjs');
const {readStatement}=require('./organizer-round-statement.cjs');
const {strictJson}=require('./public-native-round-readonly.cjs');
const {DRAFT_LIMIT}=require('./operator-model.cjs');
const {LIMIT:reportLimit}=require('./operator-state-change.cjs');
const LIMITS=Object.freeze({plan:DRAFT_LIMIT,policy:DRAFT_LIMIT,report:reportLimit,receipt:1000000,set:8000000});
const need=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{code:'FILE_SELECTION'})};
const error='Select a complete public receipt set or up to seven original receipt files in order.';
async function text(file,limit){
 need(file&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=limit,'Choose a nonempty file within the displayed size limit.');
 const bytes=await file.arrayBuffer();
 need(bytes.byteLength===file.size,'The selected file changed during reading. Choose it again.');
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
function unpack(raw,round){
 let object;
 try{object=strictJson(raw,LIMITS.set)}catch{need(false,error)}
 if(!object||!Object.hasOwn(object,'schema'))return [raw];
 need(Object.keys(object).length===4&&object.schema==='roundclose/recorded-receipt-files/v1'&&
   object.network==='Stellar Testnet',error);
 need(object.round===round,'The receipt set belongs to another contract. Check the complete contract address.');
 const r=object.rawReceipts;
 need(Array.isArray(r)&&r.length>=1&&r.length<=7&&r.every(x=>typeof x==='string'&&x.length>0&&
  x.length<=LIMITS.receipt&&Buffer.byteLength(x,'utf8')<=LIMITS.receipt),error);
 return r;
}
async function fromSelection({manifestRaw,manifestFile,policyFile,claimModes,history}){
 need((typeof manifestRaw==='string')!==!!manifestFile,'Choose a plan from your workspace or a saved plan JSON file.');
 const m=manifestFile?await text(manifestFile,LIMITS.plan):manifestRaw;
 need(Buffer.byteLength(m,'utf8')<=LIMITS.plan,'Choose a plan no larger than 32 KB.');
 let artifactRaw;
 if(policyFile)artifactRaw=await text(policyFile,LIMITS.policy);
 else{
  try{artifactRaw=pretty(Policy.fromManifest(m))}
  catch{need(false,'Choose the plan JSON from Workspace. The policy, notice or report alone is insufficient.')}
 }
 const inputs={manifestRaw:m,artifactRaw,claimModes};
 let packets=null;
 if(history!==null){
  const {round,receipts,report}=history;
  need(/^C[A-Z2-7]{55}$/.test(round),'Enter the complete contract address from an independent record.');
  need(receipts.length>=1&&receipts.length<=7,error);
  need(report,'Select a separate state-only JSON report from Inspect.');
  const reportRaw=await text(report,LIMITS.report);
  const rawReceipts=receipts.length===1?unpack(await text(receipts[0],LIMITS.set),round):
    await Promise.all(receipts.map(f=>text(f,LIMITS.receipt)));
  packets={round,rawReceipts,reportRaw};
 }
 const result=readStatement(inputs,packets);
 // Only terms, public summary and exact original plan/policy for re-export.
 // Do not return the receipt bodies, report text, native objects or file handles.
 return Object.freeze({...result,manifestRaw:m,artifactRaw,policySource:policyFile?'selected':'derived'});
}
module.exports=Object.freeze({LIMITS,fromSelection});
