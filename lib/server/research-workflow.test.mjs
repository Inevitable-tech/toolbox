import test from "node:test";
import assert from "node:assert/strict";
import { research, useWorkflow } from "./research-workflow.ts";
import { brief } from "./enrichment.ts";

const url = "https://example.com/product";
const text = "Exports synchronized captions.";
const product = { url, name: "Example" };
function model(reply) {
  return {
    specificationVersion: "v2",
    provider: "fixture",
    modelId: "fixture",
    supportedUrls: {},
    async doGenerate(options) {
      const content = reply(options);
      return {
        content,
        finishReason: content[0].type === "tool-call" ? "tool-calls" : "stop",
        usage: {},
        warnings: [],
      };
    },
  };
}
const call = (id, source) => ({
  type: "tool-call",
  toolCallId: id,
  toolName: "readEvidence",
  input: JSON.stringify({ source }),
});
const answer = (data) => [{ type: "text", text: JSON.stringify(data) }];

test("agent reads official evidence once and only grounded draft passages survive", async () => {
  let turns = 0,
    reads = 0;
  const result = await research(
    "metadata",
    product,
    async (source) => {
      reads++;
      assert.equal(source, "official");
      return [{ url, text }];
    },
    model((options) => {
      assert.equal(options.tools[0].name, "readEvidence");
      if (!turns++) return [call("a", "official"), call("b", "official")];
      assert.match(JSON.stringify(options.prompt), /Exports synchronized captions/);
      return answer([{ url, description: text, features: ["Invented feature"], useCases: [] }]);
    }),
  );
  assert.equal(reads, 1);
  assert.deepEqual(brief(result.pages[0].text, result.pages[0].summary), {
    description: text,
    features: [],
    useCases: [],
  });
});

test("metadata returns the fetched homepage URL and its grounded brief", async () => {
  const homepage = "https://example.com/";
  const description = "Example creates captions for videos.";
  const feature = "Exports synchronized captions.";
  const useCase = "Editors can add captions to interviews.";
  let turns = 0;
  const result = await research(
    "metadata",
    { url: homepage, name: "Example" },
    async () => [{ url: homepage, text: [description, feature, useCase].join("\n") }],
    model(() => turns++ ? answer([{
      url: "https://example.com",
      description,
      features: [feature],
      useCases: [useCase],
    }]) : [call("a", "official")]),
  );
  const page = result.pages.find(page => page.url === homepage);
  assert.ok(page);
  assert.deepEqual(brief(page.text, page.summary), {
    description,
    features: [feature],
    useCases: [useCase],
  });
});

test("empty scoped reads and upstream failures produce different outcomes", async () => {
  const run = (read) => {
    let turns = 0;
    return research(
      "feedback",
      product,
      read,
      model(() => (turns++ ? answer([]) : [call("a", "community")])),
    );
  };
  const empty = await run(async () => [{ url, text }]);
  assert.equal(empty.pages[0].url, url);
  assert.deepEqual(empty.unavailableSources, []);
  await assert.rejects(
    run(async () => {
      throw Error("fixture provider offline");
    }),
    /fixture provider offline/,
  );
  assert.equal(useWorkflow({}), false);
  assert.equal(useWorkflow({ TOOLBOX_ENRICHMENT_MODE: "exa", TOOLBOX_AI_API_KEY: "fixture" }), false);
});

test("configured chat provider sends the literal model and consumes tool results", async (t) => {
  const previous = {};
  for (const [key, value] of Object.entries({
    TOOLBOX_AI_BASE_URL: "https://fixture.invalid/v1",
    TOOLBOX_AI_MODEL: "cx/gpt-6-luna",
    TOOLBOX_AI_API_KEY: "fixture",
  })) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (requestUrl, init) => {
    assert.equal(String(requestUrl), "https://fixture.invalid/v1/chat/completions");
    const body = JSON.parse(init.body);
    assert.equal(body.model, "cx/gpt-6-luna");
    assert.ok(body.tools.some((tool) => tool.function.name === "readEvidence"));
    const first = requests++ === 0;
    if (!first)
      assert.match(body.messages.find((m) => m.role === "tool").content, /Exports synchronized captions/);
    const message = first
      ? {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              type: "function",
              id: "call1",
              function: { name: "readEvidence", arguments: '{"source":"official"}' },
            },
          ],
        }
      : {
          role: "assistant",
          content: JSON.stringify([{ url, description: text, features: [], useCases: [] }]),
        };
    return Response.json({
      id: "fixture",
      model: body.model,
      created: 1,
      choices: [{ index: 0, message, finish_reason: first ? "tool_calls" : "stop" }],
    });
  });
  const result = await research("metadata", product, async () => [{ url, text }]);
  assert.equal(JSON.parse(result.pages[0].summary).description, text);
  assert.equal(requests, 2);
});
