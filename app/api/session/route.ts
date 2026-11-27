import { handle, json, user } from "../../../lib/server/base";
export const dynamic = "force-dynamic";
export function GET() {
  return handle(async () => {
    const current = await user();
    return json({ user: current ?? null, owner: current?.id ?? null });
  });
}
