import { db, handle, json, owner } from "../../../../lib/server/base";
import { member, notes, feed } from "../../../../lib/server/library";
import { write, wakeMonitor, retryFailedMetadata } from "../../../../lib/server/write";
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const who = await owner(req),
      { id } = await ctx.params,
      tool = await member(who, id);
    const [[{ feedback }], entries, recent] = await Promise.all([
      db()`SELECT feedback FROM products WHERE id=${id}`,
      notes(who, id),
      feed(who, new URLSearchParams({ toolId: id })),
    ]);
    return json({
      tool: { ...tool, community: feedback },
      notes: entries,
      ...recent,
    });
  });
}
export function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const who = await owner(req),
      { id } = await ctx.params;
    await member(who, id);
    await write(who, async (sql) => {
      await sql`DELETE FROM library WHERE owner=${who} AND product_id=${id}`;
      await wakeMonitor(sql, id);
    });
    return json({ removed: true });
  });
}
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const who = await owner(req),
      { id } = await ctx.params;
    await member(who, id);
    if (new URL(req.url).searchParams.get("retry") === "metadata") {
      const metadata = await write(who, sql => retryFailedMetadata(sql, id));
      return json({ requested: true, metadata }, 202);
    }
    await write(who, async sql => {
      await sql`UPDATE jobs SET due=now() WHERE product_id=${id} AND lease IS NULL AND kind='feedback' AND due='infinity' AND
 NOT EXISTS(SELECT 1 FROM products WHERE id=${id} AND (feedback->>'checkedAt')::timestamptz > now()-interval '1 day')`;
    });
    return json({ requested: true }, 202);
  });
}