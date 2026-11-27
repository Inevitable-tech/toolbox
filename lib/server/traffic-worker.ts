import { createHash } from "node:crypto";
import { db } from "./base";
import { trafficDomain, trafficReport } from "./traffic-data";

export async function processTraffic() {
  const key = process.env.MONID_API_KEY;
  if (!key || !process.env.TOOLBOX_ALLOWED_EMAILS?.trim()) return;
  const sql = db();
  const products =
    await sql`SELECT DISTINCT url FROM products JOIN library ON library.product_id=products.id WHERE library.funded`;
  const domains = [
    ...new Set(
      products
        .map((row) => trafficDomain(row.url))
        .filter((v): v is string => !!v),
    ),
  ];
  if (!domains.length) return;
  const cycle = new Date().toISOString().slice(0, 7) + "-01";
  await sql`INSERT INTO monthly_traffic(domain,cycle) SELECT unnest(${sql.array(domains)}::text[]), ${cycle}::date ON CONFLICT DO NOTHING`;
  const [job] =
    await sql`UPDATE monthly_traffic SET due=now()+interval '2 minutes',first_attempt=coalesce(first_attempt,now())
    WHERE (domain,cycle)=(SELECT domain,cycle FROM monthly_traffic WHERE (cycle=${cycle} OR run_id IS NOT NULL OR first_attempt>now()-interval '6 days') AND domain IN ${sql(domains)}
    AND due<=now() AND (run_id IS NOT NULL OR first_attempt IS NULL OR first_attempt>now()-interval '6 days')
    ORDER BY cycle,(run_id IS NOT NULL) DESC,due,domain LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING domain,run_id,cycle::text AS cycle`;
  if (!job) return;
  // Monid retains idempotency keys for seven days. Never replay an uncertain POST after expiry.
  const digest = createHash("sha256").update(job.domain).digest("hex");
  const headers = {
    authorization: "Bearer " + key,
    "content-type": "application/json",
    "idempotency-key": "toolbox:" + job.cycle + ":" + digest,
  };
  const response = await fetch(
    "https://api.monid.ai/v1/" +
      (job.run_id ? "runs/" + encodeURIComponent(job.run_id) : "run"),
    {
      method: job.run_id ? "GET" : "POST",
      headers,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
      body: job.run_id
        ? undefined
        : JSON.stringify({
            provider: "anyapi",
            endpoint: "/similarweb.overview",
            input: { body: { domain: job.domain, route: "puffin" } },
          }),
    },
  );
  const run = await response.json();
  if (!run.runId || !run.status) return;
  const pending =
    ["READY", "RUNNING", "STOPPING"].includes(run.status) ||
    response.status === 202;
  const report =
    run.status === "COMPLETED" && run.providerResponse?.httpStatus === 200
      ? trafficReport(
          run.output,
          job.domain,
          new Date(run.completedAt || Date.now()).toISOString(),
        )
      : null;
  await sql`UPDATE monthly_traffic SET run_id=${run.runId}, due=CASE WHEN ${pending} THEN now()+interval '10 seconds' ELSE 'infinity'::timestamptz END,
    report=${report ? JSON.stringify(report) : null}::text::jsonb WHERE domain=${job.domain} AND cycle=${job.cycle}`;
}
