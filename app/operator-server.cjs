'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { blank, sample, inspectDraft, reopenDraft, DRAFT_LIMIT } = require('./operator-model.cjs');
const { OrganizerGateError }=require('./organizer-gate-error.cjs');
const { accounting } = require('./round-accounting.cjs');
const { render } = require('./view.cjs');
const { renderOrganizer } = require('./operator-view.cjs');

const LIMIT = 16_384;
const chainNames = new Set(['savedDraft','phase','assetIssuer','saltHex','deployHash','fundHash']);
const reopenNames = new Set(['savedDraft']);
const headers = {
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};
const formNames = new Set(Object.keys(sample));
function send(res, status, type, body) { res.writeHead(status, { ...headers, 'Content-Type': type }); res.end(body); }
function organizerPage(res, status, model) { send(res, status, 'text/html; charset=utf-8', renderOrganizer(model)); }
function readForm(req, names = formNames, limit = LIMIT) {
  return new Promise((ok, fail) => {
    let length = 0; const chunks = [];
    req.on('data', chunk => { length += chunk.length; if (length <= limit) chunks.push(chunk); });
    req.on('error', () => fail(new Error('Unable to read the draft.')));
    req.on('end', () => {
      if (length > limit) return fail(new Error('The draft is too large.'));
      const values = Object.create(null);
      for (const [key, value] of new URLSearchParams(Buffer.concat(chunks).toString('utf8'))) {
        if (!names.has(key) || Object.hasOwn(values, key)) return fail(new Error('Unexpected or repeated draft field.'));
        values[key] = value;
      }
      ok(values);
    });
  });
}

function createOperatorHandler({ integrated = false, executeChain } = {}) {
  return async (req, res) => {
    if (!/^127\.0\.0\.1:[1-9]\d{0,4}$/.test(req.headers.host ?? ''))
      return send(res, 421, 'text/plain; charset=utf-8', 'Use the local 127.0.0.1 operator address.');
    let url;
    try { url = new URL(req.url, 'http://' + req.headers.host); }
    catch { return send(res, 400, 'text/plain; charset=utf-8', 'Invalid path.'); }
    if (url.origin !== 'http://' + req.headers.host)
      return send(res, 400, 'text/plain; charset=utf-8', 'Invalid origin.');
    const route = url.pathname;
    if (req.method === 'GET' && route === '/') {
      res.writeHead(302, { ...headers, Location: '/organizer' }); return res.end();
    }
    if (req.method === 'GET' && ['/style.css', '/operator.css'].includes(route))
      return send(res, 200, 'text/css; charset=utf-8', fs.readFileSync(path.join(__dirname, route.slice(1))));
    if (req.method === 'GET' && route === '/organizer') {
      const mode = url.searchParams.get('example') === '1' ? 'example' : '';
      return organizerPage(res, 200, { data: mode ? sample : blank(), mode, integrated });
    }
    const chainEnabled=typeof executeChain==='function';
    if (req.method === 'POST' && ['/organizer/preview', '/organizer/reopen','/organizer/chain'].includes(route)) {
      if ((req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
          (req.headers.origin && req.headers.origin !== url.origin))
        return send(res, 403, 'text/plain; charset=utf-8', 'Use the local operator form.');
      if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
        return send(res, 415, 'text/plain; charset=utf-8', 'Submit this draft as a browser form.');
      if (route === '/organizer/chain') {
        if(!chainEnabled)return send(res,403,'text/plain; charset=utf-8','Testnet checks are not enabled in this local preview.');
        let fields,model;
        try{
          fields=await readForm(req,chainNames,DRAFT_LIMIT*3+1024);
          model=reopenDraft(fields.savedDraft);
          if(!model.preview||model.draftError)throw Error();
        }catch{return send(res,400,'text/plain; charset=utf-8','Start from a valid local worksheet draft. Nothing was sent.');}
        const {phase,assetIssuer,saltHex}=fields, deployHash=fields.deployHash||undefined, fundHash=fields.fundHash||undefined;
        try{
          const result=await executeChain({phase,assetIssuer,saltHex,deployHash,fundHash,input:JSON.parse(fields.savedDraft)});
          if(phase==='attach'){
            accounting(result);
            return send(res,200,'text/html; charset=utf-8',render(result,{verifiedAttachment:true}));
          }
          return organizerPage(res,200,{...model,integrated,chainEnabled,chainResult:result});
        }catch(e){
          // Do not emit RPC responses, request details, or secrets back into the page.
          const reason=e instanceof OrganizerGateError?e.message:'The exact Testnet evidence could not be verified. Review the current draft and receipts, then retry. Nothing was sent.';
          return organizerPage(res,422,{...model,integrated,chainEnabled,chainError:reason});
        }
      }
      if (route === '/organizer/reopen') {
        let model;
        try {
          // URL encoding can use three ASCII bytes per original byte.
          const values = await readForm(req, reopenNames, DRAFT_LIMIT * 3 + 20);
          model = reopenDraft(values.savedDraft);
        } catch {
          model = { data: blank(), draftError: 'The saved draft could not be read. Paste it again in the local form.' };
        }
        return organizerPage(res, model.preview ? 200 : model.draftError ? 400 : 422, { ...model, integrated, chainEnabled });
      }
      try {
        const model = inspectDraft(await readForm(req));
        return organizerPage(res, model.preview ? 200 : 422, { ...model, integrated, chainEnabled });
      } catch (e) {
        return send(res, 400, 'text/plain; charset=utf-8', 'Draft could not be read. Paste it again in the local form.');
      }
    }
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found. Open /organizer to plan a draft.');
  };
}
function createOperatorServer() {
  return http.createServer(createOperatorHandler());
}
if (require.main === module) {
  const port = Number(process.env.ROUND_OPERATOR_PORT || '4315');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Use a local port from 1024 to 65535.');
  createOperatorServer().listen(port, '127.0.0.1', () => console.log('RoundClose organizer: http://127.0.0.1:' + port + '/organizer'));
}
module.exports = { createOperatorServer, createOperatorHandler };
