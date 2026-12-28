'use strict';
// Recompute the browser download from two independently chosen files.
// No RPC, account, receipt, wallet, or verification of file origin.
const fs = require('node:fs');
const {TextDecoder} = require('node:util');
const Policy = require('./organizer-policy-artifact.cjs');
const {importedReport} = require('./policy-settlement-handoff.cjs');
function need(b) { if (!b) throw Error('Comparison does not match the independent inputs.'); }
function checkFiles(round, policyRaw, reportRaw, packetRaw) {
  need(typeof packetRaw === 'string' && Buffer.byteLength(packetRaw) <= 262144);
  const intent = Policy.parseArtifact(policyRaw);
  const chosen = importedReport(reportRaw);
  need(round === chosen.view.round);
  const canonical = packetRaw.replace(/\r\n?/g,'\n').trim();
  const packet = JSON.parse(canonical);
  need(canonical === JSON.stringify(packet) || canonical === JSON.stringify(packet,null,2));
  need(JSON.stringify(intent) === JSON.stringify(packet.intent));
  const {comparison:c} = Policy.verifyComparison(packet,chosen.view,chosen.source);
  need(c.round === round && c.observationSource === 'user-supplied-state-report' &&
       c.receiptProvenanceVerified === false && c.ledgerEntryInclusionProven === false &&
       c.paymentAuthority === false && c.reportSha256 === chosen.view.reconciliation.reportSha256);
  return Object.freeze({comparisonReproduced:true,policyStatus:c.status,round,ledger:c.ledger,
    reportSha256:c.reportSha256,packetSha256:packet.packetSha256,source:c.observationSource,
    paymentAuthority:false,currentStateVerified:false,ownershipVerified:false,receiptProvenanceVerified:false,
    ledgerEntryInclusionProven:false});
}
function readFile(p, limit) {
  const info = fs.lstatSync(p);
  need(info.isFile() && info.size > 0 && info.size <= limit);
  const bytes = fs.readFileSync(p);
  need(bytes.length === info.size);
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
if (require.main === module) {
  const [round,policy,report,comparison] = process.argv.slice(2);
  try {
    need(process.argv.length === 6);
    const result = checkFiles(round,readFile(policy,32768),readFile(report,131072),readFile(comparison,262144));
    console.log(JSON.stringify(result,null,2));
  } catch {
    console.error('Could not reproduce this comparison. Provide the expected Testnet contract address, intended policy, separate state report and exported comparison, in that order.');
    process.exitCode = 2;
  }
}
module.exports = {checkFiles};
