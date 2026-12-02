import { db, handle, json, owner } from "@/lib/server/base";

function sharePath(token?: string) {
  return { path: token ? `/share/library/${token}` : null };
}

export function GET(req: Request) {
  return handle(async () => {
    const who = await owner(req);
    const [share] = await db()<{ token: string }[]>`
      SELECT token FROM library_shares WHERE owner = ${who}
    `;
    return json(sharePath(share?.token));
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const who = await owner(req);
    const [share] = await db()<{ token: string }[]>`
      INSERT INTO library_shares (owner) VALUES (${who})
      ON CONFLICT (owner) DO UPDATE SET owner=EXCLUDED.owner
      RETURNING token
    `;
    return json(sharePath(share.token));
  });
}

export function DELETE(req: Request) {
  return handle(async () => {
    const who = await owner(req);
    await db()`DELETE FROM library_shares WHERE owner=${who}`;
    return json(sharePath());
  });
}
