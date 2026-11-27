import { db, Fault, handle, json, owner, uuid } from "@/lib/server/base";
export function POST(req: Request, ctx: {params: Promise<{id:string}>}) {
  return handle(async () => {
    const who = await owner(req);
    const id = uuid((await ctx.params).id);
    const [row] = await db()`UPDATE library SET share_token=coalesce(share_token,gen_random_uuid()) WHERE owner=${who} AND product_id=${id} RETURNING share_token`;
    if (!row) throw new Fault(404,"工具不存在");
    return json({path:"/share/"+row.share_token});
  });
}
