import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const deployedUrl = process.env.SMOKE_BASE_URL;
const origin = new URL(deployedUrl || "http://127.0.0.1:3471").origin;
const toolId = "00000000-0000-0000-0000-000000000000";
const testCommit = "a".repeat(40);
let server;

function request(path, options) {
  return fetch(new URL(path, origin), {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    ...options,
  });
}

before(async () => {
  if (deployedUrl) return;
  server = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port,
  ], {
    env: {
      PATH: process.env.PATH,
      NEXTAUTH_URL: origin,
      NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
      RAILWAY_GIT_COMMIT_SHA: testCommit,
    },
    stdio: "inherit",
  });

  for (let attempt = 0; attempt < 40; attempt++) {
    assert.equal(server.exitCode, null, "Built server exited before becoming ready");
    const response = await request("/api/session").catch(() => null);
    if (response) {
      await response.body?.cancel();
      return;
    }
    await delay(250);
  }
  assert.fail("Built server did not become ready");
});

after(() => server?.kill());

test("health reports only the live commit and disables caching", async () => {
  const response = await request("/api/health");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const result = await response.json();
  assert.match(result.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(result, { commit: process.env.EXPECTED_COMMIT ?? (deployedUrl ? result.commit : testCommit) });
});

test("library, feed and navigation pages serve HTML", async () => {
  for (const path of ["/", "/feed", "/nav"]) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type") || "", /text\/html/, path);
    await response.body?.cancel();
  }
});

test("PWA exposes the share target and service worker", async () => {
  const manifest = await request("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  assert.equal((await manifest.json()).share_target.action, "/receive");
  const worker = await request("/sw.js");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("cache-control") || "", /no-store/);
  await worker.body?.cancel();
});

test("guest session and private routes expose no account data", async () => {
  const session = await request("/api/session");
  assert.equal(session.status, 200);
  const { user, owner } = await session.json();
  assert.equal(user, null);
  assert.equal(owner, null);
  for (const path of ["/api/tools", `/api/tools/${toolId}`, `/api/tools/${toolId}/notes`, "/api/feed", "/api/internal/worker"]) {
    const response = await request(path);
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get("cache-control") || "", /no-store/, path);
    await response.body?.cancel();
  }
  const share = await request(`/api/tools/${toolId}/share`, { method: "POST", headers: { Origin: origin } });
  assert.equal(share.status, 401);
  await share.body?.cancel();
});

test("invalid public share links return a private 404", async () => {
  const response = await request("/share/invalid");
  assert.equal(response.status, 404);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  await response.body?.cancel();
});
