import assert from "node:assert/strict";
import test from "node:test";
import { fetchSession } from "../lib/api/client.ts";
import {
  FREE_TOOL_SAVE_LIMIT,
  buildShareReturnUrl,
  copyTextWithFallback,
  deriveLibraryCapacity,
  deriveSharedSaveState,
  hasShareSaveIntent,
  isLibraryLimitError,
  stripShareSaveIntent,
} from "../lib/share-ui.ts";

test("share return URL helper appends, detects, and strips ?save=1 cleanly", () => {
  const base = "https://tool.inevitable.tech/share/11111111-2222-3333-4444-555555555555";
  const callback = buildShareReturnUrl(base);
  assert.equal(callback, `${base}?save=1`);
  assert.equal(hasShareSaveIntent("?save=1"), true);
  assert.equal(hasShareSaveIntent("save=1&utm=x"), true);
  assert.equal(hasShareSaveIntent("?save=0"), false);
  assert.equal(hasShareSaveIntent(""), false);
  assert.equal(
    stripShareSaveIntent(`${base}?save=1&ref=chat#section`),
    "/share/11111111-2222-3333-4444-555555555555?ref=chat#section"
  );
});

test("deriveSharedSaveState covers signed-out, returning, already saved, offline, limit, and ready flows", () => {
  const base = {
    authLoading: false,
    toolsLoading: false,
    signedIn: true,
    saveLimit: FREE_TOOL_SAVE_LIMIT as number | null,
    savedCount: 12,
    existingToolId: null as string | null,
    isPendingOffline: false,
    returningSaving: false,
    justSavedToolId: null as string | null,
    offlineQueued: false,
    limitReachedByServer: false,
  };

  assert.deepEqual(deriveSharedSaveState({ ...base, authLoading: true }), {
    kind: "checking",
  });

  assert.deepEqual(deriveSharedSaveState({ ...base, signedIn: false }), {
    kind: "signed_out",
    limitNote: "免费账号可收藏 50 个工具",
  });

  assert.deepEqual(deriveSharedSaveState({ ...base, returningSaving: true }), {
    kind: "returning_saving",
  });

  assert.deepEqual(
    deriveSharedSaveState({ ...base, existingToolId: "tool-123" }),
    { kind: "already_saved", toolId: "tool-123", justSaved: false }
  );

  assert.deepEqual(
    deriveSharedSaveState({ ...base, justSavedToolId: "tool-999" }),
    { kind: "already_saved", toolId: "tool-999", justSaved: true }
  );

  assert.deepEqual(deriveSharedSaveState({ ...base, isPendingOffline: true }), {
    kind: "offline_queued",
  });

  // Free account at 50/50 surfaces limit upfront without requiring a failing POST
  assert.deepEqual(deriveSharedSaveState({ ...base, savedCount: 50 }), {
    kind: "limit_reached",
    used: 50,
    limit: 50,
  });

  // Server 429 also enters limit_reached even if local count was stale
  assert.deepEqual(
    deriveSharedSaveState({ ...base, savedCount: 49, limitReachedByServer: true }),
    { kind: "limit_reached", used: 50, limit: 50 }
  );

  // Free account near limit (40..49) highlights remaining slots
  assert.deepEqual(deriveSharedSaveState({ ...base, savedCount: 44 }), {
    kind: "ready",
    capacityNote: "已收藏 44 / 50，还可收藏 6 个",
    nearLimit: true,
  });

  // Funded account (saveLimit: null) with >50 saved tools is NEVER blocked by the 50-tool cap
  assert.deepEqual(
    deriveSharedSaveState({ ...base, saveLimit: null, savedCount: 180 }),
    { kind: "ready", capacityNote: null, nearLimit: false }
  );
});

test("deriveLibraryCapacity distinguishes funded, free normal, near-limit, and limit states", () => {
  assert.equal(deriveLibraryCapacity(null, 120), null);
  assert.deepEqual(deriveLibraryCapacity(50, 10), {
    level: "normal",
    used: 10,
    limit: 50,
    remaining: 40,
    ratio: 0.2,
  });
  assert.deepEqual(deriveLibraryCapacity(50, 42), {
    level: "warning",
    used: 42,
    limit: 50,
    remaining: 8,
    ratio: 0.84,
  });
  assert.deepEqual(deriveLibraryCapacity(50, 50), {
    level: "limit",
    used: 50,
    limit: 50,
    remaining: 0,
    ratio: 1,
  });
});

test("isLibraryLimitError distinguishes 429 library cap from daily write rate limit", () => {
  assert.equal(isLibraryLimitError(429, "收藏已达上限，请先移除一个工具"), true);
  assert.equal(isLibraryLimitError(429, "Daily write limit reached"), false);
  assert.equal(isLibraryLimitError(500, "Service unavailable"), false);
});

test("copyTextWithFallback uses clipboard API, then execCommand, then manual selection", async () => {
  let written = "";
  const r1 = await copyTextWithFallback("https://tool.inevitable.tech/share/abc", null, {
    writeText: async (v) => {
      written = v;
    },
    execCopy: () => false,
  });
  assert.deepEqual(r1, { copied: true, method: "clipboard" });
  assert.equal(written, "https://tool.inevitable.tech/share/abc");

  let focused = false;
  let selected = false;
  const fakeInput = {
    focus: () => {
      focused = true;
    },
    select: () => {
      selected = true;
    },
    setSelectionRange: () => {},
  } as unknown as HTMLInputElement;

  const r2 = await copyTextWithFallback("https://tool.inevitable.tech/share/abc", fakeInput, {
    writeText: async () => {
      throw new Error("Permission denied");
    },
    execCopy: () => true,
  });
  assert.deepEqual(r2, { copied: true, method: "execCommand" });
  assert.equal(focused, true);
  assert.equal(selected, true);

  const r3 = await copyTextWithFallback("https://tool.inevitable.tech/share/abc", fakeInput, {
    writeText: async () => {
      throw new Error("Permission denied");
    },
    execCopy: () => false,
  });
  assert.deepEqual(r3, { copied: false, method: "manual" });
});

test("fetchSession parses optional saveLimit for free vs funded accounts", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          user: { id: "free-1", name: "Guest", email: "guest@example.com" },
          owner: "free-1",
          saveLimit: 50,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const freeSession = await fetchSession();
    assert.equal(freeSession.saveLimit, 50);

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          user: { id: "funded-1", name: "Owner", email: "owner@example.com" },
          owner: "funded-1",
          saveLimit: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const fundedSession = await fetchSession();
    assert.equal(fundedSession.saveLimit, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
