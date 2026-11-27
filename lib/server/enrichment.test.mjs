import test from "node:test";
import assert from "node:assert/strict";
import { brief, review, screenshot } from "./enrichment.ts";

test("official details include only distinct passages from the source", () => {
  const feature = "Exports captions in six languages.";
  const useCase = "字幕制作人员可导出时间轴。";
  assert.deepEqual(brief(feature + useCase, JSON.stringify({
    description: "Unsupported claim", features: [feature, feature], useCases: [useCase],
  })), { description: null, features: [feature], useCases: [useCase] });
});

test("mixed experience retains both original Chinese reasons and excludes replies", () => {
  const excerpt = "我用 Tape 记录了一次采访。";
  const benefit = "导出逐字稿省了我一小时。";
  const drawback = "断网后无法保存记录。";
  const text = excerpt + benefit + drawback + "\n评论区\n上传速度太慢。";
  const extracted = { firsthand: excerpt, benefit, drawback };
  assert.equal(review(text, extracted, ["Tape"]).sentiment, "mixed");
  assert.equal(review(text, { ...extracted, drawback: "上传速度太慢。" }, ["Tape"]).sentiment, "positive");
  assert.equal(review(text, extracted, ["Another product"]), null);
  assert.equal(review("", extracted, ["Tape"]), null);
});

test("capture uses the remote renderer, tolerates failure and omits sensitive queries", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, {headers: {"content-type":"image/png"}}));
  assert.equal(await screenshot(new URL("https://example.com/?token=private")), null);
  assert.equal(fetch.mock.callCount(), 0);
  const banner = await screenshot(new URL("https://example.com/tool"));
  assert.equal(new URL(banner).hostname, "image.thum.io");
  assert.equal(fetch.mock.calls[0].arguments[0], banner);
  fetch.mock.mockImplementation(async () => new Response(null, {status: 429}));
  assert.equal(await screenshot(new URL("https://example.com/tool")), null);
});
