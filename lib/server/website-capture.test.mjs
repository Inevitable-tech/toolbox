import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { captureWebsite } from "./website-capture.ts";

const config = { endpoint: new URL("https://worker.example.com/capture"), token: "fixture-token" };

function workerCover(jpeg) {
  return new Response(jpeg, { headers: { "Content-Type": "image/jpeg" } });
}

test("captures only public targets and reads a single viewport JPEG", async t => {
  const jpeg = await sharp({
    create: { width: 1280, height: 800, channels: 3, background: "#386bce" },
  }).composite([{
    input: { create: { width: 480, height: 180, channels: 3, background: "#ffffff" } },
  }]).jpeg().toBuffer();
  const fetch = t.mock.method(globalThis, "fetch", async () => workerCover(jpeg));
  assert.equal(await captureWebsite("https://example.com/?token=private", config), null);
  assert.equal(await captureWebsite("http://127.0.0.1/", config), null);
  assert.equal(fetch.mock.callCount(), 0);

  const cover = await captureWebsite("https://example.com/tool", config);
  const metadata = await sharp(cover).metadata();
  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.width, 960);
  const [endpoint, request] = fetch.mock.calls[0].arguments;
  assert.equal(endpoint.href, "https://worker.example.com/capture");
  assert.equal(request.method, "POST");
  assert.equal(request.headers.Authorization, "Bearer fixture-token");
  assert.deepEqual(JSON.parse(request.body), { url: "https://example.com/tool" });

  fetch.mock.mockImplementation(async () => workerCover(new Uint8Array(2_000_001)));
  await assert.rejects(captureWebsite("https://example.com/tool", config), /exceeded its size limit/);
});

test("discards Cloudflare bot challenges and legacy verification images, but retries provider failures", async t => {
  const url = "https://observablehq.com/";
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 422 }));
  assert.equal(await captureWebsite(url, config), null);

  const challenge = await readFile(new URL("../../tests/fixtures/website-browser-verification.png", import.meta.url));
  const jpeg = await sharp(challenge).jpeg().toBuffer();
  fetch.mock.mockImplementation(async () => workerCover(jpeg));
  assert.equal(await captureWebsite(url, config), null);

  fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(captureWebsite(url, config), /Cloudflare capture HTTP 429/);
});
