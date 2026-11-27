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
