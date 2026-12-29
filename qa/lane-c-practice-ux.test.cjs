'use strict';
// Normal product regression checks on exact retained records and practice only.
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const model=require('../app/product-model.cjs'),view=require('../app/product-view.cjs');
const H=require('../app/inspection-history.cjs'),P=require('../app/organizer-policy-view.cjs');
const A=require('../app/organizer-policy-artifact.cjs'),C=require('../app/operator-state-change.cjs');
const R=require('../app/public-native-round-readonly.cjs'),I=require('../app/inspection-page.cjs');
const {createSettlementHandoff}=require('../app/policy-settlement-handoff.cjs');
const read=f=>fs.readFileSync(f,'utf8');
const sha=x=>createHash('sha256').update(x).digest('hex');
const previous=JSON.parse(read('evidence/sbr7q/final-state-derived.json'));
const prior=R.project({round:previous.round,batchRaw:JSON.stringify(previous.batch),horizonRaw:JSON.stringify(previous.horizon),checkpointRaw:JSON.stringify(previous.checkpoint),clock:previous.clock,includeReport:true});
const raw=read('evidence/3gry/after-close.json'),newer=C.viewFromReport(C.parseReport(raw));
const recorded={approved:prior,'3gry':newer};

test('3GRY directly replays the exact retained report, explicitly separate from SBR7Q',()=>{
 a.equal(sha(raw),'6ce73f6a66df9b40c7395043172b57b8714c1f6d9ddd9cbf4befcb7aab88ee67');
 a.equal(newer.reconciliation.reportSha256,'dbed9cdbe932a6d68e1dfa18591cbc667f2053e9fb90c61326f26478d6cd8a21');
 a.equal(H.selectRecording(recorded,newer.round),newer);
 a.equal(H.selectRecording(recorded,prior.round),prior);
 a.equal(H.selectRecording({approved:prior},newer.round),null); // older local archive does not contain 3GRY
 a.deepEqual([newer.committedPool,newer.paid,newer.refunded,newer.remaining],['9000000','7000000','2000000','0']);
 a.deepEqual([prior.committedPool,prior.paid,prior.refunded,prior.remaining],['9000000','8000000','1000000','0']);
 a.ok(newer.closed&&prior.closed&&newer.round!==prior.round);
 for(const f of ['receiptProvenanceVerified','maySign','maySend','mayAdvance'])a.equal(newer[f],false);
 const html=I.staticPage(view.shell,recorded,'');
 a.match(html,/SBR7Q approval/);a.match(html,/3GRY approval/);a.match(html,/ITOT timeout/);
 const detail=H.history(recorded,newer.round,{staticPages:true});
 a.match(detail,/3GRY · Approved and closed/);a.match(detail,/0\.4.*0\.3.*0\.2/);
 a.match(detail,/state only, not receipt proof or a current read/);
 a.match(detail,/href="\/evidence\/3gry\/#reports"/);a.match(detail,/href="\/evidence\/3gry\/#transactions"/);
});

test('role comparison on each explicitly selected retained policy returns that round’s own amount',()=>{
 const desk=createSettlementHandoff(recorded);
 for(const [key,v,pay] of [['approved',prior,'6000000'],['3gry',newer,'4000000']]){
  const policy=A.createArtifact(v.reconciliation.policy,'retrospective-example');
  const packet=A.exportComparison(policy,v,'retained-provider-observation');
  const result=desk.review({artifactRaw:JSON.stringify(policy),packetRaw:JSON.stringify(packet),
   observationKey:key,selection:{artifactSha256:policy.artifactSha256,role:'recipient',index:0,address:policy.policy.recipients[0]}});
  a.equal(result.status,'POLICY_MATCH_FUNDED_OBSERVED');
  a.equal(result.observation.round,v.round);a.equal(result.settlement.notice.observed.paidStroops,pay);
  a.equal(result.limits.liveStateVerified,false);a.equal(result.limits.paymentAuthority,false);
  if(key==='3gry')a.equal(result.settlement.recordedNoticePath,null);
  else a.match(result.settlement.recordedNoticePath,/\/award\/.*\/1\/$/);
 }
 const html=P.page(view.shell);
 a.match(html,/Recorded approval · SBR7Q/);a.match(html,/Recorded approval · 3GRY/);
 a.match(html,/Recorded approval · SBWD/);
 a.match(html,/JDBS shows rejection and SBWD shows approval on the public site/);
 a.match(html,/SBR7Q and 3GRY are separate historical rounds/);
 a.notEqual(prior.round,newer.round);
 a.deepEqual([prior.reconciliation.rows[0].paidStroops,newer.reconciliation.rows[0].paidStroops],['6000000','4000000']);
});

test('practice shows exact selected policy branch effects before decisions, plus organizer checklist',()=>{
 const token='browser-local-no-token',base=model.buildDraft();
 let html=view.workspace(base,token);
 for(const phrase of ['Before funding a real round','direct receiving public G address','require a memo','no issued-asset trustline','Funded rules and payees cannot be edited','RoundClose does not verify them.'])a.ok(html.includes(phrase),phrase);
 a.match(html,/<strong>Field Lab<\/strong> · 200 practice units held/);
 a.match(html,/Review through ledger <strong>110<\/strong>.*Per-recipient cap: 700 units/);
 a.match(html,/Studio North: \+100 practice units/);a.match(html,/Open Workshop: \+100 practice units/);
 const variant=model.buildCustomDraft({...base.fields,cap:'600',csv:base.fields.csv.replace('Field Lab,','Community Team,').replace(',600,clear',',450,clear').replace(',100,clear',',150,clear').replace(',200,hold',',250,hold')});
 html=view.workspace(variant,token);
 a.match(html,/<strong>Community Team<\/strong> · 250 practice units held/);
 const bonus=model.accounting(variant).bonus;
 variant.grants.forEach((g,i)=>{if(bonus[i]>0n)a.ok(html.includes(g.name+': +'+require('../app/product-evidence.cjs').format(bonus[i])+' practice units'));});
 let x=model.reduce(base,'fund');
 x=model.reduce(x,'claim-base',0);x=model.reduce(x,'reject',0);x=model.reduce(x,'reject',1);
 html=view.workspace(x,token,'Practice result');
 a.match(html,/Two rejections/);a.doesNotMatch(html,/Before funding a real round/);
 a.match(html,/Claim bonus/);
});

test('report-comparison link follows primary role workflow and contract explanation, no top-level tab added',()=>{
 const home=view.home(require('../app/product-evidence.cjs').readEvidence(),false,{staticPages:true});
 const jump=home.indexOf('Compare two saved reports');
 a.ok(jump>home.indexOf('One pool, fixed destinations'));
 a.ok(jump>home.indexOf('Start with your role'));
 a.equal((home.match(/Compare two saved reports/g)||[]).length,1);
});
