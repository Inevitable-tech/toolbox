import { FREE_TOOL_SAVE_LIMIT } from "../../../lib/library-limits";
import { fundedAccount, handle, json, user } from "../../../lib/server/base";
export const dynamic = "force-dynamic";
export function GET() {
  return handle(async () => {
    const current = await user();
    return json({
      user: current ?? null,
      owner: current?.id ?? null,
      saveLimit: current ? (fundedAccount(current.email) ? null : FREE_TOOL_SAVE_LIMIT) : null,
    });
  });
}
