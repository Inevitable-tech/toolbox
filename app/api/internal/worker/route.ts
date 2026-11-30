import { Fault, handle, json } from "../../../../lib/server/base";
import { logger } from "@sentry/nextjs";
import { enrichReleaseDetails, processJob, queueMissingWebsiteCover } from "../../../../lib/server/exa";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
export function GET(req: Request) {
  return handle(async () => {
    if (
      !process.env.CRON_SECRET ||
      req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
    )
      throw new Fault(401, "Unauthorized");
    await queueMissingWebsiteCover();
    const start = Date.now();
    let processed = 0;
    while (processed < 12 && Date.now() - start < 50000 && (await processJob()))
      processed++;
    await enrichReleaseDetails().catch((error: unknown) => {
      logger.warn("Toolbox release detail enrichment failed", {
        errorType: error instanceof Error ? error.name : "Unknown",
      });
    });
    return json({ processed });
  });
}
