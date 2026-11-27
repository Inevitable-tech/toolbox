"""Usage: python embed.py MODEL_DIRECTORY PRIVATE_CATALOG CASES PRIVATE_OUTPUT"""
import json
import sys
import time
from pathlib import Path

start = time.perf_counter()
import numpy as np
from sentence_transformers import SentenceTransformer

model_path, catalog, cases, output = map(Path, sys.argv[1:])
model = SentenceTransformer(str(model_path), config_kwargs={"vision_config": None, "audio_config": None}, device="mps")
load_s = time.perf_counter() - start
rows = json.loads(catalog.read_text())
texts = []
for row in rows:
    body = [row.get("domain"), row.get("canonicalUrl"), row.get("tagline"), row.get("summary"), *(row.get("features") or []), *(row.get("useCases") or []), *(row.get("aliases") or [])]
    texts.append(f"title: {row['name']} | text: " + " ".join(filter(None,body)))
start = time.perf_counter()
docs = model.encode(texts, batch_size=8, normalize_embeddings=True)
index_s = time.perf_counter() - start
np.save(output.parent / "docs.npy", docs)
results = {}
for case in json.loads(cases.read_text()):
    start = time.perf_counter()
    q = model.encode(case["query"], prompt_name="SearchQuery", normalize_embeddings=True)
    scores = docs @ q
    ranks = np.argsort(-scores)
    results[case["query"]] = dict(ms=1000*(time.perf_counter()-start), urls=[rows[i]["canonicalUrl"] for i in ranks], scores=scores[ranks].tolist())
output.write_text(json.dumps(dict(load_s=load_s,index_s=index_s, results=results)))
