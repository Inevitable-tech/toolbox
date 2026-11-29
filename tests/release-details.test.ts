import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProductEvent } from "../lib/api/client.ts";
import { releaseDetails } from "../lib/server/release-details.ts";

test("a version-only event gets a change headline and keeps the original title", () => {
  const image = "https://assets.example.com/workspace.png";
  const video = "https://assets.example.com/demo.mp4";
  const demo = "https://example.com/demo";
  const presentation = releaseDetails(JSON.stringify({
    headline: "支持保存工作区筛选条件",
    changes: ["新增工作区筛选条件保存功能。", "修复筛选结果刷新问题。"],
    image,
    video,
    demo,
  }), `![Workspace](${image}) [Video](${video}) [Try it](${demo})`);
  const event = normalizeProductEvent({ title: "Example v1.2.3", presentation });
  assert.equal(event?.title, "支持保存工作区筛选条件");
  assert.equal(event?.releaseTitle, "Example v1.2.3");
  assert.deepEqual(event?.changes, ["新增工作区筛选条件保存功能。", "修复筛选结果刷新问题。"]);
  assert.equal(event?.image, image);
  assert.equal(event?.video, video);
  assert.equal(event?.demo, demo);
});

test("media must appear as a complete URL in the source and legacy metadata still works", () => {
  const presentation = releaseDetails({
    headline: "v1.2.3",
    changes: [],
    image: "https://assets.example.com/workspace.png",
    video: "https://unknown.example.com/demo.mp4",
  }, "![Workspace](https://assets.example.com/workspace.png?raw=true)");
  assert.deepEqual(presentation, {});
  const legacy = normalizeProductEvent({
    title: "Example v1.2.3",
    presentation: { title: "人工编辑标题", image: "https://example.com/workspace.png" },
  });
  assert.equal(legacy?.title, "人工编辑标题");
  assert.equal(legacy?.image, "https://example.com/workspace.png");
  assert.deepEqual(legacy?.changes, []);
  assert.equal(releaseDetails("invalid JSON", "Release source"), null);
});
