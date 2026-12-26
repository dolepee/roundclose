'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{createHash}=require('node:crypto'),S=require('@stellar/stellar-sdk'),http=require('node:http');
const N=require('../app/recipient-award-notice.cjs'),B=require('../app/recipient-award-build.cjs'),O=require('../app/operator-state-reconciliation.cjs'),P=require('../app/sbr7q-packet.cjs');
const J=JSON.stringify,{packet,packetSha256}=P.buildPacket(),records=B.records(),options=(m,i)=>{const receiptLinks=B.linksFor(m.view,i,packet);return {receiptLinks,sourceObservationSha256:m.sha,recordedReceiptPacketSha256:receiptLinks.length?packetSha256:null};},notice=(m,i)=>N.buildNotice(m.view,i,options(m,i));
test('exact historical recipient #3 links early eligibility to later sponsor refund, with no current claim assertion',()=>{
 const x=notice(records[0],2),y=notice(records[1],2);a.equal(x.recipient,y.recipient);a.equal(x.round,y.round);
 a.deepEqual([x.provenance.ledger,x.observed.eligibleStroops,x.observed.refundAttributionStroops],[6440875,'1000000','0']);
 a.deepEqual([y.provenance.ledger,y.observed.eligibleStroops,y.observed.refundAttributionStroops],[6450534,'0','1000000']);
 a.equal(x.observed.paidStroops,'0');a.equal(y.observed.paidStroops,'0');a.equal(y.provenance.receiptLinks.find(r=>r.kind==='sponsor-refund').destination,y.fixedSponsor);a.notEqual(y.fixedSponsor,y.recipient);
 a.equal(x.provenance.receiptLinks.length,1);a.equal(x.provenance.receiptLinks[0].kind,'funding');a.equal(x.provenance.receiptLinks[0].destination,x.round);
 for(const n of [x,y]){a.equal(n.provenance.currentStateVerified,false);a.equal(n.provenance.ledgerEntryInclusionProven,false);a.equal(n.paymentAuthority,false);a.equal(n.asset.testOnly,true);a.equal(Object.hasOwn(n,'recipients'),false);a.equal(Object.hasOwn(n,'reviewers'),false);}
});
test('separate real timeout state must not borrow transaction proof from approval round',()=>{
 const held=notice(records[2],1);a.equal(held.observed.refundAttributionStroops,'2000000');a.equal(held.observed.eligibleStroops,'0');a.deepEqual(held.provenance.receiptLinks,[]);a.equal(held.policy.conditions.timeoutAwardStroops,'0');
 for(let i=0;i<3;i++){const n=notice(records[2],i);a.match(n.provenance.receiptScope,/state-derived only/);}
});
test('actual clear and held payout notices attach only their own receipt; no close before observed ledger',()=>{
 for(const m of records.slice(0,2))for(let i=0;i<3;i++){const n=notice(m,i);for(const e of n.provenance.receiptLinks){a.ok(e.ledger<=n.provenance.ledger);if(e.kind==='recipient-payout'){a.equal(e.destination,n.recipient);a.equal(e.amountStroops,n.observed.paidStroops);}}}
 a.deepEqual(notice(records[0],0).provenance.receiptLinks.map(x=>x.kind),['funding','recipient-payout']);a.deepEqual(notice(records[0],1).provenance.receiptLinks.map(x=>x.kind),['funding','recipient-payout']);
});
const acc=i=>S.StrKey.encodeEd25519PublicKey(Buffer.alloc(32,i)),p={...records[0].view.reconciliation.policy,sponsor:acc(9),recipients:[acc(10),acc(11),acc(12),acc(13)],reviewers:[acc(14),acc(15),acc(16)],dispute:3,baseline:['480','300','200','120'],recipient_cap:'500',decision_end:200,claim_end:300},bonuses=['20','60','40','0'];
function fixture({ledger=100,state='Pending',funded=true,closed=false,approvals=0,rejections=0,base_paid=0,tranche_paid=0,paid='0',refunded='0'}={}){
 const remaining=funded?String(1100n-BigInt(paid)-BigInt(refunded)):'0',v={...records[0].view,round:S.StrKey.encodeContract(Buffer.alloc(32,20)),ledger,state,funded,closed,paid,refunded,remaining,committedPool:'1100',nativeBalance:remaining,nativeSurplus:'0'};
 const s={funded,closed,decision:[state],approvals,rejections,base_paid,tranche_paid,total_paid:paid,total_refunded:refunded,tranche_expired:state==='Expired'};
 return {...v,reconciliation:O.buildReport(v,p,s,bonuses)};
}
test('blind four-recipient fixture: branch floors and conditional extras do not become payable before decision',()=>{
 const v=fixture({base_paid:3,paid:'780'}),ns=p.recipients.map((_,i)=>N.buildNotice(v,i));a.deepEqual(ns.map(n=>n.policy.conditions.approvedAwardStroops),['480','300','200','120']);a.deepEqual(ns.map(n=>n.policy.conditions.rejectedAwardStroops),['500','360','240','0']);a.deepEqual(ns.map(n=>n.policy.conditions.timeoutAwardStroops),['480','300','200','0']);a.deepEqual(ns.map(n=>n.observed.eligibleStroops),['0','0','200','0']);a.deepEqual(ns.map(n=>n.policy.conditions.conditionalRejectionBonusStroops),bonuses);a.match(ns[3].observed.interpretation,/Await/);
 const draft=N.buildNotice(fixture({funded:false}),0);a.equal(draft.observed.eligibleStroops,'0');a.match(draft.observed.interpretation,/Not funded/);
 a.equal(N.buildNotice(fixture({base_paid:3,paid:'780',ledger:300}),2).observed.eligibleStroops,'200');
 a.equal(N.buildNotice(fixture({base_paid:3,paid:'780',ledger:301}),2).observed.eligibleStroops,'0');
});
test('blind four-recipient close matrix reconciles payout and sponsor attribution exactly in all three branches',()=>{
 const cases=[
 [fixture({ledger:301,state:'Approved',closed:true,approvals:3,base_paid:3,tranche_paid:8,paid:'900',refunded:'200'}),['480','300','0','120'],['0','0','200','0']],
 [fixture({ledger:301,state:'Rejected',closed:true,rejections:3,base_paid:3,tranche_paid:3,paid:'860',refunded:'240'}),['500','360','0','0'],['0','0','240','0']],
 [fixture({ledger:301,state:'Expired',closed:true,base_paid:3,paid:'780',refunded:'320'}),['480','300','0','0'],['0','0','200','120']]
 ];for(const [v,expectedPaid,expectedRefund] of cases){const list=p.recipients.map((_,i)=>N.buildNotice(v,i));a.deepEqual(list.map(n=>n.observed.paidStroops),expectedPaid);a.deepEqual(list.map(n=>n.observed.refundAttributionStroops),expectedRefund);a.deepEqual(list.map(n=>n.observed.eligibleStroops),['0','0','0','0']);a.deepEqual(list.map(n=>n.observed.remainingStroops),['0','0','0','0']);}
});
test('deterministic recipient notice verification rejects ordinary amount or wrong snapshot mismatch, even after document digest recomputed',()=>{
 const m=records[1],n=notice(m,2),opts=options(m,2);N.verifyNotice(n,m.view,opts);const t=structuredClone(n);t.observed.paidStroops='1000000';const {noticeSha256,...body}=t;t.noticeSha256=createHash('sha256').update(J(body)).digest('hex');a.throws(()=>N.verifyNotice(t,m.view,opts),/NOTICE_MISMATCH/);a.throws(()=>N.verifyNotice(n,records[0].view,options(records[0],2)),/NOTICE_MISMATCH/);a.throws(()=>N.buildNotice(m.view,-1),/NOTICE_INDEX/);a.throws(()=>N.buildNotice(m.view,3),/NOTICE_INDEX/);
});
test('actual asset output has 20 stable files; individual page has only one award identity, next snapshot, accessible JSON, manual-current disclaimer',async()=>{
 const x=B.buildAwardAssets(),y=B.buildAwardAssets();a.equal(x.size,20);a.deepEqual([...x],[...y]);
 const path=B.route(records[0].view,2),later=B.route(records[1].view,2),html=x.get(path.slice(1)+'index.html'),n=notice(records[0],2);
 a.match(html,/Historical evidence, not current state/);a.match(html,/0\.1 test XLM/);a.ok(html.includes(n.recipient));a.ok(html.includes(later));a.ok(!html.includes(records[0].view.reconciliation.rows[0].recipient));a.ok(!html.includes(records[0].view.reconciliation.rows[1].recipient));a.doesNotMatch(html,/<script\b|<form\b/);a.ok(html.includes(path+'notice.json'));a.match(html,/Eligible in this observation/);a.match(html,/Fixed award destination/);
 const server=http.createServer((req,res)=>{const key=req.url.slice(1)+(req.url.endsWith('/')?'index.html':'');const body=x.get(key);if(req.method!=='GET'||body===undefined){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':key.endsWith('.json')?'application/json':key.endsWith('.css')?'text/css':'text/html'});res.end(body);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 try{const index=await fetch(origin+'/award/');a.equal(index.status,200);a.match(await index.text(),/See only your award/);const page=await fetch(origin+path);a.equal(page.status,200);a.equal(await page.text(),html);const data=await fetch(origin+path+'notice.json');a.deepEqual(await data.json(),n);const close=await fetch(origin+later);a.match(await close.text(),/Unclaimed slice attributed to sponsor refund/);}finally{await new Promise(r=>server.close(r));}
});

test('normal local product serves exact award route, linked JSON, CSS and historical-to-later path without manual chain read',async()=>{const d=await require('../app/product-readonly-release.cjs').startFixture({read:()=>{throw Error('no transport used')}});try{const path=B.route(records[0].view,2),data=await fetch(d.origin+path+'notice.json');a.equal(data.status,200);a.deepEqual(await data.json(),notice(records[0],2));const h=await fetch(d.origin+path);a.equal(h.status,200);a.match(await h.text(),/View the later recorded close/);a.equal((await fetch(d.origin+'/award/notice.css')).status,200);a.equal((await fetch(d.origin+'/award/')).status,200);a.match(await (await fetch(d.origin+'/inspect')).text(),/historical award notices/);}finally{await d.close();}});

test('generic state notice document verifier checks against the exact matching operator report without claiming external truth',()=>{const v=records[0].view,n=N.buildNotice(v,2);a.deepEqual(N.verifyAgainstReport(n,v.reconciliation),n);a.throws(()=>N.verifyAgainstReport(n,records[1].view.reconciliation),/NOTICE_MISMATCH/);a.throws(()=>N.verifyAgainstReport(notice(records[0],2),v.reconciliation),/NOTICE_MISMATCH/);});
