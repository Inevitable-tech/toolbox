import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { consumeShareReceipt, receivedLink } from "../lib/received-link.ts";
import { shareReceiptResponse } from "../lib/server/share-receipt.ts";
test("Android URL and text shares keep repository paths and strip tracking", () => {
  const url = "https://github.com/emilkowalski/skills";
  const cases: Record<string,string>[] = [{url:url+"?utm_source=share"}, {text:"看看这个 "+url}, {title:url}];
  for (const fields of cases) {
    assert.equal(receivedLink("#receive="+new URLSearchParams(fields)),url);
  }
  assert.equal(receivedLink("#receive=text=hello"), null);
  assert.equal(receivedLink("#other"), undefined);
});

test("a trusted Android share authorizes only its own link and can be consumed once", async () => {
  const url = "https://github.com/emilkowalski/skills";
  for (const [site, destination] of [["none", "document"], ["same-origin", "empty"]]) {
    const request = new Request("https://toolbox.test/receive", {
      method: "POST",
      headers: { "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": destination },
    });
    const fragment = new URLSearchParams({ url, title: "</script><script>throw 'injected'</script>" });
    const response = shareReceiptResponse(request, fragment);
    assert.equal(response.status, 200);
    const html = await response.text();
    const script = html.match(/<script nonce="[^"]+">([^<]+)<\/script>/)?.[1];
    assert.ok(script);
    let path = "";
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    };
    runInNewContext(script, { sessionStorage: storage, location: { replace: (next: string) => { path = next; } } });
    const hash = new URL(path, request.url).hash;
    assert.equal(receivedLink(hash), url);
    assert.equal(consumeShareReceipt(hash.replace("github.com", "example.com"), storage), false);
    assert.equal(consumeShareReceipt(hash, storage), true);
    assert.equal(consumeShareReceipt(hash, storage), false);
  }
});

test("a web form or framed navigation can only open a manual draft", () => {
  for (const [site, destination] of [["cross-site", "document"], ["same-site", "document"], ["same-origin", "iframe"], ["", "document"]]) {
    const request = new Request("https://toolbox.test/receive", {
      method: "POST",
      headers: { "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": destination },
    });
    const fragment = new URLSearchParams({ url: "https://example.com" });
    const response = shareReceiptResponse(request, fragment);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "/#receive=" + fragment);
  }
});
