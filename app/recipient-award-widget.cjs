'use strict';
// Optional isolated recipient handoff for the existing generic read-only board.
// Downloads a recipient-only state notice; the operator report can separately
// be used to regenerate it. No public network actions or storage.
const N=require('./recipient-award-notice.cjs'),O=require('./operator-state-reconciliation.cjs');
function mountRecipientNotice(container,view,{historical=false,recorded=false}={}){
 const q=O.verifyReport(view.reconciliation,view),doc=container.ownerDocument,section=doc.createElement('section');
 section.className='panel proof-panel recipient-award-widget';section.setAttribute('aria-label','Recipient award notice');
 const add=(tag,text,where=section)=>{const e=doc.createElement(tag);e.textContent=text;where.append(e);return e;};
 add('h2','Create a recipient-only award notice');
 add('p','Send an individual award statement rather than the full roster. '+(historical||recorded?'Historical saved or retained observation.':'Provider-observed state at the listed ledger.')+' No current eligibility or receipt proof is asserted.');
 const lbl=add('label','Select recipient'),select=doc.createElement('select');lbl.append(select);
 for(const r of q.rows){const option=doc.createElement('option');option.value=String(r.index);option.textContent='Recipient '+(r.index+1)+' · '+r.lane+' · '+r.recipient.slice(0,7)+'…'+r.recipient.slice(-6);select.append(option);}
 const content=doc.createElement('div');section.append(content);
 const status=add('p','');status.setAttribute('role','status');status.className='subtle';
 const controls=doc.createElement('div');controls.className='actions';section.append(controls);
 const download=add('button','Download individual notice JSON',controls);download.type='button';download.className='button secondary';
 let selected;
 function render(){selected=N.buildNotice(view,Number(select.value));content.replaceChildren();const p=selected.policy,now=selected.observed;
  add('h3',now.status,content);add('p','Ledger '+selected.provenance.ledger+' · '+selected.provenance.closedAt+' · '+selected.asset.symbol+' Testnet',content);const address=add('code',selected.recipient,content);address.className='operator-address';
  const list=doc.createElement('dl');list.className='proof-stats';content.append(list);
  const pair=(k,v)=>{const div=doc.createElement('div');add('dt',k,div);add('dd',v,div);list.append(div);};
  for(const [k,v] of [['Original policy amount',p.baselineStroops],['Paid at observation',now.paidStroops],['Eligible at observation',now.eligibleStroops],['Sponsor refund attribution',now.refundAttributionStroops],['Conditional rejection bonus',p.conditions.conditionalRejectionBonusStroops]])pair(k,N.fmt(v));
  add('p','Approval '+N.fmt(p.conditions.approvedAwardStroops)+' · Rejection '+N.fmt(p.conditions.rejectedAwardStroops)+' · Timeout '+N.fmt(p.conditions.timeoutAwardStroops)+'. Alternative policy amounts, not additive.',content);add('p','Decision cutoff ledger '+p.decisionCutoffLedger+'; claim cutoff ledger '+p.claimCutoffLedger+' inclusive. '+now.interpretation,content);add('p','State-derived only. No individual receipt proof. Document digest is not a signature. Offline consistency check requires the matching operator report: node app/recipient-award-build.cjs --verify-state notice.json state.json. Without that source, do not treat the file as proof.',content).className='subtle';status.textContent='';
 }
 select.addEventListener('change',render);download.addEventListener('click',e=>{if(!e.isTrusted)return;try{N.verifyNotice(selected,view);const w=doc.defaultView,url=w.URL.createObjectURL(new w.Blob([JSON.stringify(selected,null,2)+'\n'],{type:'application/json'})),a=doc.createElement('a');a.href=url;a.download='roundclose-award-'+selected.round.slice(-8)+'-'+selected.provenance.ledger+'-'+(selected.recipientIndex+1)+'.json';doc.body.append(a);a.click();a.remove();w.setTimeout(()=>w.URL.revokeObjectURL(url),1000);status.textContent='Recipient-only state notice prepared.';}catch{status.textContent='Notice export unavailable.';}});
 select.value='0';render();container.append(section);return section;
}
module.exports={mountRecipientNotice};
