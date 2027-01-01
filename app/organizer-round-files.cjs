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
function stepCount(path){
 if(path===undefined)return 7;
 need(path==='reject-all'||path==='reject-residual','Choose an approval or rejection sequence.');
 return path==='reject-all'?9:8;
}
const error=path=>'Select one receipt set or up to '+stepCount(path)+' original receipt files in order.';
async function text(file,limit){
 need(file&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=limit,'Choose a nonempty file within the displayed size limit.');
 const bytes=await file.arrayBuffer();
 need(bytes.byteLength===file.size,'The selected file changed during reading. Choose it again.');
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
function unpack(raw,round,{path,claimModes}){
 const message=error(path);
 let object;
 try{object=strictJson(raw,LIMITS.set)}catch{need(false,message)}
 if(!object||!Object.hasOwn(object,'schema')){
  need(Buffer.byteLength(raw,'utf8')<=LIMITS.receipt,'Each original receipt must be at most 1 MB.');
  return [raw];
 }
 need(!['roundclose/round-handoff/v3','roundclose/round-handoff/v4'].includes(object.schema),
  'Open an independent review file on Run a round. It includes its own receipt history.');
 const v2=path!==undefined;
 need(object.schema==='roundclose/recorded-receipt-files/'+(v2?'v2':'v1'),
  'Choose the same approval or rejection sequence as the receipt set.');
 need(Object.keys(object).length===(v2?6:4)&&object.network==='Stellar Testnet',message);
 need(object.round===round,'The receipt set belongs to another contract. Check the complete contract address.');
 if(v2){
  need(object.path===path,'The selected rejection sequence differs from the receipt set. Check which bonuses were claimed.');
  need(Array.isArray(object.claimModes)&&object.claimModes.length===2&&Array.isArray(claimModes)&&claimModes.length===2&&
   object.claimModes.every((mode,i)=>(mode==='recipient'||mode==='reviewer-a-relay')&&mode===claimModes[i]),
   'The claim fee payers differ from the receipt set. Check recipients 1 and 3.');
 }
 const r=object.rawReceipts;
 need(Array.isArray(r)&&r.length>=1&&r.length<=stepCount(path)&&r.every(x=>typeof x==='string'&&x.length>0&&
  x.length<=LIMITS.receipt&&Buffer.byteLength(x,'utf8')<=LIMITS.receipt),message);
 return r;
}
async function fromSelection({manifestRaw,manifestFile,policyFile,claimModes,history,path}){
 const limit=stepCount(path);
 need((typeof manifestRaw==='string')!==!!manifestFile,'Choose a plan from your workspace or a saved plan JSON file.');
 const m=manifestFile?await text(manifestFile,LIMITS.plan):manifestRaw;
 need(Buffer.byteLength(m,'utf8')<=LIMITS.plan,'Choose a plan no larger than 32 KB.');
 let artifactRaw;
 if(policyFile)artifactRaw=await text(policyFile,LIMITS.policy);
 else{
  try{artifactRaw=pretty(Policy.fromManifest(m))}
  catch{need(false,'Choose the plan JSON from Workspace. The policy, notice or report alone is insufficient.')}
 }
 const inputs={manifestRaw:m,artifactRaw,claimModes,...(path===undefined?{}:{path})};
 let packets=null;
 if(history!==null){
  const {round,receipts,report}=history;
  need(/^C[A-Z2-7]{55}$/.test(round),'Enter the complete contract address from an independent record.');
  need(Array.isArray(receipts)&&receipts.length>=1&&receipts.length<=limit,error(path));
  need(receipts.reduce((sum,file)=>sum+file?.size,0)<=LIMITS.set,'Choose receipt files totaling at most 8 MB.');
  need(report,'Select a separate state-only JSON report from Inspect.');
  const reportRaw=await text(report,LIMITS.report);
  const rawReceipts=receipts.length===1?unpack(await text(receipts[0],LIMITS.set),round,inputs):
    await Promise.all(receipts.map(f=>text(f,LIMITS.receipt)));
  packets={round,rawReceipts,reportRaw};
 }
 const result=readStatement(inputs,packets);
 // Only terms, public summary and exact original plan/policy for re-export.
 // Do not return the receipt bodies, report text, native objects or file handles.
 return Object.freeze({...result,manifestRaw:m,artifactRaw,policySource:policyFile?'selected':'derived'});
}
module.exports=Object.freeze({LIMITS,fromSelection});
