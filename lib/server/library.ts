import { db, Fault, uuid } from "./base";
import { trafficDomain } from "./traffic-data";
export async function catalog(owner: string, id?: string) {
  const sql = db();
  const rows = await sql`SELECT p.id,p.url,p.domain,p.name,p.detail,p.feedback - 'observations' - 'positives' - 'negatives' AS community,
  CASE WHEN p.detail <> '{}'::jsonb THEN 'ready' WHEN j.last_error IS NOT NULL THEN 'failed' ELSE 'pending' END AS "enrichmentStatus",
  p.detail->'features' AS features, p.detail->'useCases' AS "useCases",
  p.detail->>'bannerUrl' AS "bannerUrl", p.detail->>'description' AS description,
  l.saved_at AS "savedAt", p.last_checked AS "lastCheckedAt"
  FROM library l JOIN products p ON p.id=l.product_id LEFT JOIN jobs j ON j.product_id=p.id AND j.kind='metadata' WHERE l.owner=${owner}
  ${id ? sql`AND p.id=${uuid(id)}` : sql``} ORDER BY l.saved_at DESC,p.id`;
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
  let date = "",
    id = "";
  if (cursor) {
    try {
      [date, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
      uuid(id);
      if (!Number.isFinite(Date.parse(date))) throw Error();
    } catch {
      throw new Fault(400, "Invalid cursor");
    }
  }
  const rows =
    await sql`SELECT e.id,p.id AS "toolId",p.name AS "toolName",e.title,e.title AS summary,e.url,e.sources,e.kind,e.at,(e.at < p.created_at) AS historical,e.at::text AS "cursorAt",e.basis
  FROM events e JOIN products p ON p.id=e.product_id JOIN library l ON l.product_id=p.id
  WHERE l.owner=${owner} ${tool ? sql`AND p.id=${uuid(tool)}` : sql``} ${kind ? sql`AND e.kind=${kind}` : sql``}
  ${cursor ? sql`AND (e.at,e.id)<(${date}::timestamptz,${id}::uuid)` : sql``} ORDER BY e.at DESC,e.id DESC LIMIT 51`;
  const visible = rows.slice(0, 50),
    last = visible.at(-1);
  return {
    events: visible.map(({ cursorAt, ...event }) => event),
    nextCursor:
      rows.length > 50 && last
        ? Buffer.from(JSON.stringify([last.cursorAt, last.id])).toString(
            "base64url",
          )
        : null,
  };
}
