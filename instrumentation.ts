export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.RAILWAY_SERVICE_ID || !process.env.EXA_API_KEY || process.env.NEXT_PHASE === "phase-production-build") return;
  const { processJob } = await import("./lib/server/exa");
  async function tick() {
    try {
      for (let count = 0; count < 12 && await processJob(); count++) {}
    } catch {
      console.error("Toolbox worker could not process the queue");
    } finally {
      setTimeout(tick, 30_000).unref();
    }
  }
  setTimeout(tick, 1000).unref();
}
