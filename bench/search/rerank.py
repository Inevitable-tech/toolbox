"""Usage: python rerank.py PRIVATE_DIRECTORY CASES. Requires MONID_API_KEY."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import sys
import time
import urllib.request

root, cases = map(Path, sys.argv[1:])
rows = {r['canonicalUrl']: r for r in json.loads((root/'catalog.json').read_text())}
lexical = json.loads((root/'lex.json').read_text())['lexical']['results']
dense = json.loads((root/'dense.json').read_text())['results']
cache = root/'jev'
cache.mkdir(exist_ok=True)

def run(case):
    query = case['query']
    start = time.perf_counter()
    scores = {}
    for order in (lexical[query]['urls'][:40], dense[query]['urls'][:40]):
        for rank,url in enumerate(order,1):
            scores[url] = scores.get(url,0) + 1/(60+rank)
    pool = sorted(scores,key=scores.get,reverse=True)[:12]
    exact = [u for u in pool if query.lower() in (rows[u]['domain'].lower(), rows[u]['name'].lower())]
    pool = exact + [u for u in pool if u not in exact]
    docs = {}
    for i,url in enumerate(pool):
        r = rows[url]
        docs[f'p{i}'] = ' '.join(filter(None,[r['name'],url,r['summary'],*(r['features'] or []),*(r['useCases'] or [])]))[:900]
    body = dict(provider='typesafe',endpoint='/systemone',input=dict(body=dict(model='jev-latest',state=dict(query=query,products=docs),questions={k:dict(type='score',instructions=f'How well does product {k} fulfill the search query? For name queries reward exact matches.',criteria=['Unrelated or no evidence','Adjacent but incomplete','Directly fulfills the request']) for k in docs})))
    payload = json.dumps(body).encode()
    key = hashlib.sha256(payload).hexdigest()
    dest = cache/(key+'.json')
    if dest.exists():
        return
    req = urllib.request.Request('https://api.monid.ai/v1/run',data=payload, headers={'Authorization':'Bearer '+os.environ['MONID_API_KEY'],'Content-Type':'application/json','Idempotency-Key':'search-eval:'+key})
    result = json.load(urllib.request.urlopen(req,timeout=75))
    while result['status'] in ('READY','RUNNING'):
        time.sleep(.5)
        req = urllib.request.Request('https://api.monid.ai/v1/runs/'+result['runId'],headers={'Authorization':'Bearer '+os.environ['MONID_API_KEY']})
        result = json.load(urllib.request.urlopen(req,timeout=60))
    if result['status'] != 'COMPLETED':
        raise RuntimeError(result['status'])
    out = result['output']
    values = {url:out['answers'][f'p{i}']['score'] for i,url in enumerate(pool)}
    ranked = sorted((u for u in pool if values[u]>=1.3),key=values.get,reverse=True)
    dest.write_text(json.dumps(dict(query=query,pool=pool,urls=ranked,model=out['model'],microdollars=result['billing']['reportedCost']['value'],ms=(time.perf_counter()-start)*1000)))
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as workers:
    list(workers.map(run,json.loads(cases.read_text())))
