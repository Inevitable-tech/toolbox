import { db, Fault, handle, json, owner, uuid } from "@/lib/server/base";
import { isPublicTarget } from "@/lib/server/public-target";
export function POST(req: Request, ctx: {params: Promise<{id:string}>}) {
  return handle(async () => {
    const who = await owner(req);
    const id = uuid((await ctx.params).id);
    return db().begin(async (sql) => {
      const [product] = await sql<{ url: string }[]>`SELECT p.url FROM products p
        JOIN library l ON l.product_id=p.id WHERE l.owner=${who} AND p.id=${id} FOR SHARE OF p`;
      if (!product) throw new Fault(404, "工具不存在");
      if (!isPublicTarget(product.url)) throw new Fault(400, "此链接可能包含私人信息，无法分享");
      const [row] = await sql`UPDATE library SET share_token=coalesce(share_token,gen_random_uuid())
        WHERE owner=${who} AND product_id=${id} RETURNING share_token`;
      if (!row) throw new Fault(404, "工具不存在");
      return json({ path: "/share/" + row.share_token });
    });
  });
}
