import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  await import("./sentry.server.config");
  if (!process.env.RAILWAY_SERVICE_ID) return;
  Sentry.logger.info("Toolbox service started");
  const { processJob } = await import("./lib/server/exa");
  const { processTraffic } = await import("./lib/server/traffic-worker");
  async function trafficTick() {
    try { await processTraffic(); }
    catch (error) {
      console.error("Toolbox traffic refresh failed");
      Sentry.logger.error("Toolbox traffic refresh failed", { errorType: error instanceof Error ? error.name : "Unknown" });
    }
    finally { setTimeout(trafficTick, 30_000).unref(); }
  }
  if (process.env.MONID_API_KEY) setTimeout(trafficTick, 1000).unref();
  async function tick() {
    try {
      for (let count = 0; count < 12 && await processJob(); count++) {}
    } catch (error) {
      console.error("Toolbox worker could not process the queue");
      Sentry.logger.error("Toolbox worker could not process the queue", { errorType: error instanceof Error ? error.name : "Unknown" });
    } finally {
      setTimeout(tick, 30_000).unref();
    }
  }
  if (process.env.EXA_API_KEY) setTimeout(tick, 1000).unref();
}

export const onRequestError = Sentry.captureRequestError;
