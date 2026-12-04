import { db, Fault, uuid } from "./base";
import { trafficDomain } from "./traffic-data";
import { isTrafficSort, trafficScore, type TrafficReport } from "../traffic";
export async function catalog(owner: string, id?: string) {
  const sql = db();
  const rows = await sql`SELECT p.id,p.url,p.domain,p.name,p.detail,l.prompt,p.feedback - 'observations' - 'positives' - 'negatives' AS community,
  CASE WHEN p.detail <> '{}'::jsonb OR (j.product_id IS NULL AND NOT l.funded) THEN 'ready' WHEN j.last_error IS NOT NULL AND j.lease IS NULL AND j.due > now() THEN 'failed' ELSE 'pending' END AS "enrichmentStatus",
  p.detail->'features' AS features, p.detail->'useCases' AS "useCases",
  COALESCE(NULLIF(btrim(p.detail->>'bannerUrl'), ''), '/covers/' || c.id) AS "bannerUrl", p.detail->>'description' AS description, c.captured_at AS "screenshotCapturedAt",
  l.saved_at AS "savedAt", p.last_checked AS "lastCheckedAt"
  FROM library l JOIN products p ON p.id=l.product_id LEFT JOIN website_covers c ON c.product_id=p.id LEFT JOIN jobs j ON j.product_id=p.id AND j.kind='metadata' WHERE l.owner=${owner}
  ${id ? sql`AND p.id=${uuid(id)}` : sql``} ORDER BY l.saved_at DESC,p.id`;
  return attachTraffic(rows);
}

export async function attachTraffic<T extends import("postgres").Row>(rows: T[]) {
  const sql = db();
  const eligible = rows.map(row => trafficDomain(row.url));
  const domains = [...new Set(eligible.filter((v): v is string => !!v))];
  const reports = domains.length ? await sql`SELECT DISTINCT ON (domain) domain,report FROM monthly_traffic
    WHERE domain IN ${sql(domains)} AND report IS NOT NULL ORDER BY domain,cycle DESC` : [];
  const byDomain = new Map(reports.map(row => [row.domain,row.report]));
  return rows.map((row, index) => ({ ...row, traffic: byDomain.get(eligible[index]) ?? null }));
}
export async function member(owner: string, id: string) {
  const [tool] = await catalog(owner, id);
  if (!tool) throw new Fault(404, "Tool not found");
  return tool;
}
export function notes(owner: string, id: string) {
  return db()`SELECT id,product_id AS "toolId",body,version,updated_at AS "updatedAt" FROM notes WHERE owner=${owner} AND product_id=${id} ORDER BY updated_at DESC,id`;
}
export async function feed(owner: string, params: URLSearchParams) {
  const sql = db(),
    tool = params.get("toolId"),
    kind = params.get("kind"),
    cursor = params.get("cursor");
  const sort = params.get("sort");
  const popular = sort === "popular";
  const ranked = popular || isTrafficSort(sort);
  const limit = Math.max(1, Math.min(50, Number(params.get("limit")) || 50));
  let snapshot = new Date().toISOString();
  let score = 0;
  let date = "",
    id = "";
  if (cursor) {
    try {
      const parts = JSON.parse(Buffer.from(cursor, "base64url").toString());
      [date, id] = parts;
      if (ranked) {
        [, , snapshot, score] = parts;
        if (isTrafficSort(sort) && parts[4] !== sort) throw Error();
        if (!Number.isFinite(Date.parse(snapshot)) || !Number.isFinite(score)) throw Error();
      } else if (parts.length !== 2) throw Error();
      uuid(id);
      if (!Number.isFinite(Date.parse(date))) throw Error();
    } catch {
      throw new Fault(400, "Invalid cursor");
    }
  }
  let trafficJoin = sql``;
  if (isTrafficSort(sort)) {
    const products = await sql`SELECT p.id,p.url FROM products p JOIN library l ON l.product_id=p.id WHERE l.owner=${owner}`;
    const tools = await attachTraffic(products);
    const now = new Date(snapshot);
    const scores = tools.map(tool => ({id: tool["id"], score: trafficScore(tool.traffic as TrafficReport | null, sort, now)}));
    trafficJoin = sql`JOIN jsonb_to_recordset(${sql.json(scores)}::jsonb) AS r(id uuid,score float8) ON r.id=p.id`;
  }
  const rows =
    await sql`SELECT e.id,p.id AS "toolId",p.name AS "toolName",p.domain AS "toolDomain",
    e.title,e.presentation - 'releaseChecked' - 'releaseRetryAt' AS presentation,e.url,e.sources,e.kind,e.at,(e.at < p.created_at) AS "isBackfill",
    e.at::text AS "cursorAt",e.basis ${popular ? sql`, r.score, r.readers` : isTrafficSort(sort) ? sql`, r.score` : sql``}
    FROM events e JOIN products p ON p.id=e.product_id JOIN library l ON l.product_id=p.id
    ${popular ? sql`JOIN LATERAL (SELECT count(*)::int AS readers,
      sum(power(0.5::float8,extract(epoch FROM (${snapshot}::timestamptz-opened_at))::float8/604800)) AS score
      FROM event_readers WHERE event_id=e.id AND opened_at BETWEEN ${snapshot}::timestamptz - interval '30 days' AND ${snapshot}::timestamptz
    ) r ON r.readers >= 2` : sql``}
    ${trafficJoin}
    WHERE l.owner=${owner} ${tool ? sql`AND p.id=${uuid(tool)}` : sql``} ${kind ? sql`AND e.kind=${kind}` : sql``}
    ${cursor ? ranked ? sql`AND (r.score,e.at,e.id)<(${score}::float8,${date}::timestamptz,${id}::uuid)` : sql`AND (e.at,e.id)<(${date}::timestamptz,${id}::uuid)` : sql``}
    ORDER BY ${ranked ? sql`r.score DESC,` : sql``} e.at DESC,e.id DESC LIMIT ${limit+1}`;
  const visible = rows.slice(0, limit), last = visible.at(-1);
  return {
    events: visible.map(({cursorAt, score, ...event}) => event),
    nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify(isTrafficSort(sort) ? [last.cursorAt,last.id,snapshot,last.score,sort] : popular
      ? [last.cursorAt,last.id,snapshot,last.score] : [last.cursorAt,last.id])).toString("base64url") : null,
  };
}
