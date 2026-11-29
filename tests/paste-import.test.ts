import assert from "node:assert/strict";
import test from "node:test";
import { accountGuard } from "../lib/offline/account-guard.ts";
import { receivedLink } from "../lib/received-link.ts";
import {
  classifyClipboardPaste,
  executePasteImport,
  executePasteUndo,
  formatImportToast,
  formatUndoToast,
  timestampsMatch,
  type PasteAddOutcome,
  type PendingSyncSettlement,
  type SavedToolUndoCheck,
} from "../lib/paste-import.ts";

test("classifyClipboardPaste directly imports single URL and pure URL lists, while preserving ordinary text and mid-text editing", () => {
  const saved = new Map([
    ["https://existing.app", { id: "t-existing", name: "Existing App" }],
  ]);
  const pending = new Map([
    ["https://queued.app", { canonicalUrl: "https://queued.app", domain: "queued.app" }],
  ]);

  // 1. Single valid URL into empty input -> direct import
  const single = classifyClipboardPaste({
    pastedText: "  https://www.linear.app/?utm_source=hn  \n",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: saved,
    existingPendingByCanonical: pending,
  });
  assert.equal(single.kind, "import");
  assert.equal(single.isBulk, false);
  assert.equal(single.targets.length, 1);
  assert.equal(single.targets[0].canonicalUrl, "https://linear.app");

  // 2. Replacing fully selected text with a URL -> direct import
  const replaced = classifyClipboardPaste({
    pastedText: "github.com/vercel/next.js",
    currentValue: "old search query",
    selectionStart: 0,
    selectionEnd: "old search query".length,
    existingSavedByCanonical: saved,
    existingPendingByCanonical: pending,
  });
  assert.equal(replaced.kind, "import");
  assert.equal(replaced.targets[0].canonicalUrl, "https://github.com/vercel/next.js");

  // 3. Pasting mid-text into an existing search query -> passthrough (do not hijack)
  const midText = classifyClipboardPaste({
    pastedText: "https://linear.app",
    currentValue: "对比 ",
    selectionStart: 3,
    selectionEnd: 3,
    existingSavedByCanonical: saved,
    existingPendingByCanonical: pending,
  });
  assert.equal(midText.kind, "passthrough");

  // 4. Ordinary text, code filename, prose with URL -> passthrough
  for (const text of [
    "访谈录音逐字稿",
    "next.js",
    "README.md",
    "看看 https://linear.app 好不好用",
    "linear.app，帮我找类似的效率工具",
    "http://localhost:3000",
  ]) {
    const res = classifyClipboardPaste({
      pastedText: text,
      currentValue: "",
      selectionStart: 0,
      selectionEnd: 0,
      existingSavedByCanonical: saved,
      existingPendingByCanonical: pending,
    });
    assert.equal(res.kind, "passthrough", `Expected passthrough for: ${text}`);
  }

  // 5. Pure multi-URL list with blank lines, Chinese/English commas, internal URL commas, dupes, existing, pending
  const pureBulk = classifyClipboardPaste({
    pastedText: [
      "https://example.com/map?coords=12,34, linear.app",
      "",
      "https://www.linear.app/?utm_medium=social",
      "existing.app，queued.app",
    ].join("\n"),
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: saved,
    existingPendingByCanonical: pending,
  });
  assert.equal(pureBulk.kind, "import");
  assert.equal(pureBulk.isBulk, true);
  assert.deepEqual(
    pureBulk.targets.map((t) => t.canonicalUrl),
    ["https://example.com/map?coords=12%2C34", "https://linear.app"]
  );
  assert.equal(pureBulk.alreadySaved.length, 1);
  assert.equal(pureBulk.alreadySaved[0].canonicalUrl, "https://existing.app");
  assert.equal(pureBulk.alreadyQueued.length, 1);
  assert.equal(pureBulk.alreadyQueued[0].canonicalUrl, "https://queued.app");
  assert.equal(pureBulk.duplicateInPasteCount, 1);

  // 6. Mixed list containing invalid line -> passthrough to bulk review panel
  const mixedInvalid = classifyClipboardPaste({
    pastedText: "linear.app\nnot a valid url\nraycast.com",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: saved,
    existingPendingByCanonical: pending,
  });
  assert.equal(mixedInvalid.kind, "passthrough");
});

test("a copied Android share already in the library or offline queue is excluded from the import offer", () => {
  const shared = receivedLink("#receive=" + new URLSearchParams({ text: "Shared https://github.com/emilkowalski/skills?utm_source=android" }));
  assert.ok(shared);
  const copied = "https://github.com/emilkowalski/skills?utm_source=clipboard";
  const classify = (saved: boolean, pastedText: string) => classifyClipboardPaste({
    pastedText,
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: saved ? new Map([[shared, { id: "from-share", name: "Skills" }]]) : new Map(),
    existingPendingByCanonical: saved ? new Map() : new Map([[shared, { canonicalUrl: shared, domain: "github.com" }]]),
  });

  for (const saved of [true, false]) {
    const duplicate = classify(saved, copied);
    assert.equal(duplicate.kind, "import");
    assert.deepEqual(duplicate.targets, []);
    const mixed = classify(saved, copied + "\nhttps://example.com");
    assert.equal(mixed.kind, "import");
    assert.deepEqual(mixed.targets.map((target) => target.canonicalUrl), ["https://example.com"]);
  }
});

test("executePasteImport tracks ONLY newly saved or newly queued items for undo and formats Chinese PRD copy", async () => {
  accountGuard.resetForTesting();
  const scope = accountGuard.activate("user-a");

  // PRD 39 example: 2 new URLs + 1 duplicate -> 「已添加 2 个工具」 + 「撤销」
  const plan = classifyClipboardPaste({
    pastedText: "linear.app\nhttps://www.linear.app/?utm_source=x\nraycast.com",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: new Map(),
    existingPendingByCanonical: new Map(),
  });
  assert.equal(plan.kind, "import");

  const summary = await executePasteImport(
    plan,
    { operationId: "op-1", userId: scope.accountId, epoch: scope.epoch, signal: scope.signal },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      addToolByUrl: async (rawUrl): Promise<PasteAddOutcome> => {
        if (rawUrl.includes("linear")) {
          return {
            ok: true,
            created: true,
            tool: {
              id: "t-linear",
              name: "Linear",
              canonicalUrl: "https://linear.app",
              collectedAt: "2026-11-27T01:00:00.000Z",
            },
          };
        }
        return {
          ok: true,
          created: true,
          tool: {
            id: "t-raycast",
            name: "Raycast",
            canonicalUrl: "https://raycast.com",
            collectedAt: "2026-11-27T01:00:01.000Z",
          },
        };
      },
    }
  );

  assert.equal(summary.newlySaved.length, 2);
  assert.equal(summary.undoItems.length, 2);
  const toast = formatImportToast(summary);
  assert.equal(toast.text, "已添加 2 个工具");
  assert.equal(toast.canUndo, true);
  assert.equal(toast.undoLabel, "撤销");

  // Stale local cache where server returns created: false + partial failure on another URL
  const mixedPlan = classifyClipboardPaste({
    pastedText: "a.app\nb.app\nc.app",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: new Map(),
    existingPendingByCanonical: new Map(),
  });
  assert.equal(mixedPlan.kind, "import");

  const mixedSummary = await executePasteImport(
    mixedPlan,
    { operationId: "op-2", userId: scope.accountId, epoch: scope.epoch, signal: scope.signal },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      addToolByUrl: async (rawUrl): Promise<PasteAddOutcome> => {
        if (rawUrl.includes("a.app")) {
          return {
            ok: true,
            created: true,
            tool: {
              id: "t-a",
              name: "A",
              canonicalUrl: "https://a.app",
              collectedAt: "2026-11-27T01:01:00.000Z",
            },
          };
        }
        if (rawUrl.includes("b.app")) {
          // Already existed on server (stale local cache) -> must NEVER enter undoItems
          return {
            ok: true,
            created: false,
            tool: {
              id: "t-b",
              name: "B",
              canonicalUrl: "https://b.app",
              collectedAt: "2026-11-01T00:00:00.000Z",
            },
          };
        }
        return { ok: false, error: "请求过于频繁" };
      },
    }
  );

  assert.equal(mixedSummary.newlySaved.length, 1);
  assert.equal(mixedSummary.alreadySaved.length, 1);
  assert.equal(mixedSummary.failed.length, 1);
  assert.deepEqual(
    mixedSummary.undoItems.map((u) => u.canonicalUrl),
    ["https://a.app"]
  );
  const mixedToast = formatImportToast(mixedSummary);
  assert.equal(mixedToast.text, "已添加 1 个工具，1 个已收藏，1 个失败");
  assert.equal(mixedToast.canUndo, true);
  assert.equal(mixedToast.tone, "warning");

  // Single already-saved URL -> 「已收藏」, no undo
  const existingSingle = classifyClipboardPaste({
    pastedText: "https://existing.app",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: new Map([
      ["https://existing.app", { id: "t-ex", name: "Existing" }],
    ]),
    existingPendingByCanonical: new Map(),
  });
  assert.equal(existingSingle.kind, "import");
  const existingSummary = await executePasteImport(
    existingSingle,
    { operationId: "op-3", userId: scope.accountId, epoch: scope.epoch, signal: scope.signal },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      addToolByUrl: async () => {
        throw new Error("Should not submit pre-existing URL");
      },
    }
  );
  const existingToast = formatImportToast(existingSummary);
  assert.equal(existingToast.canUndo, false);
  assert.ok(existingToast.text.includes("已收藏"));

  accountGuard.resetForTesting();
});

test("executePasteImport aborts immediately on account switch/logout via accountId+epoch+signal", async () => {
  accountGuard.resetForTesting();
  const scopeA = accountGuard.activate("user-a");

  const plan = classifyClipboardPaste({
    pastedText: "one.app\ntwo.app\nthree.app\nfour.app\nfive.app",
    currentValue: "",
    selectionStart: 0,
    selectionEnd: 0,
    existingSavedByCanonical: new Map(),
    existingPendingByCanonical: new Map(),
  });
  assert.equal(plan.kind, "import");

  const calledUrls: string[] = [];
  const summary = await executePasteImport(
    plan,
    {
      operationId: "op-switch",
      userId: scopeA.accountId,
      epoch: scopeA.epoch,
      signal: scopeA.signal,
    },
    {
      concurrency: 1,
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      addToolByUrl: async (rawUrl, opts): Promise<PasteAddOutcome> => {
        calledUrls.push(rawUrl);
        assert.equal(opts?.accountId, "user-a");
        assert.equal(opts?.epoch, scopeA.epoch);
        assert.equal(opts?.signal, scopeA.signal);
        // Simulate switching to user-b during the first request
        accountGuard.activate("user-b");
        return { ok: false, aborted: true, accountMismatch: true };
      },
    }
  );

  assert.equal(calledUrls.length, 1);
  assert.equal(summary.abortedDueToAccountChange, true);
  assert.equal(summary.undoItems.length, 0);
  const toast = formatImportToast(summary);
  assert.equal(toast.canUndo, false);
  assert.ok(toast.text.includes("账号已变更"));

  accountGuard.resetForTesting();
});

test("executePasteUndo protects existing bookmarks, notes, and re-added bookmarks during stale undo", async () => {
  accountGuard.resetForTesting();
  const scope = accountGuard.activate("user-a");

  const deletedIds: string[] = [];

  const undoResult = await executePasteUndo(
    {
      operationId: "op-stale",
      userId: scope.accountId,
      epoch: scope.epoch,
      signal: scope.signal,
      undoItems: [
        {
          key: "https://fresh.app",
          kind: "saved",
          toolId: "t-fresh",
          canonicalUrl: "https://fresh.app",
          name: "Fresh",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://readded.app",
          kind: "saved",
          toolId: "t-readded",
          canonicalUrl: "https://readded.app",
          name: "Readded",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://hasnotes.app",
          kind: "saved",
          toolId: "t-hasnotes",
          canonicalUrl: "https://hasnotes.app",
          name: "HasNotes",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
      ],
    },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      isOnline: () => true,
      verifyServerSession: async () => "user-a",
      awaitPendingSyncSettlement: async () => ({ state: "absent" }),
      removePendingImport: async () => false,
      verifySavedToolSafeToUndo: async (
        _uid,
        toolId,
        _ep,
        expectedSavedAt
      ): Promise<SavedToolUndoCheck> => {
        if (toolId === "t-fresh") {
          assert.equal(
            timestampsMatch("2026-11-27T01:00:00.000Z", expectedSavedAt),
            true
          );
          return { safe: true };
        }
        if (toolId === "t-readded") {
          // Bookmark was deleted and re-added later with a newer saved_at timestamp!
          assert.equal(
            timestampsMatch("2026-11-27T01:05:00.000Z", expectedSavedAt),
            false
          );
          return { safe: false, reason: "readded" };
        }
        // User wrote a note before clicking undo -> must preserve!
        return { safe: false, reason: "notes" };
      },
      deleteSavedTool: async (_uid, toolId) => {
        deletedIds.push(toolId);
        return { ok: true };
      },
    }
  );

  assert.deepEqual(deletedIds, ["t-fresh"]);
  assert.equal(undoResult.undoneSavedCount, 1);
  assert.equal(undoResult.preservedReaddedCount, 1);
  assert.equal(undoResult.preservedWithNotesCount, 1);
  assert.equal(undoResult.remainingUndoItems.length, 0);

  const toast = formatUndoToast(undoResult);
  assert.equal(toast.canUndo, false);
  assert.ok(toast.detail?.includes("重新收藏"));
  assert.ok(toast.detail?.includes("个人笔记"));

  accountGuard.resetForTesting();
});

test("executePasteUndo handles offline + queued->synced races (created vs existing vs re-queued vs offline-blocked)", async () => {
  accountGuard.resetForTesting();
  const scope = accountGuard.activate("user-a");

  const removedPending: string[] = [];
  const deletedSaved: string[] = [];

  // Scenario A: Online when Undo is clicked after queued items raced into various states
  const onlineUndo = await executePasteUndo(
    {
      operationId: "op-race-online",
      userId: scope.accountId,
      epoch: scope.epoch,
      signal: scope.signal,
      undoItems: [
        {
          key: "https://still-pending.app",
          kind: "queued",
          canonicalUrl: "https://still-pending.app",
          rawUrl: "still-pending.app",
          name: "StillPending",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://synced-new.app",
          kind: "queued",
          canonicalUrl: "https://synced-new.app",
          rawUrl: "synced-new.app",
          name: "SyncedNew",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://synced-existing.app",
          kind: "queued",
          canonicalUrl: "https://synced-existing.app",
          rawUrl: "synced-existing.app",
          name: "SyncedExisting",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://requeued.app",
          kind: "queued",
          canonicalUrl: "https://requeued.app",
          rawUrl: "requeued.app",
          name: "Requeued",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
      ],
    },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      isOnline: () => true,
      verifyServerSession: async () => "user-a",
      awaitPendingSyncSettlement: async (
        _uid,
        canonicalUrl
      ): Promise<PendingSyncSettlement> => {
        if (canonicalUrl === "https://still-pending.app") return { state: "pending" };
        if (canonicalUrl === "https://synced-new.app") {
          return {
            state: "synced",
            toolId: "t-synced-new",
            created: true,
            savedAt: "2026-11-27T01:02:00.000Z",
          };
        }
        if (canonicalUrl === "https://synced-existing.app") {
          // Server already had this bookmark before offline sync -> MUST NOT DELETE!
          return {
            state: "synced",
            toolId: "t-synced-existing",
            created: false,
            savedAt: "2026-10-01T00:00:00.000Z",
          };
        }
        // Removed and re-queued with a newer timestamp -> MUST NOT REMOVE!
        return { state: "readded" };
      },
      removePendingImport: async (_uid, canonicalUrl) => {
        removedPending.push(canonicalUrl);
        return true;
      },
      verifySavedToolSafeToUndo: async () => ({ safe: true }),
      deleteSavedTool: async (_uid, toolId) => {
        deletedSaved.push(toolId);
        return { ok: true };
      },
    }
  );

  assert.deepEqual(removedPending, ["https://still-pending.app"]);
  assert.deepEqual(deletedSaved, ["t-synced-new"]);
  assert.equal(onlineUndo.undoneQueuedCount, 1);
  assert.equal(onlineUndo.undoneSavedCount, 1);
  assert.equal(onlineUndo.preservedExistingCount, 1);
  assert.equal(onlineUndo.preservedReaddedCount, 1);
  assert.equal(onlineUndo.remainingUndoItems.length, 0);

  // Scenario B: Offline when Undo is clicked on mixed pending + already-synced items
  const offlineRemoved: string[] = [];
  const offlineUndo = await executePasteUndo(
    {
      operationId: "op-race-offline",
      userId: scope.accountId,
      epoch: scope.epoch,
      signal: scope.signal,
      undoItems: [
        {
          key: "https://q1.app",
          kind: "queued",
          canonicalUrl: "https://q1.app",
          rawUrl: "q1.app",
          name: "Q1",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://q2-synced.app",
          kind: "queued",
          canonicalUrl: "https://q2-synced.app",
          rawUrl: "q2-synced.app",
          name: "Q2",
          queuedAt: "2026-11-27T01:00:00.000Z",
        },
      ],
    },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      isOnline: () => false,
      verifyServerSession: async () => {
        throw new Error("Should not call server session while offline");
      },
      awaitPendingSyncSettlement: async (_uid, url) =>
        url === "https://q1.app"
          ? { state: "pending" }
          : {
              state: "synced",
              toolId: "t-q2",
              created: true,
              savedAt: "2026-11-27T01:01:00.000Z",
            },
      removePendingImport: async (_uid, url) => {
        offlineRemoved.push(url);
        return true;
      },
      verifySavedToolSafeToUndo: async () => ({ safe: true }),
      deleteSavedTool: async () => {
        throw new Error("Should not delete synced tool while offline");
      },
    }
  );

  assert.deepEqual(offlineRemoved, ["https://q1.app"]);
  assert.equal(offlineUndo.undoneQueuedCount, 1);
  assert.equal(offlineUndo.offlineBlockedCount, 1);
  assert.equal(offlineUndo.remainingUndoItems.length, 1);
  assert.equal(offlineUndo.remainingUndoItems[0].kind, "saved");
  const offlineToast = formatUndoToast(offlineUndo);
  assert.equal(offlineToast.canUndo, true);
  assert.equal(offlineToast.undoLabel, "重试撤销");

  accountGuard.resetForTesting();
});

test("executePasteUndo blocks cross-account undo and isolates partial delete failures for retry", async () => {
  accountGuard.resetForTesting();
  const scopeA = accountGuard.activate("user-a");

  // 1. Server session switched to user-b in another tab -> zero DELETE calls
  let deleteCalled = false;
  const mismatchRes = await executePasteUndo(
    {
      operationId: "op-mismatch",
      userId: scopeA.accountId,
      epoch: scopeA.epoch,
      signal: scopeA.signal,
      undoItems: [
        {
          key: "https://a.app",
          kind: "saved",
          toolId: "t-a",
          canonicalUrl: "https://a.app",
          name: "A",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
      ],
    },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      isOnline: () => true,
      verifyServerSession: async () => "user-b",
      awaitPendingSyncSettlement: async () => ({ state: "absent" }),
      removePendingImport: async () => false,
      verifySavedToolSafeToUndo: async () => ({ safe: true }),
      deleteSavedTool: async () => {
        deleteCalled = true;
        return { ok: true };
      },
    }
  );

  assert.equal(deleteCalled, false);
  assert.equal(mismatchRes.accountMismatch, true);
  assert.equal(mismatchRes.remainingUndoItems.length, 0);
  const mismatchToast = formatUndoToast(mismatchRes);
  assert.equal(mismatchToast.canUndo, false);

  // 2. Partial failure during undo -> succeeded item dropped, only failed item remains retryable
  const partialRes = await executePasteUndo(
    {
      operationId: "op-partial-undo",
      userId: scopeA.accountId,
      epoch: scopeA.epoch,
      signal: scopeA.signal,
      undoItems: [
        {
          key: "https://ok.app",
          kind: "saved",
          toolId: "t-ok",
          canonicalUrl: "https://ok.app",
          name: "OK",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
        {
          key: "https://fail.app",
          kind: "saved",
          toolId: "t-fail",
          canonicalUrl: "https://fail.app",
          name: "Fail",
          savedAt: "2026-11-27T01:00:00.000Z",
        },
      ],
    },
    {
      isScopeCurrent: (u, ep) => accountGuard.isCurrent(u, ep),
      isOnline: () => true,
      verifyServerSession: async () => "user-a",
      awaitPendingSyncSettlement: async () => ({ state: "absent" }),
      removePendingImport: async () => false,
      verifySavedToolSafeToUndo: async () => ({ safe: true }),
      deleteSavedTool: async (_uid, toolId) =>
        toolId === "t-ok"
          ? { ok: true }
          : { ok: false, error: "服务端暂时不可用" },
    }
  );

  assert.equal(partialRes.undoneSavedCount, 1);
  assert.equal(partialRes.failed.length, 1);
  assert.deepEqual(
    partialRes.remainingUndoItems.map((i) => i.canonicalUrl),
    ["https://fail.app"]
  );
  const partialToast = formatUndoToast(partialRes);
  assert.equal(partialToast.canUndo, true);
  assert.equal(partialToast.undoLabel, "重试撤销");

  accountGuard.resetForTesting();
});
