"""Usage: python report.py PRIVATE_DIRECTORY CASES OUTPUT"""
import json
import math
import statistics
import sys
from pathlib import Path

root, cases_path, dest = map(Path,sys.argv[1:])
read = lambda p: json.loads(p.read_text())
cases = read(cases_path)
lex = read(root/'lex.json')
dense = read(root/'dense.json')
jev = {x['query']:x for p in (root/'jev').glob('*.json') if (x:=read(p))}
metrics = []
def dcg(grades):
    return sum((2**g-1)/math.log2(i+2) for i,g in enumerate(grades))
for c in cases:
    q = c['query']
    known = set(c['strong'])
    partial = set(c['partial'])
    j = jev[q]
    for name in ['keyword','lexical','gemma','hybrid','jev']:
        if name in lex:
            run = lex[name]['results'][q]
            urls, ms = run['urls'], run['ms']
        else:
            d = dense['results'][q]
            urls, ms = d['urls'], d['ms']
            if name in ('hybrid','jev'):
                urls = j['pool'] if name=='hybrid' else j['urls']
                ms += lex['lexical']['results'][q]['ms']
                if name=='jev': ms += j['ms']
        pool = j['pool'] if name=='jev' else urls[:12]
        top = urls[:5]
        grades = [2 if u in known else int(u in partial) for u in top]
        ideal = sorted([2]*len(known)+[1]*len(partial),reverse=True)[:5]
        metrics.append(dict(query=q,split=c['split'],family=c['family'],method=name,
            recall12=len(known.intersection(pool))/len(known) if known else None,
            recall5=len(known.intersection(top))/len(known) if known else None,
            ndcg=dcg(grades)/dcg(ideal) if ideal else None,
            mrr=(1/(grades.index(2)+1) if 2 in grades else 0) if known else None,
            precision=sum(g==2 for g in grades)/5 if known else None,
            false_positive=bool(urls) if not known else None,
            ms=ms, first=next((u for u in top if u in known),None),
            missed5=sorted(known.difference(top)),missed12=sorted(known.difference(pool))))
def agg(rows):
    o={}
    for k in ('recall12','recall5','ndcg','mrr','precision','false_positive'):
        v=[r[k] for r in rows if r[k] is not None]
        o[k]=round(statistics.mean(v),4) if v else None
    ms=sorted(r['ms'] for r in rows)
    o.update(n=len(rows),p50_ms=round(statistics.median(ms),3),p95_ms=round(ms[math.ceil(.95*len(ms))-1],3))
    return o
summary={}
for split in ['all','holdout','blind']:
    summary[split]={m:agg([r for r in metrics if r['method']==m and (split=='all' or r['split']==split)]) for m in ['keyword','lexical','gemma','hybrid','jev']}
dest.write_text(json.dumps(dict(summary=summary,model_versions=sorted({j['model'] for j in jev.values()}),jev_usd=sum(j['microdollars'] for j in jev.values())/1e6,gemma_load_s=dense['load_s'],gemma_index_s=dense['index_s'],rows=metrics),ensure_ascii=False,indent=2)+'\n')
