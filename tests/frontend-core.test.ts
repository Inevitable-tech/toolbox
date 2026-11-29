import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeInput,
  canonicalizeUrl,
  splitLineRespectingUrlCommas,
} from "../lib/url-parser.ts";
import { buildSearchIndex, searchIndexedTools } from "../lib/search.ts";
import {
  normalizeProductEvent,
  normalizeToolDetail,
  normalizeToolSummary,
} from "../lib/api/client.ts";
import type { ToolSummary } from "../lib/types.ts";

test("canonicalizeUrl strips tracking params, normalizes www, and preserves product paths", () => {
  const a = canonicalizeUrl("https://www.linear.app/?utm_source=hn&ref=frontpage");
  const b = canonicalizeUrl("linear.app/");
  assert.equal(a.valid, true);
  assert.equal(b.valid, true);
  assert.equal(a.canonicalUrl, "https://linear.app");
  assert.equal(b.canonicalUrl, "https://linear.app");

  const docs = canonicalizeUrl("https://docs.google.com/document");
  const sheets = canonicalizeUrl("https://docs.google.com/spreadsheets");
  assert.notEqual(docs.canonicalUrl, sheets.canonicalUrl);
  assert.equal(docs.canonicalUrl, "https://docs.google.com/document");

  // Code filenames like next.js without protocol stay in search mode
  const codeTerm = canonicalizeUrl("next.js");
  assert.equal(codeTerm.valid, false);
});

test("ad landing URLs retain their destination and meaningful content selectors", () => {
  const base = "https://higgsfield.ai/explore";
  const ads = "utm_source=google&utm_medium=cpc&content=cid-23792784207_agi-193771123857_adi-806897268471_tid-kwd-1675269397839_dev-m_reg-9004379&wbraid=a&gbraid=b&gbraid=b&gad_source=1&gad_campaignid=23792784207&gclid=c";
  assert.equal(canonicalizeUrl(base + "?" + ads).canonicalUrl, base);
  const withFilters = base + "?content=tutorial&content=cid-12_agi-34_adi-56&q=voice&GAD_SOURCE=1";
  assert.equal(canonicalizeUrl(withFilters).canonicalUrl, base + "?content=tutorial&q=voice");
  assert.equal(canonicalizeUrl(base + "?content=cid-123").canonicalUrl, base + "?content=cid-123");
  const batch = analyzeInput(base + "?" + ads + "\n" + base, new Map());
  assert.equal(batch.bulk?.newCount, 1);
  assert.equal(batch.bulk?.duplicateCount, 1);
});

test("splitLineRespectingUrlCommas preserves internal path/query commas while splitting boundaries", () => {
  const tokens = splitLineRespectingUrlCommas(
    "https://example.com/map?coords=12,34, https://linear.app，raycast.com,https://a.com/x,y/page,notion.so"
  );
  assert.deepEqual(tokens, [
    "https://example.com/map?coords=12,34",
    "https://linear.app",
    "raycast.com",
    "https://a.com/x,y/page",
    "notion.so",
  ]);
});

test("analyzeInput counts new, existing, duplicate, and invalid items accurately (PRD example)", () => {
  const existing = new Map<string, { id: string; name: string }>([
    ["https://existing.app", { id: "t-existing", name: "Existing" }],
  ]);

  const input = [
    "linear.app",
    "",
    "https://www.linear.app/?utm_medium=social", // duplicate of linear.app
    "raycast.com，existing.app",
    "not a valid url",
  ].join("\n");

  const result = analyzeInput(input, existing);
  assert.equal(result.mode, "bulk-url");
  assert.ok(result.bulk);
  assert.equal(result.bulk.newCount, 2); // linear.app + raycast.com
  assert.equal(result.bulk.duplicateCount, 1);
  assert.equal(result.bulk.existingCount, 1);
  assert.equal(result.bulk.invalidCount, 1);
});

test("local search ranks exact name/domain first and stays well under 200ms p95 at 1,000 tools", () => {
  const sampleTools: ToolSummary[] = Array.from({ length: 1000 }, (_, i) => ({
    id: `tool-${i}`,
    name: i === 512 ? "听记本" : `Tool ${i}`,
    domain: i === 512 ? "tingjiben.app" : `tool-${i}.app`,
    canonicalUrl: i === 512 ? "https://tingjiben.app" : `https://tool-${i}.app`,
    aliases: i === 512 ? ["VoiceNote", "访谈录音"] : [`alias-${i}`],
    tagline: i === 512 ? "访谈逐字稿与原声定位工具" : `Productivity helper ${i}`,
    summary:
      i === 512
        ? "访谈结束后，研究员可以搜索关键词，点击逐字稿中的一句话回听原声。"
        : `General utility summary ${i}`,
    useCases: i === 512 ? ["研究员访谈核对原意"] : [`scenario ${i}`],
    features: i === 512 ? ["逐字稿搜索跳原声"] : [`feature ${i}`],
    screenshotUrl: null,
    screenshotCapturedAt: null,
    links: { website: `https://tool-${i}.app` },
    community: { status: "ready", sampleCount: 8, positiveRate: 62.5 },
    enrichmentStatus: "ready",
    collectedAt: new Date(Date.now() - i * 60_000).toISOString(),
  }));

  const index = buildSearchIndex(sampleTools);
  const byName = searchIndexedTools(index, "听记本");
  assert.equal(byName[0]?.id, "tool-512");

  const byScenario = searchIndexedTools(index, "回听原声");
  assert.equal(byScenario[0]?.id, "tool-512");

  // Measure 50 queries to verify p95 << 200ms
  const timings: number[] = [];
  for (let i = 0; i < 50; i++) {
    const start = performance.now();
    searchIndexedTools(index, i % 2 === 0 ? "逐字稿" : "tool-777.app");
    timings.push(performance.now() - start);
  }
  timings.sort((a, b) => a - b);
  const p95 = timings[Math.floor(timings.length * 0.95)];
  assert.ok(p95 < 200, `Expected p95 < 200ms, got ${p95.toFixed(2)}ms`);
});

test("API normalizers handle confirmed backend card, observations, and product-only events", () => {
  const card = normalizeToolSummary({
    id: "t1",
    url: "https://tingjiben.app",
    domain: "tingjiben.app",
    name: "听记本",
    description: "访谈录音逐字稿核对工具",
    bannerUrl: "https://cdn.example.com/banner.png",
    savedAt: "2026-11-24T10:00:00Z",
    lastCheckedAt: "2026-11-26T10:00:00Z",
    detail: {
      githubUrl: "https://github.com/acme/tingjiben",
      xUrl: "https://x.com/tingjiben",
      sourceUrl: "https://tingjiben.app",
      description: "详细说明",
      bannerUrl: "https://cdn.example.com/banner.png",
    },
    community: {
      status: "ready",
      sampleSize: 8,
      positiveRate: 0.625,
      counts: { positive: 5, negative: 2, mixed: 1, neutral: 0 },
      windowDays: 90,
      checkedAt: "2026-11-25T10:00:00Z",
    },
  });

  assert.equal(card.community.positiveRate, 62.5);
  assert.equal(card.community.sampleCount, 8);
  assert.equal(card.links.github, "https://github.com/acme/tingjiben");
  assert.equal(card.links.x, "https://x.com/tingjiben");

  const detail = normalizeToolDetail({
    id: "t1",
    url: "https://tingjiben.app",
    domain: "tingjiben.app",
    name: "听记本",
    community: {
      status: "ready",
      sampleSize: 8,
      positiveRate: 0.625,
      counts: { positive: 5, negative: 2, mixed: 1, neutral: 0 },
      windowDays: 90,
      checkedAt: "2026-11-25T10:00:00Z",
      observations: [
        {
          platform: "hn",
          author: "alice",
          date: "2026-11-10",
          url: "https://news.ycombinator.com/item?id=1",
          excerpt: "从搜索结果直接跳到原声，省去了拖动进度条找原话的时间。",
          sentiment: "positive",
        },
        {
          platform: "reddit",
          author: "bob",
          date: "2026-11-12",
          url: "https://reddit.com/r/test/1",
          excerpt: "多人同时发言时，逐字稿容易把话归给错误的人。",
          sentiment: "negative",
        },
        {
          platform: "github.com",
          author: "carol",
          date: "2026-11-14",
          url: "https://github.com/acme/tingjiben/issues/12",
          excerpt: "在 macOS 15 上接入本地模型后可以离线导出会议记录。",
          sentiment: "neutral",
        },
      ],
    },
  });

  assert.equal(detail.communityDetail.positives.length, 1);
  assert.equal(detail.communityDetail.negatives.length, 1);
  assert.equal(detail.communityDetail.neutral?.length, 1);
  assert.deepEqual(detail.communityDetail.platforms, ["Hacker News", "Reddit", "GitHub"]);
  assert.deepEqual(detail.communityDetail.platformCounts, [
    { platform: "Hacker News", count: 1 },
    { platform: "Reddit", count: 1 },
    { platform: "GitHub", count: 1 },
  ]);

  const featureEvent = normalizeProductEvent({
    id: "ev1",
    toolId: "t1",
    toolName: "听记本",
    title: "新增逐字稿导出",
    summary: "支持导出 Markdown 与 SRT 字幕",
    url: "https://tingjiben.app/changelog",
    kind: "feature",
    at: "2026-11-24T00:00:00Z",
    basis: "reported",
  });
  assert.ok(featureEvent);
  assert.equal(featureEvent.type, "feature");
  assert.equal(featureEvent.timePrecision, "reported");
  assert.equal(featureEvent.reportedAt, "2026-11-24T00:00:00Z");

  // Defensively strips any incident event
  const incidentEvent = normalizeProductEvent({
    id: "ev2",
    toolId: "t1",
    kind: "incident",
    summary: "Outage",
  });
  assert.equal(incidentEvent, null);
});

test("bilingual capability search keeps exact matches first and respects qualifiers", () => {
  const products = [
    { name: "Gallery", domain: "gallery.example", summary: "A curated gallery of designs" },
    { name: "设计集合站", domain: "named.example", summary: "" },
    { name: "Speech API", domain: "speech.example", summary: "Speech-to-text for meetings" },
  ].map((row, i) => normalizeToolSummary({ ...row, id: String(i), savedAt: "2026-01-01" }));
  const index = buildSearchIndex(products);
  const ids = (q: string) => searchIndexedTools(index, q).map(tool => tool.id);
  assert.deepEqual(ids("设计集合站"), ["1", "0"]);
  assert.deepEqual(ids("语音转文字"), ["2"]);
  assert.deepEqual(ids("voice transcription pricing"), []);
  assert.deepEqual(ids(""), ["0", "1", "2"]);
});

test("saved GitHub repositories show their own identity and preview", () => {
  const url = "https://github.com/emilkowalski/skills";
  const tool = normalizeToolDetail({ url, name: "GitHub", bannerUrl: "https://image.thum.io/get/old", detail: { websiteUrl: "https://aiforui.dev/skills" } });
  assert.equal(tool.name, "emilkowalski/skills");
  assert.equal(tool.screenshotUrl, "https://opengraph.githubassets.com/1/emilkowalski/skills");
  assert.equal(tool.links.github, url);
  assert.equal(tool.links.website, "https://aiforui.dev/skills");
  for (const other of [url + "/issues/1", "https://github.com/topics/design", "https://example.com/github.com/a/b"]) {
    const saved = normalizeToolSummary({ url: other, name: "Saved page" });
    assert.equal(saved.name, "Saved page");
    assert.equal(saved.links.website, other);
  }
});

test("NAV_LINKS points to the three fixed navigation destinations", async () => {
  const { NAV_LINKS } = await import("../lib/nav-links.ts");
  assert.deepEqual(
    NAV_LINKS.map((link) => link.url),
    ["https://aihot.news/", "http://poche.app/", "https://bidclub.ai/"]
  );
});
