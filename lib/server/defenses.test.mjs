import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { boundedBody, canonical, auth } = load("./base.ts");
const { canonicalizeUrl } = load("../url-parser.ts");
const { isPublicTarget } = load("./public-target.ts");

test("public sharing and enrichment reject private or malformed saved URLs", () => {
  for (const url of ["https://example.com/", "https://example.com/docs/guide", "https://github.com/org/repo"]) {
    assert.equal(isPublicTarget(url), true, url);
  }
  for (const url of [
    "https://example.com/?token=example",
    "https://example.com/#example",
    "https://example.com/%73hare/example",
    "https://example.com/%zz",
    "https://example.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "https://name:password@example.com/",
    "http://service.internal/",
  ]) {
    assert.equal(isPublicTarget(url), false, url);
  }
});

test("browser and server use the same public URL identity", () => {
  const input = "https://www.github.com/Org/Repo.git/?ref=campaign#section";
  assert.equal(canonical(input).href, canonicalizeUrl(input).canonicalUrl);
  assert.equal(canonical(input).href, "https://github.com/org/repo");
  for (const url of ["https://name:password@example.com", "https://service.internal", "https://example.com:8010"]) {
    assert.equal(canonicalizeUrl(url).valid, false);
    assert.throws(() => canonical(url));
  }
});

test("stream reader enforces the byte limit without a length header", async () => {
  const req = new Response(new Uint8Array(9));
  await assert.rejects(boundedBody(req, 8), { status: 413 });
  assert.equal((await boundedBody(new Response("abcd"), 4)).toString(), "abcd");
});

test("Google registration requires verification and accepts new accounts", async () => {
  const old = process.env.TOOLBOX_ALLOWED_EMAILS;
  process.env.TOOLBOX_ALLOWED_EMAILS = "person@example.org";
  try {
    const signIn = (email, verified) => auth.callbacks.signIn({ user: { email }, profile: { email_verified: verified } });
    assert.equal(await signIn("PERSON@example.org", true), true);
    assert.equal(await signIn("person@example.org", false), false);
    assert.equal(await signIn("someone@example.org", true), true);
  } finally {
    if (old === undefined) delete process.env.TOOLBOX_ALLOWED_EMAILS;
    else process.env.TOOLBOX_ALLOWED_EMAILS = old;
  }
});
