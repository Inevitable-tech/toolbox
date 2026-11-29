import assert from "node:assert/strict";
import test from "node:test";
import { previewableSiteUrl } from "../lib/link-preview.ts";

const APP = "https://tool.inevitable.tech";

test("only public https pages from another origin open in the in-app preview", () => {
  assert.equal(previewableSiteUrl("https://icons.kubai.design/", APP), "https://icons.kubai.design/");
  assert.equal(previewableSiteUrl("https://example.com/a?b=1#c", APP), "https://example.com/a?b=1#c");
  assert.equal(previewableSiteUrl("http://example.com/", APP), null);
  assert.equal(previewableSiteUrl("https://user:pw@example.com/", APP), null);
  assert.equal(previewableSiteUrl(`${APP}/tools/1`, APP), null);
  assert.equal(previewableSiteUrl("javascript:alert(1)", APP), null);
  assert.equal(previewableSiteUrl("not a url", APP), null);
  assert.equal(previewableSiteUrl(null, APP), null);
  assert.equal(previewableSiteUrl("", APP), null);
});
