export interface TrafficReport {
  domain: string;
  sampledAt: string;
  trend: { month: string; value: number }[];
  snapshotMonth: string | null;
  duration: number | null;
  pages: number | null;
  bounce: number | null;
}

export interface TrafficChartSlot {
  /** UTC calendar month in YYYY-MM format, or synthetic gap key when span exceeds cap */
  key: string;
  /** UTC YYYY-MM label, or null for a collapsed multi-month gap marker */
  month: string | null;
  /** Short axis display label */
  axisLabel: string;
  /** Measured monthly visits, or null when the month is missing */
  value: number | null;
  /** True when this slot represents a missing UTC month with no reported value */
  missing: boolean;
  /** True for the latest complete measured UTC month */
  isLatest: boolean;
  /** Month-over-month ratio vs immediately preceding UTC month when both exist and previous > 0 */
  deltaRatio: number | null;
  /** Immediately preceding UTC month used for deltaRatio, if applicable */
  previousMonth: string | null;
}

export interface TrafficChartScale {
  max: number;
  ticks: number[];
  allZero: boolean;
}

export type TrafficChartStatus = "empty" | "single" | "series";

export interface TrafficChartModel {
  status: TrafficChartStatus;
  slots: TrafficChartSlot[];
  /** Contiguous runs of measured slot indices (only runs of length >= 2 form line segments) */
  segments: number[][];
  /** Indices of measured slots (value !== null) */
  measuredIndices: number[];
  /** Latest complete measured slot, or null when empty */
  latestSlot: TrafficChartSlot | null;
  /** Index in slots of the latest complete measured slot, or -1 */
  latestIndex: number;
  /** Count of complete measured UTC months */
  completeCount: number;
  /** Count of missing intermediate UTC month slots */
  missingCount: number;
  /** True if any measured month has value === 0 */
  hasZeroMonth: boolean;
  /** True if latest complete month is older than the previous UTC calendar month */
  isStale: boolean;
  /** Expected latest complete UTC month (previous UTC calendar month relative to now) */
  expectedLatestMonth: string;
  /** Current (incomplete) UTC month relative to now */
  currentUtcMonth: string;
  /** Minimum and maximum measured values across complete months */
  minValue: number | null;
  maxValue: number | null;
  /** 0-based nice Y-axis scale */
  scale: TrafficChartScale;
}

const UTC_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAX_CALENDAR_EXPANSION_MONTHS = 36;

export function parseUtcMonth(month: string): { year: number; month: number } | null {
  const match = UTC_MONTH_RE.exec(month);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

export function formatUtcMonth(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function utcMonthToIndex(month: string): number | null {
  const parsed = parseUtcMonth(month);
  if (!parsed) return null;
  return parsed.year * 12 + (parsed.month - 1);
}

export function indexToUtcMonth(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return formatUtcMonth(year, month);
}

export function getCurrentUtcMonth(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function getPreviousUtcMonth(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1))
    .toISOString()
    .slice(0, 7);
}

export const trafficSortLabels = {
  visits: "近一月访问量（高到低）",
  pages: "每次访问页数（多到少）",
  bounce: "跳出率（低到高）",
} as const;

export type TrafficSort = keyof typeof trafficSortLabels;

export function isTrafficSort(value: string | null): value is TrafficSort {
  return value !== null && Object.hasOwn(trafficSortLabels, value);
}

export function trafficMetric(report: TrafficReport | null | undefined, sort: TrafficSort, now = new Date()) {
  if (!report) return null;
  const current = getCurrentUtcMonth(now);
  if (sort === "visits") {
    return report.trend.filter(p => p.month < current).at(-1)?.value ?? null;
  }
  if (!report.snapshotMonth || report.snapshotMonth >= current) return null;
  // A month with zero measured visits reports placeholder engagement (0 pages,
  // 0% bounce). Ranking that as the best bounce rate would be invented data.
  const visits = report.trend.find(p => p.month === report.snapshotMonth)?.value;
  return visits === 0 ? null : report[sort];
}

// A larger score always comes first. All measured scores are nonnegative.
export function trafficScore(report: TrafficReport | null | undefined, sort: TrafficSort, now = new Date()) {
  const value = trafficMetric(report, sort, now);
  return value === null ? -1 : sort === "bounce" ? 1 - value : value;
}

/**
 * The latest complete measured UTC month, using the same semantics as the
 * visits sort. Null means unavailable; a measured 0 stays a real zero.
 */
export function latestMonthlyVisits(report?: TrafficReport | null, now = new Date()) {
  const current = getCurrentUtcMonth(now);
  const point = report?.trend.filter((p) => p.month < current).at(-1);
  if (!point || typeof point.value !== "number" || !Number.isFinite(point.value) || point.value < 0) {
    return null;
  }
  return { month: point.month, value: point.value, stale: point.month < getPreviousUtcMonth(now) };
}

/**
 * Shared compact count for recent monthly visits: 0, 950, 1.2K,
 * 14K, 2.4M, 1.1b. Unavailable or invalid input returns "—" so it never
 * reads as a measured zero.
 */
export function formatMonthlyVisits(count: number | null | undefined): string {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return "—";
  const units: Array<[string, number]> = [["", 1], ["K", 1e3], ["M", 1e6], ["b", 1e9]];
  let i = 0;
  while (i < units.length - 1 && count >= units[i + 1][1]) i++;
  for (;;) {
    const [suffix, size] = units[i];
    // One decimal below 10 of a unit (1.2K), whole numbers otherwise (14K, 950).
    // Dividing by size / 10 first keeps halves like 9,950 rounding up exactly.
    const rounded =
      i > 0 && count / size < 10 ? Math.round(count / (size / 10)) / 10 : Math.round(count / size);
    if (rounded >= 1000 && i < units.length - 1) {
      i++; // 999.6K rounds to 1M.
      continue;
    }
    return String(rounded) + suffix;
  }
}

export function trafficLabel(
  report?: TrafficReport | null,
  now = new Date(),
  { exact = false }: { exact?: boolean } = {}
) {
  const latest = latestMonthlyVisits(report, now);
  if (!latest) return "暂无完整月份访问量";
  return (
    latest.month +
    " 预估访问 " +
    (exact ? latest.value.toLocaleString("zh-CN") : formatMonthlyVisits(latest.value)) +
    (latest.stale ? "（数据滞后）" : "")
  );
}

function trimDecimalZero(value: string): string {
  return value.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}

/**
 * Compact axis tick formatter (Chinese units matching the rest of Toolbox).
 * Exact full values are always shown in readouts, tooltips, and SR tables.
 */
export function formatVisitAxisTick(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 100_000_000) {
    const billions = value / 100_000_000;
    const formatted =
      billions >= 100
        ? Math.round(billions).toLocaleString("zh-CN")
        : trimDecimalZero(billions.toFixed(billions >= 10 ? 1 : 2));
    return `${formatted}亿`;
  }
  if (value >= 10_000) {
    const wan = value / 10_000;
    const formatted =
      wan >= 100
        ? Math.round(wan).toLocaleString("zh-CN")
        : trimDecimalZero(wan.toFixed(wan >= 10 ? 1 : 2));
    return `${formatted}万`;
  }
  return Math.round(value).toLocaleString("zh-CN");
}

/**
 * Compact inline point label for small-series charts (<= 6 slots).
 */
export function formatVisitCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 100_000_000) {
    return `${trimDecimalZero((value / 100_000_000).toFixed(2))}亿`;
  }
  if (value >= 10_000) {
    const wan = value / 10_000;
    const decimals = wan >= 100 ? 0 : 1;
    const formatted =
      decimals === 0
        ? Math.round(wan).toLocaleString("zh-CN")
        : trimDecimalZero(wan.toFixed(decimals));
    return `${formatted}万`;
  }
  return Math.round(value).toLocaleString("zh-CN");
}

export function formatVisitExact(value: number): string {
  return `${Math.round(value).toLocaleString("zh-CN")} 次访问`;
}

export function formatDeltaPercent(ratio: number): string {
  const pct = ratio * 100;
  const abs = Math.abs(pct);
  const digits = abs >= 100 ? 0 : 1;
  const formatted = abs.toFixed(digits);
  if (Number(formatted) === 0) return "0.0%";
  return `${pct > 0 ? "+" : "-"}${formatted}%`;
}

/**
 * Computes a clean 0-based Y-axis scale with round steps and breathing room above maxValue.
 */
export function computeNiceTrafficScale(maxValue: number): TrafficChartScale {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 1, ticks: [0], allZero: true };
  }

  // Leave ~6% visual headroom so peak dots and labels never collide with the top frame
  const targetTop = maxValue * 1.06;
  const roughStep = targetTop / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const candidates = [1, 2, 2.5, 5, 10];
  let step = magnitude;
  for (const factor of candidates) {
    const candidate = factor * magnitude;
    if (candidate >= roughStep) {
      step = candidate;
      break;
    }
  }

  const max = Math.ceil(targetTop / step) * step;
  const steps = Math.max(1, Math.round(max / step));
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i++) {
    ticks.push(Math.round(i * step));
  }

  return { max, ticks, allZero: false };
}

/**
 * Transforms stored TrafficReport.trend into a faithful, UTC-anchored chart model.
 * - Excludes incomplete current/future UTC months (< currentUtcMonth).
 * - Preserves real zero months at baseline 0.
 * - Expands missing intermediate UTC months as explicit null gaps without interpolation.
 * - Splits line segments across missing months so lines never bridge over gaps.
 */
export function buildTrafficChartModel(
  report?: TrafficReport | null,
  now = new Date()
): TrafficChartModel {
  const currentUtcMonth = getCurrentUtcMonth(now);
  const expectedLatestMonth = getPreviousUtcMonth(now);

  const byMonth = new Map<string, number>();
  for (const raw of report?.trend ?? []) {
    if (!raw || typeof raw.month !== "string") continue;
    if (!parseUtcMonth(raw.month)) continue;
    if (raw.month >= currentUtcMonth) continue;
    if (typeof raw.value !== "number" || !Number.isFinite(raw.value) || raw.value < 0) {
      continue;
    }
    byMonth.set(raw.month, raw.value);
  }

  const ordered = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, value]) => ({ month, value }));

  if (ordered.length === 0) {
    return {
      status: "empty",
      slots: [],
      segments: [],
      measuredIndices: [],
      latestSlot: null,
      latestIndex: -1,
      completeCount: 0,
      missingCount: 0,
      hasZeroMonth: false,
      isStale: false,
      expectedLatestMonth,
      currentUtcMonth,
      minValue: null,
      maxValue: null,
      scale: { max: 1, ticks: [0], allZero: true },
    };
  }

  const latestMonth = ordered[ordered.length - 1].month;
  const firstIdx = utcMonthToIndex(ordered[0].month)!;
  const lastIdx = utcMonthToIndex(latestMonth)!;
  const calendarSpan = lastIdx - firstIdx + 1;

  const rawSlots: Array<{
    key: string;
    month: string | null;
    axisLabel: string;
    value: number | null;
    missing: boolean;
  }> = [];

  if (calendarSpan <= MAX_CALENDAR_EXPANSION_MONTHS) {
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const month = indexToUtcMonth(idx);
      const value = byMonth.has(month) ? byMonth.get(month)! : null;
      rawSlots.push({
        key: month,
        month,
        axisLabel: month,
        value,
        missing: value === null,
      });
    }
  } else {
    // Extremely wide span fallback: preserve actual points and insert explicit gap breaks
    for (let i = 0; i < ordered.length; i++) {
      const cur = ordered[i];
      if (i > 0) {
        const prevIdx = utcMonthToIndex(ordered[i - 1].month)!;
        const curIdx = utcMonthToIndex(cur.month)!;
        if (curIdx - prevIdx > 1) {
          rawSlots.push({
            key: `gap:${ordered[i - 1].month}:${cur.month}`,
            month: null,
            axisLabel: "缺失",
            value: null,
            missing: true,
          });
        }
      }
      rawSlots.push({
        key: cur.month,
        month: cur.month,
        axisLabel: cur.month,
        value: cur.value,
        missing: false,
      });
    }
  }

  const slots: TrafficChartSlot[] = rawSlots.map((slot, index) => {
    let deltaRatio: number | null = null;
    let previousMonth: string | null = null;

    if (!slot.missing && slot.value !== null && slot.month && index > 0) {
      const prev = rawSlots[index - 1];
      if (
        !prev.missing &&
        prev.value !== null &&
        prev.value > 0 &&
        prev.month &&
        utcMonthToIndex(slot.month)! - utcMonthToIndex(prev.month)! === 1
      ) {
        deltaRatio = (slot.value - prev.value) / prev.value;
        previousMonth = prev.month;
      }
    }

    return {
      ...slot,
      isLatest: !slot.missing && slot.month === latestMonth,
      deltaRatio,
      previousMonth,
    };
  });

  const segments: number[][] = [];
  const measuredIndices: number[] = [];
  let currentRun: number[] = [];

  slots.forEach((slot, idx) => {
    if (!slot.missing && slot.value !== null) {
      measuredIndices.push(idx);
      currentRun.push(idx);
    } else {
      if (currentRun.length >= 2) {
        segments.push(currentRun);
      }
      currentRun = [];
    }
  });
  if (currentRun.length >= 2) {
    segments.push(currentRun);
  }

  const latestIndex = slots.findIndex((s) => s.isLatest);
  const latestSlot = latestIndex >= 0 ? slots[latestIndex] : null;
  const missingCount = slots.filter((s) => s.missing).length;
  const values = ordered.map((p) => p.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const hasZeroMonth = values.some((v) => v === 0);
  const isStale = latestMonth < expectedLatestMonth;

  return {
    status: ordered.length === 1 ? "single" : "series",
    slots,
    segments,
    measuredIndices,
    latestSlot,
    latestIndex,
    completeCount: ordered.length,
    missingCount,
    hasZeroMonth,
    isStale,
    expectedLatestMonth,
    currentUtcMonth,
    minValue,
    maxValue,
    scale: computeNiceTrafficScale(maxValue),
  };
}
