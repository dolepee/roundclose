"""Ordinary offline /round/ file review and focus checks over loopback only.

Run on a fresh production static build with existing Playwright and Chromium.
The loopback origin intentionally does not enable Testnet or wallet controls.
"""
import argparse
import functools
import http.server
import json
import pathlib
import subprocess
import threading
from playwright.sync_api import sync_playwright, expect

parser=argparse.ArgumentParser()
parser.add_argument('--dist',type=pathlib.Path,default=pathlib.Path('cloudflare-dist'))
parser.add_argument('--chromium',required=True)
args=parser.parse_args()
dist=args.dist.resolve()
for f in ['round/index.html','round/flow.js','guide/index.html','stellar-sdk.min.js']:
    assert (dist/f).is_file(),f'Missing built asset: {f}'

# Public deterministic fixture addresses, not funded accounts or wallet keys.
manifest=subprocess.check_output(['node','--require','./qa/Loopback-Only.cjs','-e',"""
const {createHash}=require('node:crypto'),{StrKey}=require('@stellar/stellar-sdk');
const {NATIVE}=require('./app/organizer-policy-artifact.cjs');
const {buildCustomDraft,exportPracticeManifest}=require('./app/product-model.cjs');
const id=i=>StrKey.encodeEd25519PublicKey(createHash('sha256').update('Cycle 1 offline UX '+i).digest());
const d=buildCustomDraft({title:'Community prototype',asset:NATIVE,sponsor:id(0),cap:'0.7',reviewer1:id(1),reviewer2:id(2),reviewer3:id(3),now:'6400000',decision:'6402400',claim:'6403600',csv:'name,address,amount,lane\\n'+[0,1,2].map(i=>['Fixture '+i,id(i+4),['0.41','0.24','0.35'][i],i===1?'hold':'clear'].join(',')).join('\\n')});
process.stdout.write(JSON.stringify(exportPracticeManifest(d)));
"""])

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
    def end_headers(self):
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        super().end_headers()

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(dist)))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
denied,errors,checks=[],[],[]
def missing(page,button,field):
    page.locator('#rc-'+button).click()
    target=page.locator('#rc-'+field)
    expect(target).to_be_focused()
    expect(target).to_have_attribute('aria-invalid','true')
    assert 'rc-message' in target.get_attribute('aria-describedby')
def fit(page):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=args.chromium,headless=True,args=['--disable-background-networking','--disable-component-update','--disable-sync','--disable-features=MediaRouter'])
        context=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True)
        def route(r):
            if r.request.url.startswith(origin+'/'):r.continue_()
            else:
                denied.append(r.request.url)
                r.abort()
        context.route('**/*',route)
        page=context.new_page()
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(origin+'/guide/')
        expect(page.locator('main')).to_contain_text('The three-recipient Testnet guide separates Varial review and Send')
        fit(page)
        page.goto(origin+'/round/')
        expect(page.locator('#rc-app')).to_be_visible()
        expect(page.locator('.rc-scope')).to_contain_text('The first and third recipients can claim after funding')
        expect(page.locator('#rc-path-note')).to_contain_text('The third recipient can still claim through the cutoff')
        expect(page.locator('#rc-path')).to_have_value('approve')
        missing(page,'review','plan')
        page.locator('#rc-plan').set_input_files({'name':'fixture.json','mimeType':'application/json','buffer':manifest})
        missing(page,'review','first')
        page.locator('#rc-first').select_option('reviewer-a-relay')
        missing(page,'review','held')
        expect(page.locator('#rc-first')).to_have_value('reviewer-a-relay')
        page.locator('#rc-held').select_option('recipient')
        page.locator('#rc-review').click()
        expect(page.locator('#rc-phase')).to_have_text('Review the terms')
        expect(page.locator('#rc-clock')).to_be_disabled()
        missing(page,'choose','agree-plan')
        page.locator('#rc-agree-plan').check()
        page.locator('#rc-choose').click()
        expect(page.locator('#rc-phase')).to_have_text('Create the round')
        missing(page,'persist','agree-local')
        page.locator('#rc-agree-local').check()
        page.locator('#rc-persist').click()
        expect(page.locator('#rc-access')).to_be_disabled()
        with page.expect_download() as downloaded:
            page.locator('#rc-handoff').click()
        data=downloaded.value.path().read_bytes()
        handoff=json.loads(data)
        round_id=handoff['round']
        policy=handoff['policyDigest']
        assert round_id.startswith('C') and len(policy)==64
        fit(page)
        checks.append('mobile no-wallet plan review, specific validation focus, local save and exact file download')
        page.locator('#rc-back').click()
        page.locator('#rc-file').set_input_files({'name':'round.json','mimeType':'application/json','buffer':data})
        page.locator('#rc-open').click()
        missing(page,'persist','expected')
        page.locator('#rc-expected').fill(round_id)
        missing(page,'persist','digest')
        expect(page.locator('#rc-expected')).to_have_value(round_id)
        page.locator('#rc-digest').fill(policy)
        missing(page,'persist','agree-local')
        expect(page.locator('#rc-digest')).to_have_value(policy)
        page.locator('#rc-agree-local').check()
        page.locator('#rc-persist').click()
        expect(page.locator('#rc-access')).to_be_disabled()
        fit(page)
        checks.append('received round file retains confirmed address and digest across local correction')
        context.close()
        browser.close()
        assert denied==[],denied
        assert errors==[],errors
        print(json.dumps({'checks':checks,'externalApplicationRequests':denied,'pageErrors':errors},indent=2))
finally:
    server.shutdown()
    server.server_close()
