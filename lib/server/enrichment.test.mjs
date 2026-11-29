import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { brief, productBriefSource, retainProductBrief, review, screenshot, selectProductBrief } from "./enrichment.ts";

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
  const artwork = await sharp({
    create: { width: 720, height: 384, channels: 3, background: "#386bce" },
  }).composite([{
    input: { create: { width: 480, height: 180, channels: 3, background: "#ffffff" } },
  }]).png().toBuffer();
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(artwork, {headers: {"content-type":"image/png"}}));
  assert.equal(await screenshot(new URL("https://example.com/?token=private")), null);
  assert.equal(fetch.mock.callCount(), 0);
  const banner = await screenshot(new URL("https://example.com/tool"));
  assert.equal(banner, "https://image.thum.io/get/width/720/crop/640/wait/4/noanimate/https://example.com/tool");
  assert.equal(fetch.mock.calls[0].arguments[0], banner);
  fetch.mock.mockImplementation(async () => new Response(null, {status: 429}));
  assert.equal(await screenshot(new URL("https://example.com/tool")), null);
  fetch.mock.mockImplementation(async () => new Response("unreadable", {headers: {"content-type":"image/png"}}));
  assert.equal(await screenshot(new URL("https://example.com/tool")), null);
});

test("capture discards Observable's browser verification image instead of saving its URL", async t => {
  const challenge = await readFile(new URL("../../tests/fixtures/website-browser-verification.png", import.meta.url));
  t.mock.method(globalThis, "fetch", async () => new Response(challenge, {headers: {"content-type":"image/png"}}));
  assert.equal(await screenshot(new URL("https://observablehq.com/")), null);
});

test("repository issues retain the reporting author and body and exclude pull requests", async t => {
  const { githubThreads, repository } = await import("./community.ts");
  const issue = {html_url:"https://github.com/org/tool/issues/8", title:"Observed on Android", body:"Voice input never starts.", created_at:"2026-11-25", user:{login:"caller", type:"User"}};
  t.mock.method(globalThis, "fetch", async () => Response.json([issue, {...issue, pull_request:{}}, {...issue, category:{is_announcement:true}}]));
  assert.equal(repository("https://github.com/org/tool"), "org/tool");
  assert.equal(repository("https://github.com.attacker.example/org/tool"), undefined);
  const rows = await githubThreads("org/tool","issues","2026-10-01");
  assert.deepEqual(rows.map(r=>[r.author,r.publishedDate,r.text]), [["caller","2026-11-25",issue.title+"\n\n"+issue.body]]);
});

test("a grounded symptom identifies observed use even when the separate firsthand excerpt is paraphrased", () => {
  const text = "Mika never opened the microphone on my phone.";
  assert.equal(review(text, {firsthand:"I tested it",drawback:text}, ["Mika"]).excerpt,text);
  assert.equal(review(text, {firsthand:"",drawback:text}, ["Mika"]),null);
});

test("DEV uses original author, body and publication date and excludes vendor posts", async t => {
  const {originalDevPost} = await import("./community.ts");
  const url = "https://dev.to/ji_ai/endpointing";
  const article = {url,user:{username:"ji_ai"},body_markdown:"My Deepgram endpointing was set to 300.",published_at:"2026-09-26"};
  const request = t.mock.method(globalThis,"fetch",async()=>Response.json(article));
  const result = await originalDevPost({url,author:"Report Abuse"},"deepgram");
  assert.deepEqual([result.author,result.text,result.publishedDate],["ji_ai",article.body_markdown,article.published_at]);
  request.mock.mockImplementation(async()=>Response.json({...article,organization:{username:"deepgram"}}));
  assert.equal(await originalDevPost({url},"deepgram"),null);
});

test("SDK discovery verifies the organization website and prefers independently reproduced issues", async t => {
  const {organizationIssues} = await import("./community.ts");
  const issue = {user:{login:"MagsMagnoli",type:"User"},author_association:"CONTRIBUTOR",body:"This was first observed using @deepgram/sdk@5.4.0, then reproduced directly over HTTP without the SDK.",created_at:"2026-10-07",title:"Does smart_format=true intentionally override measurements=true?",html_url:"https://github.com/deepgram/deepgram-js-sdk/issues/568"};
  const request=t.mock.method(globalThis,"fetch",async url=>Response.json(String(url).includes("/orgs/")?{blog:"https://www.deepgram.com"}:{items:[{...issue,body:"Deepgram suggestion"},issue,{...issue,user:{login:"deepgram-robot",type:"User"}},{...issue,user:{login:"staff",type:"User"},author_association:"MEMBER"}]}));
  assert.deepEqual((await organizationIssues("deepgram","deepgram.com","2026-08-29")).map(i=>i.text),[issue.body]);
  request.mock.mockImplementation(async()=>Response.json({blog:"https://deepgram.com.example.org"}));
  assert.deepEqual(await organizationIssues("deepgram","deepgram.com","2026-08-29"),[]);
});

test("Cobalt enrichment replaces the captured browser warning with a grounded About brief", async () => {
  const home = new URL("https://cobalt.tools/");
  const about = "https://cobalt.tools/about/general";
  const badFeature = "cobalt uses javascript for api requests and ui interactions";
  const badDescription = "you can still navigate around cobalt, but most functionality won't work.";
  const warning = badFeature + ", but it's not available in your browser. " + badDescription;
  const description = "cobalt helps you save anything from your favorite websites: video, audio, photos or gifs.";
  const feature = "cobalt processes media directly on your device.";
  const page = {
    url: home.href,
    text: "cobalt\n\n" + warning,
    summary: JSON.stringify({ description: badDescription, features: [badFeature], useCases: [] }),
  };
  // This is the draft that produced the reported card. Exact matching alone accepted it.
  assert.deepEqual(brief(page.text, page.summary), { description: null, features: [], useCases: [] });

  const result = await selectProductBrief(page, async function* () {
    const source = productBriefSource(home, [
      { url: home.href },
      { url: "https://elsewhere.example/about/general" },
      { url: "https://cobalt.tools/settings/local" },
      { url: "https://cobalt.tools/about?token=private" },
      { url: about },
    ]);
    assert.equal(source?.href, about);
    yield {
      url: about,
      text: [warning, description, feature].join("\n\n"),
      summary: JSON.stringify({ description, features: [badFeature, feature, "Unsupported feature"], useCases: [] }),
    };
  });

  assert.deepEqual(result, { description, features: [feature], useCases: [], sourceUrl: about });
});

test("a complete product brief saves the original source and skips discovery", async () => {
  const url = "https://example.com/";
  const description = "Record and transcribe meetings.";
  const feature = "Export captions in six languages.";
  const useCase = "Generate captions after an interview.";
  const result = await selectProductBrief({
    url,
    text: [description, feature, useCase].join("\n"),
    summary: JSON.stringify({ description, features: [feature], useCases: [useCase] }),
  }, () => assert.fail("a complete brief does not need another page"));
  assert.deepEqual(result, { description, features: [feature], useCases: [useCase], sourceUrl: url });
});

test("a missing use case triggers discovery through incomplete linked evidence to an official product page", async () => {
  const home = new URL("https://example.com/");
  const about = { url: "https://example.com/about_us" };
  const pro = { url: "https://example.com/pro" };
  assert.equal(productBriefSource(home, [about])?.href, about.url);
  assert.equal(productBriefSource(home, [{ url: pro.url + "?token=secret" }, pro])?.href, pro.url);

  const description = "Find website design inspiration.";
  const feature = "Filter websites by industry.";
  const useCase = "Save references to a board for each client project.";
  const makePage = (url, features, useCases) => ({
    url,
    text: [description, ...features, ...useCases].join("\n"),
    summary: JSON.stringify({ description, features, useCases }),
  });
  const result = await selectProductBrief(makePage(home.href, [feature], []), async function* () {
    yield makePage(about.url, [], []);
    yield makePage(pro.url, [feature], [useCase]);
    assert.fail("discovery should stop at a complete brief");
  });
  assert.deepEqual(result, { description, features: [feature], useCases: [useCase], sourceUrl: pro.url });
});

test("metadata refresh retains richer saved evidence and keeps one source per brief", () => {
  const sourceUrl = "https://example.com/pro";
  const saved = { description: "Design inspiration.", features: ["Filters", "Boards"], useCases: ["Plan a website."], sourceUrl };
  const partial = { description: null, features: ["Filters"], useCases: [], sourceUrl };
  assert.deepEqual(retainProductBrief(saved, partial), saved);

  const updated = { ...partial, description: "Browse website designs.", useCases: ["Collect portfolio references."] };
  assert.deepEqual(retainProductBrief(saved, updated), { ...updated, features: saved.features });
  assert.deepEqual(retainProductBrief(saved, { ...updated, sourceUrl: "https://example.com/" }), saved);
  assert.deepEqual(retainProductBrief({}, updated), updated);
});
