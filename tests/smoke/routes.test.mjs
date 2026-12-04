import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { encode } from "next-auth/jwt";
import postgres from "postgres";

const deployedUrl = process.env.SMOKE_BASE_URL;
const origin = new URL(deployedUrl || "http://127.0.0.1:3471").origin;
const toolId = "00000000-0000-0000-0000-000000000000";
const testCommit = "a".repeat(40);
const testSecret = randomBytes(32).toString("hex");
const testDatabase = process.env.TEST_DATABASE_URL;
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
      NEXTAUTH_SECRET: testSecret,
      DATABASE_URL: testDatabase,
      TOOLBOX_ALLOWED_EMAILS: "prompt-smoke@example.com",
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
  for (const path of ["/share/invalid", "/share/library/invalid"]) {
    const response = await request(path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    await response.body?.cancel();
  }
});

test("library share settings require an authenticated owner", async () => {
  for (const method of ["GET", "POST", "DELETE"]) {
    const response = await request("/api/library/share", { method, headers: { Origin: origin } });
    assert.equal(response.status, 401);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    await response.body?.cancel();
  }
});

test("one library share link follows saved tools until revoked", {
  skip: deployedUrl || !testDatabase ? "Requires a disposable migrated TEST_DATABASE_URL" : false,
}, async () => {
  const suffix = randomBytes(8).toString("hex");
  async function session(sub) {
    const token = await encode({ secret: testSecret, token: { sub, email: `${sub}@example.com` } });
    return { Origin: origin, Cookie: `next-auth.session-token=${token}` };
  }

  const headers = await session(`share-owner-${suffix}`);
  const other = await session(`other-owner-${suffix}`);
  const settings = "/api/library/share";
  const own = (path, method = "GET") => request(path, { method, headers });
  async function add(url, account = headers) {
    const result = await request("/api/tools", {
      method: "POST",
      headers: { ...account, "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    assert.equal(result.status, 201);
    return (await result.json()).tool.id;
  }
  async function read(path) {
    const result = await request(path);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control") || "", /no-store/);
    assert.equal(result.headers.get("referrer-policy"), "no-referrer");
    return result.text();
  }

  const first = `first-${suffix}.example.com`;
  const later = `later-${suffix}.example.com`;
  const privateLink = `private-${suffix}.example.com/invite/team`;
  const unrelated = `unrelated-${suffix}.example.com`;
  const privateNote = `personal note ${suffix}`;
  const initial = await own(settings);
  assert.equal(initial.status, 200);
  assert.deepEqual(await initial.json(), { path: null });

  const created = await own(settings, "POST");
  assert.equal(created.status, 200);
  const { path } = await created.json();
  assert.match(path, /^\/share\/library\/[\da-f-]+$/);
  assert.match(await read(path), /暂时没有可查看的工具/);
  const firstId = await add(`https://${first}`);
  const noteResponse = await request(`/api/tools/${firstId}/notes`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: privateNote }),
  });
  assert.equal(noteResponse.status, 201);
  await noteResponse.body?.cancel();
  await add(`https://${privateLink}`);
  await add(`https://${unrelated}`, other);
  assert.deepEqual(await (await request(settings, { headers: other })).json(), { path: null });
  assert.deepEqual(await (await request(settings, { method: "DELETE", headers: other })).json(), { path: null });

  const original = await read(path);
  assert.ok(original.includes(first));
  for (const hidden of [privateLink.split("/")[0], privateNote, unrelated, `share-owner-${suffix}`]) {
    assert.ok(!original.includes(hidden), hidden);
  }
  assert.deepEqual(await (await own(settings, "POST")).json(), { path });
  assert.deepEqual(await (await own(settings)).json(), { path });

  await add(`https://${later}`);
  assert.ok((await read(path)).includes(later));
  assert.equal((await own(`/api/tools/${firstId}`, "DELETE")).status, 200);
  assert.ok(!(await read(path)).includes(first));

  assert.deepEqual(await (await own(settings, "DELETE")).json(), { path: null });
  const revoked = await request(path);
  assert.equal(revoked.status, 404);
  assert.match(revoked.headers.get("cache-control") || "", /no-store/);
  assert.match(await revoked.text(), /分享链接无效或已关闭/);
  const reopened = await (await own(settings, "POST")).json();
  assert.notEqual(reopened.path, path);
  assert.ok((await read(reopened.path)).includes(later));
});

test("X links queue one import and keep customized prompts private", {
  skip: deployedUrl || !testDatabase ? "Requires a disposable migrated TEST_DATABASE_URL" : false,
}, async () => {
  const id = BigInt("0x" + randomBytes(7).toString("hex")).toString();
  async function session(sub, email) {
    const token = await encode({ secret: testSecret, token: { sub, email } });
    return { Origin: origin, Cookie: `next-auth.session-token=${token}`, "Content-Type": "application/json" };
  }
  const owner = await session(`prompt-owner-${id}`, "prompt-smoke@example.com");
  const other = await session(`prompt-reader-${id}`, "other@example.com");
  const save = (url, headers) => request("/api/tools", {
    method: "POST", headers, body: JSON.stringify({ url }),
  });
  const saved = await save(`https://twitter.com/example/status/${id}?s=20`, owner);
  assert.equal(saved.status, 201);
  const { tool } = await saved.json();
  assert.equal(tool.url, `https://x.com/i/status/${id}`);
  assert.equal((await save(`https://x.com/example/status/${id}/photo/1`, owner)).status, 200);
  assert.equal((await save(tool.url, other)).status, 201);

  const sql = postgres(testDatabase, { max: 1 });
  const original = "Write a summary.\n\nUse three bullets.";
  try {
    const jobs = await sql`SELECT kind FROM jobs WHERE product_id=${tool.id}`;
    assert.deepEqual(jobs.map(row => row.kind), ["metadata"]);
  } finally {
    await sql.end();
  }

  const path = `/api/tools/${tool.id}`;
  const edit = (prompt, headers = owner) => request(path, {
    method: "PATCH", headers, body: JSON.stringify(prompt),
  });
  const draft = { title: "Private Design Brief", text: "Use two bullets.", category: "design", version: 0 };
  const edited = await edit(draft);
  assert.equal(edited.status, 200);
  assert.deepEqual((await edited.json()).tool.prompt, { ...draft, version: 1 });
  assert.equal((await edit(draft)).status, 409);
  assert.equal((await edit({ ...draft, version: 1, category: "unknown" })).status, 400);
  // The import may finish after the user has already edited the bookmark.
  const importDb = postgres(testDatabase, { max: 1 });
  try {
    await importDb`UPDATE products SET detail=${importDb.json({ promptText: original })} WHERE id=${tool.id}`;
  } finally {
    await importDb.end();
  }
  const mine = await (await request(path, { headers: owner })).json();
  const theirs = await (await request(path, { headers: other })).json();
  assert.equal(mine.tool.detail.promptText, original);
  assert.deepEqual(mine.tool.prompt, { ...draft, version: 1 });
  assert.deepEqual(mine.notes, []);
  assert.equal(theirs.tool.detail.promptText, original);
  assert.equal(theirs.tool.prompt, null);
  assert.deepEqual(theirs.notes, []);
  const catalog = await (await request("/api/tools", { headers: owner })).json();
  assert.deepEqual(catalog.tools.find(entry => entry.id === tool.id).prompt, { ...draft, version: 1 });
  const share = await request("/api/library/share", { method: "POST", headers: owner });
  assert.equal(share.status, 200);
  const publicPage = await request((await share.json()).path);
  assert.equal(publicPage.status, 200);
  assert.ok(!(await publicPage.text()).includes(draft.title));
});
