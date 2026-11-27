# Saved product search evaluation

Snapshot at 2026-11-27 10:12:24 UTC. The read-only query collected 355 distinct saved products across library rows. 199 had descriptions, 156 did not. It selected no owner, notes, feedback, screenshots or credentials. Keep the metadata, vectors and raw rankings outside Git. The checked-in judgments identify selected public targets only.

## Protocol

39 queries cover six intents, four exact names or domains and five absent intents. The 7 development and 25 original holdout wordings were visible when writing the lexical rules. The 7 blind queries were added after freezing those rules and before inspecting rankings. Six blind queries had positive targets. These small splits share intent families and are not independent samples of all future searches.

Strong targets receive grade 2, adjacent targets 1. Targets were selected from the snapshot before viewing rankings. There are 29 distinct named strong and 12 distinct named adjacent URLs. All 355 products compete, but the rest have no human relevance judgment and receive zero for scoring. Recall is relative to known targets. Precision and nDCG can understate quality when an unjudged product is useful. P@5 counts strong hits divided by five, including empty slots. MRR is truncated at rank five. Absent queries contribute only to false positive rate and latency. All positive metrics are query macro averages. Ten strong orchestration targets cannot all fit on one five-card page.

Baseline uses the release 04fd1d8 search implementation. The new local search adds bilingual matching for six capabilities. EmbeddingGemma uses the text encoder, official search prompt, titled documents, mean pooling and normalized 768-dimensional embeddings. Hybrid uses reciprocal rank fusion with constant 60, up to 40 from each source, exact name/domain promoted, and 12 candidates. Jev scores exactly that pool with one typed question per candidate in a single call and a 900-character product limit. Its score cutoff is 1.3 on a 0 to 2 scale. Raw vector and hybrid comparisons have no abstention threshold.

See results.json for split metrics, first strong hit and missed targets at five and twelve for every query. The Jev candidate recall column measures its input. Jev cannot restore an absent candidate. Its cost covers the 39 measured calls. A separate endpoint probe cost $0.000014. No per-query provider fee for local embeddings or lexical matching. Electricity, machine ownership and hosting costs were not metered.

## Reproduction

Use a private working directory, Node 24 or later and Python 3.12. The model run used Apple M1 Max MPS, sentence-transformers 6.3.0, transformers 5.24.1, torch 2.15.0 and NumPy 2.5.5. The workstation also had Pillow, torchvision and librosa for processor loading. Freeze the export and cases before running. A new database export can differ as product enrichment continues.

```sh
psql "$DATABASE_URL" -XAtf bench/search/export.sql > "$PRIVATE/catalog.json"
git show 04fd1d8:lib/search.ts > "$PRIVATE/baseline.ts"
node bench/search/lexical.mjs "$PRIVATE/baseline.ts" "$PWD/lib/search.ts" "$PRIVATE/catalog.json" bench/search/cases.json "$PRIVATE/lex.json"
hf download google/embeddinggemma-2 --revision f9972ac22e696a105c482202646979e33e4b5a1e --local-dir "$PRIVATE/model"
python bench/search/embed.py "$PRIVATE/model" "$PRIVATE/catalog.json" bench/search/cases.json "$PRIVATE/dense.json"
python bench/search/cold.py "$PRIVATE/model" bench/search/cases.json "$PRIVATE"
python bench/search/rerank.py "$PRIVATE" bench/search/cases.json
python bench/search/report.py "$PRIVATE" bench/search/cases.json "$PRIVATE/results.json"
python bench/search/browser.py "$SITE" "$PRIVATE" bench/search/cases.json "$PRIVATE/browser.json"
```

The reranker reads MONID_API_KEY and saves paid successes in an idempotent private cache. Check the resolved model version on every run. The observed alias jev-latest returned jev-1.14.0 on all 39 calls. Jev was benchmarked with three concurrent queries. The quality comparison uses one frozen set of answers, so provider variation is unmeasured.

Latency in results.json measures query encoding and vector scoring on an already indexed catalog, or local ranking, or the sum of those stages and the live Jev request. Hybrid timing omits the small fusion operation. Those are workstation pipeline timings. browser.py separately measures the deployed frontend through the first rendered result, using a fresh browser context for cold navigation, fixture session and catalog responses, two animation frames after verifying the first five cards, and offline warm queries. It omits live authentication and database latency. There is no asynchronous second result in the shipped lexical path.

## Release decision and verification

Shipped the offline lexical change in cf2fba4. On the three requested example queries, strong hits in the first five changed from 0/3 to 3/3 for design collections, 2/5 to 4/5 for voice transcription and 0/10 to 2/10 for agent orchestration. On six unseen positive natural-language queries both lexical methods found no strong targets. Gemma alone found a strong result in five of those six. Across all queries hybrid retrieved 80.0% of known strong targets at twelve versus 56.6% for the shipped lexical path. Jev improved first-position strong hits from 29 to 32 of 34 positive queries, but dropped both Mobbin and 404s.design outside the first five on the Chinese design query. The full Jev pipeline exceeded two seconds at median latency.

Gemma loaded in 14.31 seconds and indexed 355 documents in 14.23 seconds on the measurement run. Five separate fresh processes querying precomputed vectors took 13.87 seconds at median and 15.97 seconds at p95, including interpreter startup. Local GPU timings do not establish hosted performance. The unfiltered hybrid returned candidates for every negative query.

The deployed client passed all 39 warm query checks in offline mode plus the empty-query reset. The first five visible cards matched the frozen lexical rankings. Input to verified render was 48 ms median and 67 ms p95. Seven fresh browser contexts measured 444 ms median and 467 ms p95 from navigation to the first search result, with session and catalog supplied by fixtures. The public homepage separately returned HTTP 200 and the live JavaScript contained the new matching rules. See verification.json for sample timings. Forty unit tests, type checking and the production build passed. Source changes include the banner and Deepgram fixes through 2754f1e.
