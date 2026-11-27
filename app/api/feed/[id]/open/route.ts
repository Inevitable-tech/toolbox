import { db, handle, json, owner, uuid } from "@/lib/server/base";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const account = await owner(req);
    const id = uuid((await ctx.params).id);
    await db()`INSERT INTO event_readers(event_id, owner)
      SELECT e.id, l.owner FROM events e JOIN library l ON l.product_id=e.product_id
      WHERE e.id=${id} AND l.owner=${account} ON CONFLICT DO NOTHING`;
    return json({ ok: true });
  });
}
