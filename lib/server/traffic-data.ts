import { parse } from "tldts";
import type { TrafficReport } from "../traffic";

const shared = new Set(
  "github.com gitlab.com bitbucket.org npmjs.com pypi.org huggingface.co notion.so notion.site medium.com substack.com youtube.com x.com twitter.com linkedin.com facebook.com instagram.com google.com apple.com microsoft.com amazon.com vercel.app netlify.app pages.dev github.io railway.app fly.dev replit.com producthunt.com linktr.ee".split(
    " ",
  ),
);
export function trafficDomain(raw: string) {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");
    const site = parse(host, { allowPrivateDomains: true });
    if (
      !["https:", "http:"].includes(url.protocol) ||
      !/^\/(?:app\/?)?$/.test(url.pathname) ||
      url.search ||
      url.port ||
      url.username ||
      url.password ||
      !site.isIcann ||
      site.isPrivate ||
      site.domain !== host ||
      shared.has(host)
    )
      return null;
    return host;
  } catch {
    return null;
  }
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}
function month(seconds: unknown) {
  if (number(seconds) === null) return null;
  const date = new Date(Number(seconds) * 1000);
  return Number.isFinite(date.getTime())
    ? date.toISOString().slice(0, 7)
    : null;
}
export function trafficReport(
  output: unknown,
  domain: string,
  sampledAt: string,
): TrafficReport | null {
  const payload = output as {
    found?: boolean;
    data?: Record<string, unknown>;
  } | null;
  const data = payload?.data;
  if (!payload?.found || !data || data.domain !== domain) return null;
  const current = sampledAt.slice(0, 7);
  const points = new Map<string, number>();
  const snapshotMonth = month(data.snapshotUtc);
  function add(date: string | null, raw: unknown) {
    const value = number(raw);
    if (date && date < current && value !== null) points.set(date, value);
  }
  add(snapshotMonth, data.monthlyVisits);
  for (const item of Array.isArray(data.visitsHistory)
    ? data.visitsHistory
    : []) {
    if (item) add(month(item.monthUtc), item.visits);
  }
  const bounce = number(data.bounceRate);
  return {
    domain,
    sampledAt,
    trend: [...points]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, value]) => ({ month, value })),
    snapshotMonth,
    duration: number(data.avgVisitDurationSeconds),
    pages: number(data.pagesPerVisit),
    bounce: bounce !== null && bounce <= 1 ? bounce : null,
  };
}
