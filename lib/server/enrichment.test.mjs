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
  assert.equal(banner, "https://image.thum.io/get/width/720/crop/640/wait/4/noanimate/https://example.com/tool");
  assert.equal(fetch.mock.calls[0].arguments[0], banner);
  fetch.mock.mockImplementation(async () => new Response(null, {status: 429}));
  assert.equal(await screenshot(new URL("https://example.com/tool")), null);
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
