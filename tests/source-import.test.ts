import assert from "node:assert/strict";
import test from "node:test";
import { buildSearchIndex, searchIndexedTools } from "../lib/search.ts";
import { normalizeToolDetail } from "../lib/api/client.ts";
import { githubReadmeCover, readmeCover } from "../lib/server/github-readme.ts";
import { readXPost } from "../lib/server/x-post.ts";
import { canonicalizeUrl } from "../lib/url-parser.ts";

test("README covers prefer screenshots over badges, logos and generic images", () => {
  const markdown = [
    "[![Downloads](https://img.shields.io/npm/dm/tool)](https://example.com)",
    "![Logo](../logo.png)",
    "![Team](../team.jpg)",
    "<img alt='Product screenshot' src='../images/ui.png' width='680'>",
  ].join("\n\n");
  assert.equal(
    readmeCover(markdown, "https://raw.githubusercontent.com/owner/repo/main/docs/README.md"),
    "https://raw.githubusercontent.com/owner/repo/main/images/ui.png",
  );
  assert.equal(
    readmeCover("![Build badge](badge.png)", "https://raw.githubusercontent.com/owner/repo/main/README.md"),
    null,
  );
});

test("GitHub README API response resolves reference images and blob links", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://api.github.com/repos/owner/repo/readme");
    return Response.json({
      encoding: "base64",
      download_url: "https://raw.githubusercontent.com/owner/repo/main/README.md",
      content: Buffer.from("![Preview][demo]\n\n[demo]: https://github.com/owner/repo/blob/main/demo.gif?raw=true").toString("base64"),
    });
  });
  assert.equal(await githubReadmeCover("owner/repo"), "https://raw.githubusercontent.com/owner/repo/main/demo.gif");
});

test("shared X and Twitter variants resolve to the same post without tracking parameters", () => {
  const canonicalUrl = "https://x.com/i/status/1234567890123456789";
  for (const input of [
    "https://twitter.com/example/status/1234567890123456789?s=20",
    "https://x.com/example/status/1234567890123456789/photo/1?t=abc",
    canonicalUrl,
  ]) {
    assert.equal(canonicalizeUrl(input).canonicalUrl, canonicalUrl);
  }
  assert.equal(canonicalizeUrl("https://x.com/example").canonicalUrl, "https://x.com/example");
});

test("X import matches the exact post and preserves prompt formatting in detail", async (t) => {
  const previousKey = process.env.TWITTERAPI_IO_KEY;
  process.env.TWITTERAPI_IO_KEY = "test-key";
  t.after(() => {
    if (previousKey === undefined) delete process.env.TWITTERAPI_IO_KEY;
    else process.env.TWITTERAPI_IO_KEY = previousKey;
  });
  const text = "Write a summary.\n\nUse three bullets.";
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, "https://api.twitterapi.io/twitter/tweets?tweet_ids=2");
    assert.equal(new Headers(init.headers).get("X-API-Key"), "test-key");
    return Response.json({ tweets: [
      { id: "1", text: "Another post" },
      { id: "2", text, author: { userName: "example" } },
    ] });
  });
  const source = await readXPost("2");
  const detail = normalizeToolDetail({ ...source, url: "https://x.com/i/status/2" });
  assert.equal(detail.promptText, text);
  assert.equal(detail.links.x, "https://x.com/i/status/2");
  assert.equal(detail.links.website, null);
});

test("imported prompt opens with editable source text and strips explicit wrapper", () => {
  const tool = normalizeToolDetail({
    url: "https://x.com/i/status/2",
    detail: { promptText: "Try this.\n\nPrompt:\n```text\nDesign a settings page.\n\nUse two layouts.\n```\nFollow for more." },
  });
  assert.deepEqual(tool.prompt, {
    title: "Design a settings page.", text: "Design a settings page.\n\nUse two layouts.",
    category: "general", version: 0,
  });
});

test("search finds the edited prompt by its title, body or category", () => {
  const source = { url: "https://x.com/i/status/2", detail: { promptText: "Write a summary." } };
  const edited = normalizeToolDetail({
    ...source, id: "design",
    prompt: { title: "Settings layout", text: "Use a compact inspector.", category: "design", version: 1 },
  });
  const unrelated = normalizeToolDetail({
    ...source, id: "writing",
    prompt: { title: "Design prompt title", text: "Design a prompt about travel.", category: "writing", version: 1 },
  });
  const index = buildSearchIndex([edited, unrelated]);
  assert.equal(edited.name, "Settings layout");
  for (const query of ["Settings layout", "compact inspector", "design prompt", "设计提示词"]) {
    assert.deepEqual(searchIndexedTools(index, query).map(tool => tool.id), ["design"], query);
  }
});
