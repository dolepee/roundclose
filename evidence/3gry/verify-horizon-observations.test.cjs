'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {inputs,verify3gryProjection,verifyRcusdProjection,checkFresh,digest}=require('./verify-horizon-observations.cjs');
const {i,intent,g,p,r}=inputs();
test('seven exact historical envelope hashes and reviewer/transfer effects',()=>{
 const s=verify3gryProjection(i,intent,g);a.equal(s.verifiedSignedEnvelopeHashes,7);a.equal(s.verifiedSourceSignatures,7);a.equal(s.verifiedNativeTransferPairs,4);a.equal(s.verifiedApproveOperations,2);
 a.equal(s.feeTotalStroops,'11819836');a.equal(s.paymentAuthority,false);a.equal(s.ledgerEntryInclusionProven,false);a.equal(s.rawRpcResultMetaAvailable,false);
});
test('historical issued-test RCUSD 30 effect projections and capped bonus pairing',()=>{
 const s=verifyRcusdProjection(p,r);a.equal(s.verifiedEffectProjections,30);a.equal(s.verifiedIssuedTestTransferPairs,28);
 a.equal(s.clearRecipientCount,15);a.equal(s.bonusRecipients,12);a.equal(s.totalFundedUnits,'500000000');a.equal(s.totalPaidUnits,'500000000');a.equal(s.capSlot4Units,'50000000');
 a.equal(s.allBonusRecipientLabelsMatchBase,true);a.equal(s.currentStateVerified,false);a.equal(s.separateCloseProof,false);
});
function alter(v,mut){const q=structuredClone(v);mut(q);return q;}
test('fails closed on changed body, even rehashed effect or changed fee',()=>{
 for(const q of [
 alter(g,x=>{x.records[0].transaction.data.envelope_xdr='AAAA';x.records[0].transaction.dataSha256=digest(x.records[0].transaction.data);}),
 alter(g,x=>{x.records[2].effects.data[1].account=i.receipts[2].feePayer;x.records[2].effects.dataSha256=digest(x.records[2].effects.data);}),
 alter(g,x=>{x.records[6].transaction.data.fee_charged='0';x.records[6].transaction.dataSha256=digest(x.records[6].transaction.data);}),
 alter(g,x=>{x.records[3].voteOperation.url=x.records[4].voteOperation.url;}),
 alter(g,x=>{x.currentStateVerified=true;})
 ])a.throws(()=>verify3gryProjection(i,intent,q));
});
test('rejects a rehashed altered RCUSD bonus recipient or vote source label',()=>{
 const q=alter(r,x=>{const credit=x.records.find(y=>y.kind==='credit');const other=x.records.find(y=>y.kind==='fixed'&&y.slot!==credit.slot);for(const e of credit.effects.data)e.accountSha256=other.effects.data[0].accountSha256;credit.effects.dataSha256=digest(credit.effects.data);});
 a.throws(()=>verifyRcusdProjection(p,q));
 const v=alter(r,x=>{const [first,second]=x.records.filter(y=>y.kind==='vote');second.voteOperation.data[0].sourceAccountSha256=first.voteOperation.data[0].sourceAccountSha256;second.voteOperation.dataSha256=digest(second.voteOperation.data);});
 a.throws(()=>verifyRcusdProjection(p,v));
});
test('optional live transport is explicit one-pass and stops on unavailable or mismatch',async()=>{
 let calls=0;const offline=await checkFresh(g,false,{read:async()=>{calls++;throw Error('unavailable');}});a.equal(offline.status,'UNAVAILABLE');a.equal(calls,1);
 calls=0;const mismatch=await checkFresh(g,false,{read:async()=>{calls++;return {...g.records[0].transaction.data,fee_charged:'0'};}});a.equal(mismatch.status,'MISMATCH');a.equal(calls,1);
 const map=new Map(g.records.flatMap(x=>[[x.transaction.url,x.transaction.data],[x.effects.url,{_embedded:{records:x.effects.data}}],...x.voteOperation?[[x.voteOperation.url,{_embedded:{records:x.voteOperation.data}}]]:[]]));
 const matched=await checkFresh(g,false,{read:async u=>map.get(u)});a.equal(matched.status,'MATCH');a.equal(matched.completedReads,16);
});
test('3GRY evidence page preserves seven receipt links and exact dated downloadable witness',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const {assets}=require('../../app/round-3gry-build.cjs');
 const {files,html,doc}=assets();
 a.deepEqual([...html.matchAll(/href="https:\/\/horizon-testnet\.stellar\.org\/transactions\/([a-f0-9]{64})"/g)].map(x=>x[1]),doc.receipts.map(x=>x.txHash));
 const href=(n,kind)=>'https://horizon-testnet.stellar.org/transactions/'+doc.receipts[n].txHash+'/'+kind;
 for(const n of [1,2,5,6])a(html.includes(href(n,'effects')));
 for(const n of [3,4]){a(html.includes(href(n,'operations')));a(html.includes(href(n,'effects')));}
 a(html.includes('href="'+href(6,'effects')+'" class="button secondary">Sponsor refund effects (not a payment to RTIM)'));
 a(html.includes('Two of three designated reviewer accounts approved'));
 a(html.includes('no later transaction signature for this round'));
 a(html.includes('Recorded approval · 3GRY'));
 a(html.includes('does not include raw RPC result metadata'));
 a.equal(files.get('horizon-observation-20261228.json'),fs.readFileSync(path.join(__dirname,'horizon-observation-20261228.json'),'utf8'));
 a(html.includes('href="/reports/3gry/horizon-observation-20261228.json" download'));
 for(const name of Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname,'files.json'),'utf8'))))a(files.has(name));
});
