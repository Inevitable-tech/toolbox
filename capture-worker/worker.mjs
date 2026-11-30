import puppeteer from "@cloudflare/puppeteer";
import { isPublicTarget } from "../lib/server/public-target.ts";

async function authorized(request, token) {
  if (!token || token.length < 32) return false;
  const encoder = new TextEncoder();
  const headers = [request.headers.get("Authorization") ?? "", "Bearer " + token];
  const [actual, expected] = await Promise.all(headers.map(header =>
    crypto.subtle.digest("SHA-256", encoder.encode(header))));
  return crypto.subtle.timingSafeEqual(actual, expected);
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/capture") {
      return new Response(null, { status: 404 });
    }
    if (!(await authorized(request, env.CAPTURE_TOKEN))) return new Response(null, { status: 401 });

    const input = await request.json().catch(() => null);
    const url = input?.url;
    if (typeof url !== "string" || !isPublicTarget(url)) return new Response(null, { status: 400 });

    let browser;
    let timer;
    try {
      browser = await puppeteer.launch(env.BROWSER);
      timer = setTimeout(() => void browser.close().catch(() => {}), 18000);
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800 });
      await page.setBypassServiceWorker(true);
      await page.setRequestInterception(true);
      let requests = 0;
      page.on("request", resource => {
        if (resource.isInterceptResolutionHandled()) return;
        const target = URL.parse(resource.url());
        const mainNavigation = resource.isNavigationRequest() && resource.frame() === page.mainFrame();
        const allow = ++requests <= 250 && resource.method() === "GET" &&
          target && isPublicTarget(mainNavigation ? target.href : target.origin);
        void (allow ? resource.continue() : resource.abort()).catch(() => {});
      });

      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 12000 });
      if (!response?.ok() || response.headers()["cf-mitigated"] === "challenge") {
        return new Response(null, { status: 422 });
      }
      // Allow above-the-fold styles and entrance animations to settle.
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!isPublicTarget(page.url()) ||
          /^(?:just a moment|attention required|verify you are human|captcha challenge|access denied)/i.test(await page.title())) {
        return new Response(null, { status: 422 });
      }

      const jpeg = await page.screenshot({ type: "jpeg", quality: 85, fullPage: false });
      return new Response(jpeg, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("Website cover capture failed", error instanceof Error ? error.name : "Unknown");
      return new Response(null, { status: 502 });
    } finally {
      clearTimeout(timer);
      await browser?.close().catch(() => {});
    }
  },
};
