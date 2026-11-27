import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { retryFailedMetadata } = load("./write.ts");

// Minimal tagged-template SQL double: the first query reads the job row, any
// later query is the UPDATE that makes the job due.
function fakeSql(row) {
  const updates = [];
  const sql = (strings, ...values) => {
    const text = strings.join("?");
    if (/^\s*SELECT/.test(text)) return Promise.resolve(row ? [row] : []);
    updates.push(text);
    return Promise.resolve([]);
  };
  return { sql, updates };
}

const later = new Date(Date.now() + 17 * 3600e3);

test("manual retry makes a backed-off failed metadata job due now", async () => {
  const { sql, updates } = fakeSql({ due: later, last_error: "Error: Exa HTTP 500", lease: null });
  assert.deepEqual(await retryFailedMetadata(sql, "id"), { state: "queued", retryAt: null });
  assert.equal(updates.length, 1);
  assert.match(updates[0], /SET due=now\(\)/);
  assert.doesNotMatch(updates[0], /attempts/, "attempt count is kept so later failures back off further");
});

test("manual retry honours provider rate limits, private URLs and running jobs", async () => {
  const limited = fakeSql({ due: later, last_error: "Error: Exa HTTP 429", lease: null });
  assert.deepEqual(await retryFailedMetadata(limited.sql, "id"), { state: "waiting", retryAt: later.toISOString() });
  assert.equal(limited.updates.length, 0);

  const excluded = fakeSql({ due: later, last_error: "Error: Private URL excluded from enrichment", lease: null });
  assert.equal((await retryFailedMetadata(excluded.sql, "id")).state, "excluded");
  assert.equal(excluded.updates.length, 0);

  for (const row of [null, { due: later, last_error: null, lease: null }, { due: later, last_error: "Error: x", lease: "lease" }]) {
    const fake = fakeSql(row);
    assert.equal((await retryFailedMetadata(fake.sql, "id")).state, "inactive");
    assert.equal(fake.updates.length, 0);
  }
});
