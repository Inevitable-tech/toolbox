import test from "node:test";
import assert from "node:assert/strict";
import { trafficDomain, trafficReport } from "./traffic-data.ts";
import { trafficLabel } from "../traffic.ts";

// Relevant fields from the Nov 27 Hex puffin run.
const hex = {
  domain: "hex.tech",
  monthlyVisits: 782737,
  snapshotUtc: 1790812800,
  avgVisitDurationSeconds: 339.3260126833266,
  bounceRate: 0.3399386372119481,
  pagesPerVisit: 4.291013073762065,
  visitsHistory: [
    { monthUtc: 1785542400, visits: 652036 },
    { monthUtc: 1788220800, visits: 706154 },
    { monthUtc: 1790812800, visits: 782737 },
  ],
};
const now = new Date("2026-11-27T09:16:33.746Z");
const read = (data) =>
  trafficReport({ found: true, data }, "hex.tech", now.toISOString());

test("Hex complete months and measured engagement", () => {
  const report = read(hex);
  assert.deepEqual(
    report.trend.map((p) => [p.month, p.value]),
    [
      ["2026-08", 652036],
      ["2026-09", 706154],
      ["2026-10", 782737],
    ],
  );
  assert.equal(report.duration, hex.avgVisitDurationSeconds);
  assert.equal(report.pages, hex.pagesPerVisit);
  assert.equal(report.bounce, hex.bounceRate);
  assert.equal(report.snapshotMonth, "2026-10");
});
test("partial snapshot excluded even after the offline cache ages", () => {
  const partial = Date.UTC(2026, 10, 1) / 1000;
  const report = read({
    ...hex,
    snapshotUtc: partial,
    monthlyVisits: 999,
    visitsHistory: [...hex.visitsHistory, { monthUtc: partial, visits: 999 }],
  });
  assert.equal(report.trend.at(-1).month, "2026-10");
  assert.match(trafficLabel(report, new Date("2027-01-01")), /2026-10.*滞后/);
});
test("missing, zero, and mismatched domains", () => {
  assert.equal(read({ ...hex, domain: "example.com" }), null);
  assert.equal(
    trafficReport({ found: false }, "hex.tech", now.toISOString()),
    null,
  );
  const absent = read({ domain: "hex.tech", monthlyVisits: 500 });
  assert.match(trafficLabel(absent, now), /暂无/);
  assert.equal(absent.pages, null);
  const zero = read({
    ...hex,
    monthlyVisits: 0,
    visitsHistory: [],
    bounceRate: 0,
  });
  assert.match(trafficLabel(zero, now), /2026-10.* 0$/);
  assert.equal(zero.bounce, 0);
});
test("dedicated roots and app entry points are eligible", () => {
  assert.equal(trafficDomain("https://www.hex.tech/"), "hex.tech");
  assert.equal(trafficDomain("https://deepcrawl.dev/app"), "deepcrawl.dev");
  for (const url of [
    "https://github.com/owner/repo",
    "https://github.com",
    "https://x.pages.dev",
    "https://x.github.io",
    "https://example.com/product",
    "https://127.0.0.1",
    "https://internal",
    "https://docs.example.com",
    "https://foo.blogspot.com",
  ])
    assert.equal(trafficDomain(url), null, url);
});
