import {
  Fault,
  handle,
  json,
  owner,
  payload,
  uuid,
} from "../../../../../lib/server/base";
import { member, notes } from "../../../../../lib/server/library";
import { write } from "../../../../../lib/server/write";
async function route(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const who = await owner(req),
      { id } = await ctx.params;
    await member(who, id);
    if (req.method === "GET") return json({ notes: await notes(who, id) });
    const data = await payload(req),

      body = typeof data.body === "string" ? data.body.trim() : "";
    if (req.method !== "DELETE" && (!body || body.length > 20000))
      throw new Fault(400, "Note must contain 1 to 20000 characters");
    return write(who, async sql => {
      const fields = sql`id,product_id AS "toolId",body,version,updated_at AS "updatedAt"`;
      if (req.method === "POST") {
        const [note] =
          await sql`INSERT INTO notes(owner,product_id,body) VALUES(${who},${id},${body}) RETURNING ${fields}`;
        return json({ note }, 201);
      }
      const noteId = uuid(data.id);
      if (!Number.isSafeInteger(data.version))
        throw new Fault(400, "Note version required");
      const condition = sql`id=${noteId} AND owner=${who} AND product_id=${id} AND version=${data.version}`;
      const [note] =
        req.method === "PATCH"
          ? await sql`UPDATE notes SET body=${body},version=version+1,updated_at=now() WHERE ${condition} RETURNING ${fields}`
          : await sql`DELETE FROM notes WHERE ${condition} RETURNING ${fields}`;
      if (!note) {
        const [current] =
          await sql`SELECT ${fields} FROM notes WHERE id=${noteId} AND owner=${who} AND product_id=${id}`;
        return json(
          current
            ? { error: "Version conflict", note: current }
            : { error: "Note not found" },
          current ? 409 : 404,
        );
      }
      return json({ note });
    });
  });
}
export { route as GET, route as POST, route as PATCH, route as DELETE };
