"""Offline-only real browser qualification of the Lane C ordinary user workflow.

Run after a fresh full npm run build:pages in an isolated pinned source copy.
Requires existing Python Playwright and Chromium. No wallet, no chain requests.
"""
import argparse
import functools
import http.server
import json
import os
import pathlib
import threading
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--dist', type=pathlib.Path, default=pathlib.Path('cloudflare-dist'))
parser.add_argument('--chromium', default=os.getenv('CHROMIUM_EXECUTABLE', '/usr/bin/chromium'))
args = parser.parse_args()
dist = args.dist.resolve()
for file in ['index.html','workspace/index.html','inspect/index.html','policy/index.html','roundclose-browser.js','stellar-sdk.min.js']:
    assert (dist / file).is_file(), f'Build the exact static product first: {file} missing'

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        if not self.path.split('?')[0].startswith('/'):
            self.send_error(404)
            return
        super().do_GET()
    def end_headers(self):
        self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        super().end_headers()

server = http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(dist)))
origin = f'http://127.0.0.1:{server.server_port}'
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
checks, denied, errors = [], [], []

def require_feedback(page, section):
    msg=page.locator(f'#{section} .feedback[role="status"]')
    expect(msg).to_be_visible()
    expect(msg).to_be_focused()
    assert page.evaluate("""selector => {
      const r=document.querySelector(selector).getBoundingClientRect();
      return r.top>=0 && r.top<window.innerHeight && r.bottom>0;
    }""", f'#{section} .feedback[role="status"]'),f'Feedback in {section} not within viewport'

def no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chromium,headless=True,args=['--disable-background-networking','--disable-component-update','--disable-sync','--disable-features=MediaRouter'])
        context = browser.new_context(viewport={'width':390,'height':844})
        def route(r):
            if r.request.url.startswith(origin+'/'):
                r.continue_()
            else:
                denied.append(r.request.url)
                r.abort()
        context.route('**/*',route)
        page = context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(origin+'/workspace/')
        expect(page.get_by_role('heading',name='Before funding a real round')).to_be_visible()
        expect(page.get_by_role('region',name='Current practice review context')).to_contain_text('Field Lab')
        page.get_by_role('button',name='Fund practice pool as sponsor').click()
        require_feedback(page,'sponsor')
        page.locator('#recipients .award-row').nth(0).get_by_role('button',name='Claim clear award',exact=False).click()
        require_feedback(page,'recipients')
        page.locator('#reviewers .review-row').nth(0).get_by_role('button',name='Reject as Reviewer A').click()
        require_feedback(page,'reviewers')
        page.locator('#reviewers .review-row').nth(1).get_by_role('button',name='Reject as Reviewer B').click()
        require_feedback(page,'reviewers')
        expect(page.locator('#reviewers')).to_contain_text('2 reject')
        page.locator('#recipients .award-row').nth(0).get_by_role('button',name='Claim bonus',exact=False).click()
        require_feedback(page,'recipients')
        no_overflow(page)
        checks.append('mobile normal fund/claim/two votes/bonus feedback focus stays with role')
        page.goto(origin+'/inspect/')
        page.locator('#recorded-approved').click()
        expect(page.locator('#history-slot')).to_contain_text('SBR7Q · Approved and closed')
        expect(page.locator('#history-slot')).to_contain_text('0.8')
        page.locator('#recorded-3gry').click()
        expect(page.locator('#history-slot')).to_contain_text('3GRY · Approved and closed')
        expect(page.locator('.record-values div').nth(1).locator('dd')).to_have_text('0.7')
        expect(page.locator('#browser-notice')).to_contain_text('No live read')
        expect(page.locator('#history-slot a[href="/evidence/3gry/#reports"]')).to_be_visible()
        no_overflow(page)
        checks.append('mobile inspector exact recorded examples and 3GRY link')
        address='GBWHC3BIMK2TJ7EXYWTBGJXHQWOW3LE4YCE4KULW4LZR5PICOLQVDJBF'
        for key,amount in [('approved','0.6 test XLM'),('3gry','0.4 test XLM')]:
            page.goto(origin+'/policy/')
            page.locator('#policy-demo-'+key).click()
            expect(page.locator('#policy-observation')).to_have_value(key)
            page.locator('#role-address').fill(address)
            page.locator('#role-check').click()
            page.locator('#policy-compare').click()
            expect(page.locator('#role-settlement')).to_contain_text(amount)
            expect(page.locator('#role-settlement')).to_contain_text('Historical state only')
            if key=='3gry':
                expect(page.locator('#role-settlement a[href="/evidence/3gry/#reports"]')).to_be_visible()
            no_overflow(page)
        checks.append('same public recipient gets exact round-specific historical amount, with no current eligibility claim')
        page.set_viewport_size({'width':1280,'height':900})
        page.goto(origin+'/workspace/')
        page.get_by_role('button',name='Fund practice pool as sponsor').click()
        page.locator('#reviewers .review-row').nth(0).get_by_role('button',name='Approve as Reviewer A').click()
        require_feedback(page,'reviewers')
        no_overflow(page)
        checks.append('desktop practice feedback focus and viewport')
        context.close()
        browser.close()
        assert denied == [],denied
        assert errors == [],errors
        print(json.dumps({'checks':checks,'externalApplicationRequests':denied,'pageErrors':errors},indent=2))
finally:
    server.shutdown()
    server.server_close()
