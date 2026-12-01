import assert from "node:assert/strict";
import test from "node:test";
import { isTrustedOwnerRequest } from "../lib/server/request-origin.ts";
import { catalogUrlKey, isUrlEntry, libraryEmptyState } from "../lib/library-view.ts";
import { analyzeInput } from "../lib/url-parser.ts";
import { ApiError, formatActionError, normalizeToolSummary, toolSaveError } from "../lib/api/client.ts";

test("Hugging Face model saves keep the checkpoint URL, model name and official cover", () => {
  const url = "https://huggingface.co/poseljacob/Inkling-2-Mini-tweet-v5";
  const input = analyzeInput(url + "?utm_source=share#model-card", new Map());
  assert.equal(input.singleUrl?.parsed.canonicalUrl, url);
  assert.equal(input.singleUrl?.parsed.displayName, "poseljacob/Inkling-2-Mini-tweet-v5");

  const saved = normalizeToolSummary({ url, name: "poseljacob/Inkling-2-Mini-tweet-v5 · Hugging Face" });
  assert.equal(saved.name, input.singleUrl?.parsed.displayName);
  assert.equal(saved.links.website, url);
  assert.equal(saved.screenshotUrl, "https://cdn-thumbnails.huggingface.co/social-thumbnails/models/poseljacob/Inkling-2-Mini-tweet-v5.png");

  for (const path of ["/", "/poseljacob", "/spaces/mteb/leaderboard", "/datasets/poseljacob/tweet-human-vs-ai-v5", "/blog/model-cards"]) {
    assert.equal(normalizeToolSummary({ url: "https://huggingface.co" + path }).screenshotUrl, null);
  }
});

const canonical = "https://tool.inevitable.tech";
const legacy = "https://web-production-9a271802.up.railway.app";

function request(method: string, host: string, origin?: string) {
  const headers = new Headers({ host: new URL(host).host });
  if (origin !== undefined) headers.set("origin", origin);
  // Next can supply an internal URL behind Railway. Only the actual Host
  // selects a configured public origin, regardless of forwarded headers.
  headers.set("x-forwarded-host", new URL(canonical).host);
  return new Request("http://localhost:8080/api/tools", { method, headers });
}

test("private requests work on both production hosts with same-origin writes", () => {
  for (const origin of [canonical, legacy]) {
    assert.equal(isTrustedOwnerRequest(request("GET", origin), canonical), true);
    for (const method of ["POST", "PATCH", "DELETE"]) {
      assert.equal(isTrustedOwnerRequest(request(method, origin, origin), canonical), true);
    }
  }
});

test("cross-host, unknown-host, opaque and missing mutation origins are rejected", () => {
  const other = "https://other.up.railway.app";
  for (const [host, origin] of [
    [legacy, canonical], [canonical, legacy], [canonical, "null"],
    [canonical, undefined], [canonical, canonical.replace("https:", "http:")],
    [other, other], [other, canonical],
  ] as const) {
    assert.equal(isTrustedOwnerRequest(request("POST", host, origin), canonical), false);
  }
  assert.equal(isTrustedOwnerRequest(request("GET", other), canonical), false);
  assert.equal(isTrustedOwnerRequest(request("POST", legacy, legacy), other), false);
});

test("local development keeps same-origin requests without NEXTAUTH_URL", () => {
  const dev = "http://localhost:3000";
  assert.equal(isTrustedOwnerRequest(request("POST", dev, dev), undefined), true);
  assert.equal(isTrustedOwnerRequest(request("POST", dev, canonical), undefined), false);
  assert.equal(isTrustedOwnerRequest(request("GET", legacy), undefined), false);
});

test("URL entry suppresses empty messaging while searches and true empty libraries differ", () => {
  assert.equal(isUrlEntry("single-url"), true);
  assert.equal(isUrlEntry("bulk-url"), true);
  assert.equal(isUrlEntry("search"), false);
  assert.equal(libraryEmptyState("single-url", 355, true), null);
  assert.equal(libraryEmptyState("bulk-url", 0, true), null);
  assert.equal(libraryEmptyState("search", 355, true), "search");
  assert.equal(libraryEmptyState("empty", 355, true), "scope");
  assert.equal(libraryEmptyState("empty", 0, true), "library");
  assert.equal(libraryEmptyState("empty", 0, false), "unavailable");
});

test("save errors explain the next action in Chinese", () => {
  assert.match(toolSaveError(new ApiError("Invalid origin", 403)), /刷新.*重试/);
  assert.match(toolSaveError(new ApiError("Public URL required", 400)), /公开.*网址/);
  assert.match(toolSaveError(new ApiError("Service unavailable", 503)), /稍后重试/);
  assert.match(toolSaveError(new ApiError("Library limit reached", 429)), /移除/);
});

test("action errors translate raw technical English errors into Chinese while keeping specific Chinese messages", () => {
  assert.equal(formatActionError(new TypeError("Failed to fetch"), "加载失败，请重试。"), "加载失败，请重试。");
  assert.match(formatActionError(new ApiError("Invalid origin", 403), "操作失败"), /刷新.*重试/);
  assert.match(formatActionError(new ApiError("Internal Server Error", 500), "操作失败"), /服务暂时不可用/);
  assert.equal(formatActionError(new ApiError("笔记内容不能为空", 400), "保存失败"), "笔记内容不能为空");
});

test("saved URLs with a trailing slash are recognized by typed and pasted inputs", () => {
  const saved = new Map([
    [catalogUrlKey("https://detail.design/"), { id: "saved", name: "Detail" }],
  ]);
  assert.equal(analyzeInput("https://detail.design", saved).singleUrl?.existingToolId, "saved");
  assert.equal(analyzeInput("https://detail.design/\nhttps://example.com", saved).bulk?.existingCount, 1);
});
