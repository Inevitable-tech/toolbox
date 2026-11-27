import { db, Fault } from "./base";
import type { TransactionSql } from "postgres";

export function write<T>(owner: string, action: (sql: TransactionSql) => Promise<T>) {
  return db().begin(async sql => {
    const [slot] = await sql`INSERT INTO account_write_windows(owner,starts_at,writes) VALUES(${owner},now(),1)
      ON CONFLICT(owner) DO UPDATE SET
        writes=CASE WHEN account_write_windows.starts_at <= now()-interval '24 hours' THEN 1 ELSE account_write_windows.writes+1 END,
        starts_at=CASE WHEN account_write_windows.starts_at <= now()-interval '24 hours' THEN now() ELSE account_write_windows.starts_at END
      WHERE account_write_windows.writes < 2048 OR account_write_windows.starts_at <= now()-interval '24 hours' RETURNING writes`;
    if (!slot) throw new Fault(429, "Daily write limit reached");
    return action(sql);
  });
}

export async function wakeMonitor(sql: TransactionSql, id: string) {
  await sql`UPDATE jobs SET reconcile_requested=lease IS NOT NULL,
    due=CASE WHEN lease IS NULL AND last_error IS NULL THEN now() ELSE due END
    WHERE product_id=${id} AND kind='monitor'`;
}

// A manual retry of failed enrichment. The automatic exponential backoff can
// leave a failed job waiting up to a day, so the request makes it due now while
// keeping the attempt count (later failures still back off further). A provider
// rate limit (HTTP 429 with Retry-After) and private URLs are never pulled forward.
export type MetadataRetry =
  | { state: "queued"; retryAt: null }
  | { state: "waiting"; retryAt: string }
  | { state: "excluded" | "inactive"; retryAt: null };

export async function retryFailedMetadata(sql: TransactionSql, id: string): Promise<MetadataRetry> {
  const [job] = await sql`SELECT j.due,j.last_error,j.lease FROM jobs j JOIN products p ON p.id=j.product_id
    WHERE j.product_id=${id} AND j.kind='metadata' AND p.detail='{}'::jsonb FOR UPDATE OF j`;
  if (!job || !job.last_error || job.lease) return { state: "inactive", retryAt: null };
  if (/Private URL/.test(job.last_error)) return { state: "excluded", retryAt: null };
  const due = new Date(job.due);
  if (/Exa HTTP 429/.test(job.last_error) && due.getTime() > Date.now())
    return { state: "waiting", retryAt: due.toISOString() };
  await sql`UPDATE jobs SET due=now() WHERE product_id=${id} AND kind='metadata' AND lease IS NULL AND due>now()`;
  return { state: "queued", retryAt: null };
}
