import { createHmac, timingSafeEqual } from "node:crypto";
import { boundedBody, db, Fault, handle, json } from "../../../../lib/server/base";
import { ingest } from "../../../../lib/server/exa";
export function POST(req: Request) {
  return handle(async () => {
    const header = req.headers.get("exa-signature") || "",
      parts = Object.fromEntries(
        header.split(",").map((s) => s.trim().split("=")),
      );
    const time = Number(parts.t) * (parts.t?.length === 13 ? 1 : 1000);
    if (!/^(?:\d{10}|\d{13})$/.test(parts.t) || !/^[0-9a-f]{64}$/i.test(parts.v1) || Math.abs(Date.now() - time) > 300_000)
      throw new Fault(401, "Invalid signature");
    const raw = await boundedBody(req, 2_000_000);
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      throw new Fault(400, "Invalid JSON");
    }
    if (typeof event?.data?.monitorId !== "string")
      throw new Fault(400, "Missing monitor");
    const [p] =
      await db()`SELECT * FROM products WHERE monitor_id=${event.data.monitorId}`;
    if (!p?.monitor_secret) throw new Fault(401, "Unknown monitor");
    const actual = Buffer.from(parts.v1, "hex"),
      expected = createHmac("sha256", p.monitor_secret)
        .update(parts.t + ".")
        .update(raw)
        .digest();
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new Fault(401, "Invalid signature");
    if (event.type === "monitor.run.completed")
      await ingest(
        {
          id: p.id,
          url: p.url,
          name: p.name,
          domain: p.domain,
          monitor_id: p.monitor_id,
        },
        event.data,
      );
    return json({ received: true });
  });
}
