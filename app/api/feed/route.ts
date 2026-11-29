import { handle, json, owner } from "../../../lib/server/base";
import { feed } from "../../../lib/server/library";
export function GET(req: Request) {
  return handle(async () =>
    json(await feed(await owner(req), new URL(req.url).searchParams)),
  );
}
