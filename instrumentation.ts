export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.RAILWAY_SERVICE_ID || process.env.NEXT_PHASE === "phase-production-build") return;
  const { processJob } = await import("./lib/server/exa");
  const { processTraffic } = await import("./lib/server/traffic-worker");
  async function trafficTick() {
    try { await processTraffic(); }
    catch { console.error("Toolbox traffic refresh failed"); }
    finally { setTimeout(trafficTick, 30_000).unref(); }
  }
  if (process.env.MONID_API_KEY) setTimeout(trafficTick, 1000).unref();
  async function tick() {
    try {
      for (let count = 0; count < 12 && await processJob(); count++) {}
    } catch {
      console.error("Toolbox worker could not process the queue");
    } finally {
      setTimeout(tick, 30_000).unref();
    }
  }
  if (process.env.EXA_API_KEY) setTimeout(tick, 1000).unref();
}
