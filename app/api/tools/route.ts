import { FREE_TOOL_SAVE_LIMIT, FUNDED_TOOL_SAVE_LIMIT } from "../../../lib/library-limits";
import { xPostId } from "../../../lib/x-post";
import { huggingFaceModel } from "../../../lib/hugging-face";
import {
  canonical,
  Fault,
  handle,
  json,
  owner,
  ownerAccount,
  fundedAccount,
  payload,
} from "../../../lib/server/base";
import { catalog, member } from "../../../lib/server/library";
import { write, wakeMonitor } from "../../../lib/server/write";
export function GET(req: Request) {
  return handle(async () => json({ tools: await catalog(await owner(req)) }));
}
export function POST(req: Request) {
  return handle(async () => {
    const account = await ownerAccount(req);
    const who = account.id;
    const u = canonical((await payload(req)).url);
    const post = xPostId(u.hostname, u.pathname);
    const name = post ? "X 帖子" : huggingFaceModel(u.hostname, u.pathname) ?? (u.hostname === "github.com" ? u.pathname.slice(1) : u.hostname);
    const funded = fundedAccount(account.email);
    const { id, created } = await write(who, async (sql) => {
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${u.href},0))`;
      const [alias] = await sql`SELECT product_id AS id FROM product_aliases WHERE url=${u.href}`;
      // Older installations may have saved www, tracking, or repository spelling variants.
      const domains = post ? ["x.com", "twitter.com", "www.x.com", "www.twitter.com", "mobile.twitter.com", "mobile.x.com"] : [u.hostname, "www." + u.hostname];
      const legacy = alias ? [] : await sql`SELECT id,url FROM products WHERE domain IN ${sql(domains)} ORDER BY created_at,id`;
      const existing = alias ?? legacy.find(row => {
        try { return canonical(row.url).href === u.href; } catch { return false; }
      });
      const p = existing ?? (
        await sql`INSERT INTO products(url,domain,name) VALUES(${u.href},${u.hostname},${name}) ON CONFLICT(url) DO UPDATE SET url=EXCLUDED.url RETURNING id`)[0];
      await sql`INSERT INTO product_aliases(url,product_id) VALUES(${u.href},${p.id}) ON CONFLICT DO NOTHING`;
      const saved =
        await sql`INSERT INTO library(owner,product_id,funded) VALUES(${who},${p.id},${funded}) ON CONFLICT DO NOTHING RETURNING product_id`;
      const jobs = post ? ["metadata"] : ["metadata", "feedback", "monitor"];
      if (funded) await sql`INSERT INTO jobs(product_id,kind) SELECT ${p.id},k FROM unnest(${jobs}::text[]) k ON CONFLICT DO NOTHING`;
      if (saved.length) {
        const [count] = await sql`SELECT count(*)::int AS n FROM library WHERE owner=${who}`;
        if (count.n > (funded ? FUNDED_TOOL_SAVE_LIMIT : FREE_TOOL_SAVE_LIMIT)) throw new Fault(429, "收藏已达上限，请先移除一个工具");
        if (funded && !post) await wakeMonitor(sql, p.id);
      }
      return { id: p.id, created: saved.length > 0 };
    });
    return json({ tool: await member(who, id), created }, created ? 201 : 200);
  });
}
