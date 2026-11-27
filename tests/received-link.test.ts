import test from "node:test";
import assert from "node:assert/strict";
import { receivedLink } from "../lib/received-link.ts";
test("Android URL and text shares keep repository paths and strip tracking", () => {
  const url = "https://github.com/emilkowalski/skills";
  const cases: Record<string,string>[] = [{url:url+"?utm_source=share"}, {text:"看看这个 "+url}, {title:url}];
  for (const fields of cases) {
    assert.equal(receivedLink("#receive="+new URLSearchParams(fields)),url);
  }
  assert.equal(receivedLink("#receive=text=hello"), null);
  assert.equal(receivedLink("#other"), undefined);
});
