import fs from "node:fs";
import { performance } from "node:perf_hooks";

const [baseline, candidate, catalog, cases, output] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(catalog));
const queries = JSON.parse(fs.readFileSync(cases));
const results = {};
for (const [name, path] of Object.entries({keyword:baseline, lexical:candidate})) {
  const start = performance.now();
  const {buildSearchIndex, searchIndexedTools} = await import(path);
  const index = buildSearchIndex(rows);
  const load_ms = performance.now() - start;
  const runs = {};
  for (const {query} of queries) {
    const start = performance.now();
    const urls = searchIndexedTools(index, query).map(row => row.canonicalUrl);
    runs[query] = {ms:performance.now()-start, urls};
  }
  results[name] = {load_ms,results:runs};
}
fs.writeFileSync(output, JSON.stringify(results));
