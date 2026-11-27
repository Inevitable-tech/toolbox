export interface TrafficReport {
  domain: string;
  sampledAt: string;
  trend: { month: string; value: number }[];
  snapshotMonth: string | null;
  duration: number | null;
  pages: number | null;
  bounce: number | null;
}

export function trafficLabel(report?: TrafficReport | null, now = new Date()) {
  const current = now.toISOString().slice(0, 7);
  const point = report?.trend.filter((p) => p.month < current).at(-1);
  if (!point) return "暂无完整月份访问量";
  const previous = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1),
  )
    .toISOString()
    .slice(0, 7);
  return (
    point.month +
    " 预估访问 " +
    point.value.toLocaleString("zh-CN") +
    (point.month < previous ? "（数据滞后）" : "")
  );
}
