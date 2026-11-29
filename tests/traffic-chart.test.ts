import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTrafficChartModel,
  computeNiceTrafficScale,
  formatDeltaPercent,
  formatMonthlyVisits,
  latestMonthlyVisits,
  formatVisitAxisTick,
  formatVisitCompact,
  formatVisitExact,
  trafficLabel,
  trafficMetric,
  trafficScore,
  type TrafficReport,
} from "../lib/traffic.ts";

const NOV_27_UTC = new Date("2026-11-27T10:00:00.000Z");

const REPORT_404S: TrafficReport = {
  domain: "404s.design",
  sampledAt: "2026-11-27T09:35:25.892Z",
  trend: [
    { month: "2026-08", value: 68143 },
    { month: "2026-09", value: 61157 },
    { month: "2026-10", value: 93123 },
  ],
  snapshotMonth: "2026-10",
  duration: 18.851040615684923,
  pages: 2.1291491443787303,
  bounce: 0.4665036602431933,
};

const REPORT_DAYFLOW_ZERO: TrafficReport = {
  domain: "dayflow.ai",
  sampledAt: "2026-11-27T09:35:25.892Z",
  trend: [
    { month: "2026-08", value: 0 },
    { month: "2026-09", value: 0 },
    { month: "2026-10", value: 635 },
  ],
  snapshotMonth: "2026-10",
  duration: null,
  pages: null,
  bounce: null,
};

test("404s.design production series builds faithful UTC chart model and preserves homepage label", () => {
  const model = buildTrafficChartModel(REPORT_404S, NOV_27_UTC);

  assert.equal(model.status, "series");
  assert.equal(model.completeCount, 3);
  assert.equal(model.missingCount, 0);
  assert.equal(model.isStale, false);
  assert.equal(model.hasZeroMonth, false);
  assert.equal(model.latestIndex, 2);
  assert.equal(model.latestSlot?.month, "2026-10");
  assert.equal(model.latestSlot?.value, 93123);
  assert.deepEqual(
    model.slots.map((s) => [s.month, s.value, s.missing]),
    [
      ["2026-08", 68143, false],
      ["2026-09", 61157, false],
      ["2026-10", 93123, false],
    ]
  );
  assert.deepEqual(model.segments, [[0, 1, 2]]);
  assert.equal(model.slots[0].deltaRatio, null);
  assert.ok(model.slots[1].deltaRatio !== null && model.slots[1].deltaRatio < 0);
  assert.equal(model.slots[2].previousMonth, "2026-09");
  assert.equal(formatDeltaPercent(model.slots[2].deltaRatio!), "+52.3%");
  assert.deepEqual(model.scale.ticks, [0, 25000, 50000, 75000, 100000]);
  assert.equal(formatVisitExact(93123), "93,123 次访问");
  assert.equal(trafficLabel(REPORT_404S, NOV_27_UTC), "2026-10 预估访问 93K");
  assert.equal(trafficLabel(REPORT_404S, NOV_27_UTC, { exact: true }), "2026-10 预估访问 93,123");
});

test("honest zero months stay measured at 0 baseline without dividing by zero", () => {
  const model = buildTrafficChartModel(REPORT_DAYFLOW_ZERO, NOV_27_UTC);

  assert.equal(model.status, "series");
  assert.equal(model.hasZeroMonth, true);
  assert.equal(model.missingCount, 0);
  assert.deepEqual(
    model.slots.map((s) => [s.month, s.value, s.missing, s.deltaRatio]),
    [
      ["2026-08", 0, false, null],
      ["2026-09", 0, false, null],
      ["2026-10", 635, false, null],
    ]
  );
  assert.deepEqual(model.segments, [[0, 1, 2]]);
  assert.deepEqual(model.scale.ticks, [0, 200, 400, 600, 800]);
});

test("all-zero series produces clean 0 baseline scale with no NaN", () => {
  const allZero: TrafficReport = {
    ...REPORT_DAYFLOW_ZERO,
    trend: [
      { month: "2026-08", value: 0 },
      { month: "2026-09", value: 0 },
      { month: "2026-10", value: 0 },
    ],
  };
  const model = buildTrafficChartModel(allZero, NOV_27_UTC);
  assert.equal(model.status, "series");
  assert.equal(model.scale.allZero, true);
  assert.deepEqual(model.scale.ticks, [0]);
  assert.equal(model.maxValue, 0);
  assert.equal(model.minValue, 0);
});

test("missing intermediate months stay empty gaps with split segments and no interpolation", () => {
  const gapped: TrafficReport = {
    ...REPORT_404S,
    trend: [
      { month: "2026-06", value: 50000 },
      { month: "2026-08", value: 68143 },
      { month: "2026-09", value: 61157 },
    ],
  };
  const model = buildTrafficChartModel(gapped, NOV_27_UTC);

  assert.equal(model.status, "series");
  assert.equal(model.completeCount, 3);
  assert.equal(model.missingCount, 1);
  assert.equal(model.isStale, true);
  assert.deepEqual(
    model.slots.map((s) => [s.month, s.value, s.missing]),
    [
      ["2026-06", 50000, false],
      ["2026-07", null, true],
      ["2026-08", 68143, false],
      ["2026-09", 61157, false],
    ]
  );
  // Line breaks across missing 2026-07; 2026-06 is isolated, only 2026-08..2026-09 connect
  assert.deepEqual(model.segments, [[2, 3]]);
  // No MoM delta across the missing 2026-07 gap
  assert.equal(model.slots[2].deltaRatio, null);
  assert.equal(model.slots[3].previousMonth, "2026-08");
  assert.ok(model.slots[3].deltaRatio !== null);
});

test("single-point, empty, null, and incomplete-only series are handled honestly", () => {
  const emptyNull = buildTrafficChartModel(null, NOV_27_UTC);
  assert.equal(emptyNull.status, "empty");
  assert.equal(emptyNull.slots.length, 0);
  assert.equal(emptyNull.latestSlot, null);

  const incompleteOnly = buildTrafficChartModel(
    {
      ...REPORT_404S,
      trend: [
        { month: "2026-11", value: 99999 },
        { month: "2026-12", value: 12345 },
      ],
    },
    NOV_27_UTC
  );
  assert.equal(incompleteOnly.status, "empty");
  assert.equal(incompleteOnly.completeCount, 0);

  const single = buildTrafficChartModel(
    {
      ...REPORT_404S,
      trend: [{ month: "2026-10", value: 93123 }],
    },
    NOV_27_UTC
  );
  assert.equal(single.status, "single");
  assert.equal(single.completeCount, 1);
  assert.deepEqual(single.segments, []);
  assert.equal(single.latestIndex, 0);
  assert.equal(single.isStale, false);
});

test("UTC month boundaries and stale detection stay exact at month rollover", () => {
  // 2026-11-01T00:30:00Z is still Oct 31 in US Eastern, but UTC current month is 2026-11
  const rolloverUtc = new Date("2026-11-01T00:30:00.000Z");
  const model = buildTrafficChartModel(
    {
      ...REPORT_404S,
      trend: [
        { month: "2026-10", value: 93123 },
        { month: "2026-11", value: 1200 },
      ],
    },
    rolloverUtc
  );
  assert.equal(model.currentUtcMonth, "2026-11");
  assert.equal(model.expectedLatestMonth, "2026-10");
  assert.equal(model.completeCount, 1);
  assert.equal(model.latestSlot?.month, "2026-10");
  assert.equal(model.isStale, false);

  const staleModel = buildTrafficChartModel(REPORT_404S, new Date("2027-01-01T00:00:00.000Z"));
  assert.equal(staleModel.isStale, true);
  assert.equal(staleModel.expectedLatestMonth, "2026-12");
});

test("axis tick and compact formatters handle small, medium, and tens-of-millions scales", () => {
  assert.equal(formatVisitAxisTick(0), "0");
  assert.equal(formatVisitAxisTick(600), "600");
  assert.equal(formatVisitAxisTick(25000), "2.5万");
  assert.equal(formatVisitAxisTick(50000), "5万");
  assert.equal(formatVisitAxisTick(10000000), "1,000万");
  assert.equal(formatVisitAxisTick(150000000), "1.5亿");

  assert.equal(formatVisitCompact(0), "0");
  assert.equal(formatVisitCompact(635), "635");
  assert.equal(formatVisitCompact(68143), "6.8万");
  assert.equal(formatVisitCompact(22011839), "2,201万");

  const hugeScale = computeNiceTrafficScale(22011839);
  assert.equal(hugeScale.allZero, false);
  assert.equal(hugeScale.ticks[0], 0);
  assert.ok(hugeScale.max > 22011839);
});

test("unsorted, duplicate, malformed, and wide-gap series are sanitized without inventing points", () => {
  const messy: TrafficReport = {
    ...REPORT_404S,
    trend: [
      { month: "2026-10", value: 100 },
      { month: "2022-01", value: 500 },
      { month: "bad-month", value: 999 },
      { month: "2026-10", value: 250 },
      { month: "2026-09", value: -5 },
    ],
  };
  const model = buildTrafficChartModel(messy, NOV_27_UTC);
  assert.equal(model.completeCount, 2);
  assert.equal(model.missingCount, 1);
  assert.deepEqual(
    model.slots.map((s) => [s.month, s.value, s.missing]),
    [
      ["2022-01", 500, false],
      [null, null, true],
      ["2026-10", 250, false],
    ]
  );
  assert.deepEqual(model.segments, []);
});

test("traffic sorts rank known values ahead of missing and ignore incomplete months", () => {
  const high = {...REPORT_404S, trend: [...REPORT_404S.trend, {month: "2026-11", value: 1}], pages: 7, bounce: 0};
  const low = {...REPORT_DAYFLOW_ZERO, pages: 0, bounce: 1};
  for (const sort of ["visits", "pages", "bounce"] as const) {
    const order = [null, low, high].sort((a, b) => trafficScore(b, sort, NOV_27_UTC) - trafficScore(a, sort, NOV_27_UTC));
    assert.deepEqual(order, [high, low, null]);
  }
  assert.equal(trafficScore(high, "visits", NOV_27_UTC), 93123);
  assert.equal(trafficScore({...high, snapshotMonth: "2026-11"}, "pages", NOV_27_UTC), -1);
});

test("zero-visit snapshot months do not rank as the best bounce or page depth", () => {
  const idle: TrafficReport = {
    ...REPORT_DAYFLOW_ZERO,
    trend: [{ month: "2026-09", value: 0 }, { month: "2026-10", value: 0 }],
    pages: 0,
    bounce: 0,
  };
  const measured = { ...REPORT_DAYFLOW_ZERO, pages: 1.4, bounce: 0.62 };
  assert.equal(trafficMetric(idle, "bounce", NOV_27_UTC), null);
  assert.equal(trafficMetric(idle, "pages", NOV_27_UTC), null);
  // Zero visits stay a real, rankable measurement for the visits sort.
  assert.equal(trafficMetric(idle, "visits", NOV_27_UTC), 0);
  const order = [idle, measured].sort((a, b) => trafficScore(b, "bounce", NOV_27_UTC) - trafficScore(a, "bounce", NOV_27_UTC));
  assert.deepEqual(order, [measured, idle]);
});

test("shared monthly visits formatter uses uppercase K and M and keeps zero distinct from unavailable", () => {
  assert.equal(formatMonthlyVisits(0), "0");
  assert.equal(formatMonthlyVisits(950), "950");
  assert.equal(formatMonthlyVisits(1234), "1.2K");
  assert.equal(formatMonthlyVisits(9950), "10K");
  assert.equal(formatMonthlyVisits(14320), "14K");
  assert.equal(formatMonthlyVisits(999_600), "1M");
  assert.equal(formatMonthlyVisits(2_400_000), "2.4M");
  assert.equal(formatMonthlyVisits(22_011_839), "22M");
  assert.equal(formatMonthlyVisits(1_100_000_000), "1.1b");
  assert.equal(formatMonthlyVisits(null), "—");
  assert.equal(formatMonthlyVisits(undefined), "—");
  assert.equal(formatMonthlyVisits(Number.NaN), "—");
  assert.equal(formatMonthlyVisits(-1), "—");

  assert.deepEqual(latestMonthlyVisits(REPORT_404S, NOV_27_UTC), { month: "2026-10", value: 93123, stale: false });
  assert.equal(latestMonthlyVisits(null, NOV_27_UTC), null);
  assert.equal(
    latestMonthlyVisits({ ...REPORT_404S, trend: [{ month: "2026-10", value: 0 }] }, NOV_27_UTC)?.value,
    0
  );
  assert.equal(latestMonthlyVisits(REPORT_404S, new Date("2027-01-05T00:00:00Z"))?.stale, true);
  // The current, incomplete month never counts as recent measured traffic.
  assert.equal(
    latestMonthlyVisits({ ...REPORT_404S, trend: [{ month: "2026-11", value: 5 }] }, NOV_27_UTC),
    null
  );
});
