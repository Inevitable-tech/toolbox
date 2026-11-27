"""Measure deployed client with fixed, read-only API fixtures in Chromium.
Usage: python browser.py SITE PRIVATE_DIRECTORY CASES OUTPUT
"""
import json
import math
import statistics
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

site = sys.argv[1].rstrip('/')
root,cases,out = map(Path,sys.argv[2:])
catalog = json.loads((root/'catalog.json').read_text())
cases = json.loads(cases.read_text())
expected = json.loads((root/'lex.json').read_text())['lexical']['results']
ids = {r['canonicalUrl']:str(i) for i,r in enumerate(catalog)}
rows = [dict(r,id=str(i),url=r['canonicalUrl']) for i,r in enumerate(catalog)]
def route_api(route):
    path = route.request.url.split('/api/',1)[1].split('?')[0]
    data = {'session':dict(owner='fixture',user=dict(id='fixture')), 'tools':dict(tools=rows), 'feed':dict(events=[])}.get(path,{})
    route.fulfill(json=data,headers={'X-Toolbox-Account':'fixture'})
def measure(page,query,expect):
    start = time.perf_counter()
    page.locator('textarea').fill(query)
    page.wait_for_function("""(expected) => {
        const actual = Array.from(document.querySelectorAll('a[href^="/tools/"]')).slice(0,5).map(e=>e.getAttribute('href').slice(7));
        return JSON.stringify(actual) === JSON.stringify(expected);
    }""",arg=expect,timeout=4000)
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    return (time.perf_counter()-start)*1000
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome',headless=True)
    cold, warm, details = [],[],[]
    for i in range(7):
        ctx = browser.new_context(service_workers='block')
        ctx.route('**/api/**',route_api)
        page = ctx.new_page()
        start = time.perf_counter()
        page.goto(site,wait_until='domcontentloaded')
        page.locator('a[href^="/tools/"]').first.wait_for()
        q = cases[0]['query']
        measure(page,q,[ids[u] for u in expected[q]['urls'][:5]])
        cold.append((time.perf_counter()-start)*1000)
        if i==0:
            ctx.set_offline(True)
            for case in cases[1:]+cases[:1]:
                q = case['query']
                ms=measure(page,q,[ids[u] for u in expected[q]['urls'][:5]])
                warm.append(ms)
                details.append(dict(query=q,ms=ms))
            measure(page,'',[str(i) for i in range(5)])
        ctx.close()
    browser.close()
def stats(values):
    return dict(n=len(values),p50=statistics.median(values),p95=sorted(values)[math.ceil(.95*len(values))-1])
out.write_text(json.dumps(dict(cold=stats(cold),warm=stats(warm),cold_samples=cold,queries=details),ensure_ascii=False,indent=2))
