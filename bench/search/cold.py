"""Time five fresh model processes with a cached document vector index."""
import json
from pathlib import Path
import subprocess
import sys
import time

model, cases, folder = map(Path,sys.argv[1:])
worker = """
import json,sys,numpy as np
from sentence_transformers import SentenceTransformer
model=SentenceTransformer(sys.argv[1],config_kwargs={'vision_config':None,'audio_config':None},device='mps')
docs=np.load(sys.argv[2])
query=model.encode(sys.argv[3],prompt_name='SearchQuery',normalize_embeddings=True)
np.argsort(-(docs@query))[:12]
"""
samples = []
for c in json.loads(cases.read_text())[:5]:
    start=time.perf_counter()
    subprocess.run([sys.executable,'-c',worker,str(model),str(folder/'docs.npy'),c['query']],check=True)
    samples.append(1000*(time.perf_counter()-start))
(folder/'cold.json').write_text(json.dumps(samples))
