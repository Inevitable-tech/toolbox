import { runBoundedImport } from "./api/bulk-import.ts";
import { analyzeInput } from "./url-parser.ts";

export interface ExistingSavedEntry {
  id: string;
  name: string;
}

export interface ExistingPendingEntry {
  canonicalUrl: string;
  domain: string;
  rawUrl?: string;
}

export interface PasteImportTarget {
  raw: string;
  canonicalUrl: string;
  domain: string;
  displayName: string;
}

export interface PasteImportPlan {
  kind: "import";
  isBulk: boolean;
  targets: PasteImportTarget[];
  alreadySaved: Array<{ canonicalUrl: string; id: string; name: string }>;
  alreadyQueued: Array<{ canonicalUrl: string; name: string }>;
  duplicateInPasteCount: number;
  totalUrlTokens: number;
}

export interface PastePassthroughPlan {
  kind: "passthrough";
}

export type PasteClassification = PasteImportPlan | PastePassthroughPlan;

export interface ClassifyPasteParams {
  pastedText: string;
  currentValue: string;
  selectionStart: number;
  selectionEnd: number;
  existingSavedByCanonical: ReadonlyMap<string, ExistingSavedEntry>;
  existingPendingByCanonical: ReadonlyMap<string, ExistingPendingEntry>;
}

/**
 * Compares two ISO timestamp strings with fail-closed semantics:
 * returns true only when both timestamps are present and represent the exact same instant.
 */
export function timestampsMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const pa = Date.parse(a);
  const pb = Date.parse(b);
  return Number.isFinite(pa) && Number.isFinite(pb) && pa === pb;
}

/**
 * Determines whether a clipboard paste into the home search box is a deliberate
 * paste of one URL or a pure URL list (direct import) vs. ordinary text / partial editing.
 *
 * Rules:
 * 1. Only triggers direct import when the paste replaces the entire non-whitespace input
 *    (empty box or full selection), so editing text or appending a path never hijacks input.
 * 2. Single valid URL -> direct import.
 * 3. Multi-URL paste -> direct import ONLY when it is a pure URL list (invalidCount === 0).
 *    Mixed text/prose or lists containing invalid entries fall through to normal input
 *    (search or the bulk review panel).
 */
export function classifyClipboardPaste({
  pastedText,
  currentValue,
  selectionStart,
  selectionEnd,
  existingSavedByCanonical,
  existingPendingByCanonical,
}: ClassifyPasteParams): PasteClassification {
  if (!pastedText || !pastedText.trim()) {
    return { kind: "passthrough" };
  }

  const safeStart = Math.max(0, Math.min(selectionStart, currentValue.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, currentValue.length));
  const before = currentValue.slice(0, safeStart);
  const after = currentValue.slice(safeEnd);

  // Preserve mid-text editing or pasting into an existing search query
  if (before.trim().length > 0 || after.trim().length > 0) {
    return { kind: "passthrough" };
  }

  // Analyze pasted text using an empty existing map so we can precisely separate
  // saved catalog items vs. pending offline items vs. intra-paste duplicates.
  const emptyExisting = new Map<string, { id: string; name: string }>();
  const analysis = analyzeInput(pastedText, emptyExisting);

  if (analysis.mode === "single-url" && analysis.singleUrl?.parsed.valid) {
    const parsed = analysis.singleUrl.parsed;
    const canonicalUrl = parsed.canonicalUrl;
    const domain = parsed.domain ?? canonicalUrl ?? "";
    if (!canonicalUrl) return { kind: "passthrough" };

    const saved = existingSavedByCanonical.get(canonicalUrl);
    if (saved) {
      return {
        kind: "import",
        isBulk: false,
        targets: [],
        alreadySaved: [{ canonicalUrl, id: saved.id, name: saved.name }],
        alreadyQueued: [],
        duplicateInPasteCount: 0,
        totalUrlTokens: 1,
      };
    }

    const pending = existingPendingByCanonical.get(canonicalUrl);
    if (pending) {
      return {
        kind: "import",
        isBulk: false,
        targets: [],
        alreadySaved: [],
        alreadyQueued: [{ canonicalUrl, name: pending.domain || domain }],
        duplicateInPasteCount: 0,
        totalUrlTokens: 1,
      };
    }

    return {
      kind: "import",
      isBulk: false,
      targets: [
        {
          raw: parsed.raw,
          canonicalUrl,
          domain,
          displayName: parsed.displayName ?? domain,
        },
      ],
      alreadySaved: [],
      alreadyQueued: [],
      duplicateInPasteCount: 0,
      totalUrlTokens: 1,
    };
  }

  if (analysis.mode === "bulk-url" && analysis.bulk) {
    // Only auto-import pure URL lists; mixed text or lists with invalid items fall through.
    if (analysis.bulk.invalidCount > 0 || analysis.bulk.items.length === 0) {
      return { kind: "passthrough" };
    }

    const seen = new Set<string>();
    const targets: PasteImportTarget[] = [];
    const alreadySaved: Array<{ canonicalUrl: string; id: string; name: string }> = [];
    const alreadyQueued: Array<{ canonicalUrl: string; name: string }> = [];
    let duplicateInPasteCount = 0;

    for (const item of analysis.bulk.items) {
      if (!item.canonicalUrl) {
        return { kind: "passthrough" };
      }
      if (seen.has(item.canonicalUrl)) {
        duplicateInPasteCount += 1;
        continue;
      }
      seen.add(item.canonicalUrl);

      const saved = existingSavedByCanonical.get(item.canonicalUrl);
      if (saved) {
        alreadySaved.push({
          canonicalUrl: item.canonicalUrl,
          id: saved.id,
          name: saved.name,
        });
        continue;
      }

      const pending = existingPendingByCanonical.get(item.canonicalUrl);
      if (pending) {
        alreadyQueued.push({
          canonicalUrl: item.canonicalUrl,
          name: pending.domain || item.domain || item.canonicalUrl,
        });
        continue;
      }

      targets.push({
        raw: item.raw,
        canonicalUrl: item.canonicalUrl,
        domain: item.domain ?? item.canonicalUrl,
        displayName: item.displayName ?? item.domain ?? item.canonicalUrl,
      });
    }

    return {
      kind: "import",
      isBulk: true,
      targets,
      alreadySaved,
      alreadyQueued,
      duplicateInPasteCount,
      totalUrlTokens: analysis.bulk.items.length,
    };
  }

  return { kind: "passthrough" };
}

export type UndoableImportItem =
  | {
      key: string;
      kind: "saved";
      toolId: string;
      canonicalUrl: string;
      name: string;
      /** Exact library.saved_at timestamp returned when THIS operation created the bookmark. */
      savedAt: string;
    }
  | {
      key: string;
      kind: "queued";
      canonicalUrl: string;
      rawUrl: string;
      name: string;
      /** Exact createdAt token of the PendingImportItem created by THIS operation. */
      queuedAt: string;
    };

export interface PasteAddOutcome {
  ok: boolean;
  offlineQueued?: boolean;
  created?: boolean;
  alreadySaved?: boolean;
  pendingCreatedAt?: string;
  aborted?: boolean;
  accountMismatch?: boolean;
  tool?: {
    id: string;
    name: string;
    canonicalUrl: string;
    collectedAt: string;
  };
  error?: string;
}

export interface PasteImportSummary {
  operationId: string;
  userId: string;
  epoch: number;
  isBulk: boolean;
  newlySaved: Array<{ toolId: string; canonicalUrl: string; name: string; savedAt: string }>;
  newlyQueued: Array<{ canonicalUrl: string; rawUrl: string; name: string; queuedAt: string }>;
  alreadySaved: Array<{ canonicalUrl: string; id?: string; name: string }>;
  alreadyQueued: Array<{ canonicalUrl: string; name: string }>;
  duplicateInPasteCount: number;
  failed: Array<{ canonicalUrl: string; rawUrl: string; error: string }>;
  undoItems: UndoableImportItem[];
  abortedDueToAccountChange: boolean;
}

export interface ExecutePasteImportDeps {
  isScopeCurrent: (userId: string, epoch: number) => boolean;
  addToolByUrl: (
    rawUrl: string,
    opts?: { accountId?: string; epoch?: number; signal?: AbortSignal }
  ) => Promise<PasteAddOutcome>;
  concurrency?: number;
}

export async function executePasteImport(
  plan: PasteImportPlan,
  scope: { operationId: string; userId: string; epoch: number; signal?: AbortSignal },
  deps: ExecutePasteImportDeps
): Promise<PasteImportSummary> {
  const summary: PasteImportSummary = {
    operationId: scope.operationId,
    userId: scope.userId,
    epoch: scope.epoch,
    isBulk: plan.isBulk,
    newlySaved: [],
    newlyQueued: [],
    alreadySaved: [...plan.alreadySaved],
    alreadyQueued: [...plan.alreadyQueued],
    duplicateInPasteCount: plan.duplicateInPasteCount,
    failed: [],
    undoItems: [],
    abortedDueToAccountChange: false,
  };

  if (scope.signal?.aborted || !deps.isScopeCurrent(scope.userId, scope.epoch)) {
    summary.abortedDueToAccountChange = true;
    return summary;
  }

  if (plan.targets.length === 0) {
    return summary;
  }

  const runOutcome = await runBoundedImport(
    plan.targets,
    async (target) => {
      return deps.addToolByUrl(target.raw, {
        accountId: scope.userId,
        epoch: scope.epoch,
        signal: scope.signal,
      });
    },
    {
      concurrency: deps.concurrency ?? 4,
      shouldContinue: () =>
        !scope.signal?.aborted && deps.isScopeCurrent(scope.userId, scope.epoch),
      shouldStopAllOnResult: (res) =>
        Boolean(res.accountMismatch || res.aborted) ||
        Boolean(scope.signal?.aborted) ||
        !deps.isScopeCurrent(scope.userId, scope.epoch),
    }
  );

  if (
    runOutcome.stoppedEarly ||
    scope.signal?.aborted ||
    !deps.isScopeCurrent(scope.userId, scope.epoch)
  ) {
    summary.abortedDueToAccountChange = true;
  }

  for (const entry of runOutcome.results) {
    const target = entry.item;
    if (entry.status === "aborted") {
      summary.abortedDueToAccountChange = true;
      continue;
    }

    if (entry.status === "rejected" || !entry.value) {
      const msg =
        entry.error instanceof Error ? entry.error.message : "添加失败，请重试";
      summary.failed.push({
        canonicalUrl: target.canonicalUrl,
        rawUrl: target.raw,
        error: msg,
      });
      continue;
    }

    const res = entry.value;
    if (res.accountMismatch || res.aborted) {
      summary.abortedDueToAccountChange = true;
      continue;
    }

    if (!res.ok) {
      summary.failed.push({
        canonicalUrl: target.canonicalUrl,
        rawUrl: target.raw,
        error: res.error ?? "添加失败，请重试",
      });
      continue;
    }

    if (res.offlineQueued) {
      if (res.created === true && res.pendingCreatedAt) {
        summary.newlyQueued.push({
          canonicalUrl: target.canonicalUrl,
          rawUrl: target.raw,
          name: target.displayName,
          queuedAt: res.pendingCreatedAt,
        });
        summary.undoItems.push({
          key: target.canonicalUrl,
          kind: "queued",
          canonicalUrl: target.canonicalUrl,
          rawUrl: target.raw,
          name: target.displayName,
          queuedAt: res.pendingCreatedAt,
        });
      } else if (res.alreadySaved) {
        summary.alreadySaved.push({
          canonicalUrl: target.canonicalUrl,
          name: target.displayName,
        });
      } else {
        summary.alreadyQueued.push({
          canonicalUrl: target.canonicalUrl,
          name: target.displayName,
        });
      }
      continue;
    }

    // Online response: ONLY treat as undoable if the server explicitly confirmed created === true
    // and provided the tool id + savedAt timestamp for safe stale-undo verification.
    if (res.created === true && res.tool?.id && res.tool.collectedAt) {
      const savedName = res.tool.name || target.displayName;
      const savedCanonical = res.tool.canonicalUrl || target.canonicalUrl;
      summary.newlySaved.push({
        toolId: res.tool.id,
        canonicalUrl: savedCanonical,
        name: savedName,
        savedAt: res.tool.collectedAt,
      });
      summary.undoItems.push({
        key: savedCanonical,
        kind: "saved",
        toolId: res.tool.id,
        canonicalUrl: savedCanonical,
        name: savedName,
        savedAt: res.tool.collectedAt,
      });
    } else {
      summary.alreadySaved.push({
        canonicalUrl: res.tool?.canonicalUrl || target.canonicalUrl,
        id: res.tool?.id,
        name: res.tool?.name || target.displayName,
      });
    }
  }

  return summary;
}

export type PendingSyncSettlement =
  | { state: "pending" }
  | { state: "synced"; toolId: string; created: boolean; savedAt: string }
  | { state: "readded" }
  | { state: "absent" };

export type SavedToolUndoCheck =
  | { safe: true }
  | {
      safe: false;
      reason:
        | "notes"
        | "readded"
        | "not_found"
        | "account_mismatch"
        | "network_error"
        | "error";
      error?: string;
    };

export interface ExecutePasteUndoDeps {
  isScopeCurrent: (userId: string, epoch: number) => boolean;
  isOnline: () => boolean;
  verifyServerSession: (signal?: AbortSignal) => Promise<string | null>;
  awaitPendingSyncSettlement: (
    userId: string,
    canonicalUrl: string,
    expectedQueuedAt: string
  ) => Promise<PendingSyncSettlement>;
  removePendingImport: (
    userId: string,
    canonicalUrl: string,
    epoch: number,
    expectedQueuedAt: string
  ) => Promise<boolean>;
  verifySavedToolSafeToUndo: (
    userId: string,
    toolId: string,
    epoch: number,
    expectedSavedAt: string,
    signal?: AbortSignal
  ) => Promise<SavedToolUndoCheck>;
  deleteSavedTool: (
    userId: string,
    toolId: string,
    epoch: number,
    signal?: AbortSignal
  ) => Promise<{
    ok: boolean;
    notFound?: boolean;
    accountMismatch?: boolean;
    networkError?: boolean;
    error?: string;
  }>;
}

export interface PasteUndoResult {
  undoneSavedCount: number;
  undoneQueuedCount: number;
  alreadyGoneCount: number;
  preservedExistingCount: number;
  preservedReaddedCount: number;
  preservedWithNotesCount: number;
  offlineBlockedCount: number;
  failed: Array<{ item: UndoableImportItem; error: string }>;
  remainingUndoItems: UndoableImportItem[];
  accountMismatch: boolean;
}

export async function executePasteUndo(
  operation: {
    operationId: string;
    userId: string;
    epoch: number;
    signal?: AbortSignal;
    undoItems: readonly UndoableImportItem[];
  },
  deps: ExecutePasteUndoDeps
): Promise<PasteUndoResult> {
  const result: PasteUndoResult = {
    undoneSavedCount: 0,
    undoneQueuedCount: 0,
    alreadyGoneCount: 0,
    preservedExistingCount: 0,
    preservedReaddedCount: 0,
    preservedWithNotesCount: 0,
    offlineBlockedCount: 0,
    failed: [],
    remainingUndoItems: [],
    accountMismatch: false,
  };

  if (operation.undoItems.length === 0) {
    return result;
  }

  const stillCurrent = () =>
    !operation.signal?.aborted &&
    deps.isScopeCurrent(operation.userId, operation.epoch);

  if (!stillCurrent()) {
    result.accountMismatch = true;
    return result;
  }

  const savedTargets: Array<Extract<UndoableImportItem, { kind: "saved" }>> = [];

  // Phase 1: Resolve queued items first (handling queued -> syncing -> synced and re-queued races)
  for (const item of operation.undoItems) {
    if (!stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }

    if (item.kind === "saved") {
      savedTargets.push(item);
      continue;
    }

    const settlement = await deps.awaitPendingSyncSettlement(
      operation.userId,
      item.canonicalUrl,
      item.queuedAt
    );

    if (!stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }

    if (settlement.state === "pending") {
      try {
        const removed = await deps.removePendingImport(
          operation.userId,
          item.canonicalUrl,
          operation.epoch,
          item.queuedAt
        );
        if (!stillCurrent()) {
          result.accountMismatch = true;
          result.remainingUndoItems = [];
          return result;
        }
        if (removed) {
          result.undoneQueuedCount += 1;
        } else {
          // If the pending item was replaced/removed concurrently, do not fail destructively
          result.preservedReaddedCount += 1;
        }
      } catch (err) {
        result.failed.push({
          item,
          error: err instanceof Error ? err.message : "未能移除待同步项",
        });
        result.remainingUndoItems.push(item);
      }
      continue;
    }

    if (settlement.state === "readded") {
      result.preservedReaddedCount += 1;
      continue;
    }

    if (settlement.state === "absent") {
      result.alreadyGoneCount += 1;
      continue;
    }

    // settlement.state === "synced":
    // Only delete if syncing our queued item actually created a brand-new bookmark.
    if (!settlement.created || !settlement.savedAt) {
      result.preservedExistingCount += 1;
      continue;
    }

    savedTargets.push({
      key: item.key,
      kind: "saved",
      toolId: settlement.toolId,
      canonicalUrl: item.canonicalUrl,
      name: item.name,
      savedAt: settlement.savedAt,
    });
  }

  // Phase 2: Undo server-saved items
  // Requires: online + verified matching server session + matching savedAt (not re-added) + no notes
  if (savedTargets.length === 0) {
    return result;
  }

  if (!deps.isOnline()) {
    result.offlineBlockedCount = savedTargets.length;
    result.remainingUndoItems.push(...savedTargets);
    return result;
  }

  let serverUserId: string | null = null;
  try {
    serverUserId = await deps.verifyServerSession(operation.signal);
  } catch {
    if (!stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }
    // Network dropped while verifying session -> fail closed, keep items retryable
    result.offlineBlockedCount = savedTargets.length;
    result.remainingUndoItems.push(...savedTargets);
    return result;
  }

  if (!stillCurrent() || !serverUserId || serverUserId !== operation.userId) {
    result.accountMismatch = true;
    result.remainingUndoItems = [];
    return result;
  }

  for (let i = 0; i < savedTargets.length; i++) {
    const target = savedTargets[i];

    if (!stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }

    // Verify bookmark still matches this operation's savedAt (not removed & re-added)
    // and has no notes or local drafts before issuing DELETE.
    const safetyCheck = await deps.verifySavedToolSafeToUndo(
      operation.userId,
      target.toolId,
      operation.epoch,
      target.savedAt,
      operation.signal
    );

    if (!stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }

    if (!safetyCheck.safe) {
      if (safetyCheck.reason === "account_mismatch") {
        result.accountMismatch = true;
        result.remainingUndoItems = [];
        return result;
      }
      if (safetyCheck.reason === "not_found") {
        // Already deleted on server; clean local cache safely without failing
        await deps
          .deleteSavedTool(operation.userId, target.toolId, operation.epoch, operation.signal)
          .catch(() => undefined);
        result.alreadyGoneCount += 1;
        continue;
      }
      if (safetyCheck.reason === "notes") {
        result.preservedWithNotesCount += 1;
        continue;
      }
      if (safetyCheck.reason === "readded") {
        result.preservedReaddedCount += 1;
        continue;
      }
      if (safetyCheck.reason === "network_error") {
        const remaining = savedTargets.slice(i);
        result.offlineBlockedCount += remaining.length;
        result.remainingUndoItems.push(...remaining);
        return result;
      }
      result.failed.push({
        item: target,
        error: safetyCheck.error ?? "撤销校验失败，请重试",
      });
      result.remainingUndoItems.push(target);
      continue;
    }

    const delRes = await deps.deleteSavedTool(
      operation.userId,
      target.toolId,
      operation.epoch,
      operation.signal
    );

    if (delRes.accountMismatch || !stillCurrent()) {
      result.accountMismatch = true;
      result.remainingUndoItems = [];
      return result;
    }

    if (delRes.ok) {
      result.undoneSavedCount += 1;
      continue;
    }

    if (delRes.notFound) {
      result.alreadyGoneCount += 1;
      continue;
    }

    if (delRes.networkError) {
      const remaining = savedTargets.slice(i);
      result.offlineBlockedCount += remaining.length;
      result.remainingUndoItems.push(...remaining);
      return result;
    }

    result.failed.push({
      item: target,
      error: delRes.error ?? "撤销失败，请重试",
    });
    result.remainingUndoItems.push(target);
  }

  return result;
}

export type ImportToastTone = "ok" | "info" | "warning" | "error";

export interface FormattedToastMessage {
  tone: ImportToastTone;
  text: string;
  detail?: string;
  canUndo: boolean;
  undoLabel?: string;
}

export function formatImportToast(summary: PasteImportSummary): FormattedToastMessage {
  if (summary.abortedDueToAccountChange) {
    return {
      tone: "warning",
      text: "登录账号已变更，已中止本次导入",
      canUndo: false,
    };
  }

  const savedCount = summary.newlySaved.length;
  const queuedCount = summary.newlyQueued.length;
  const existingSavedCount = summary.alreadySaved.length;
  const existingQueuedCount = summary.alreadyQueued.length;
  const failedCount = summary.failed.length;
  const canUndo = summary.undoItems.length > 0;

  // Single URL paste copy (PRD 38)
  if (!summary.isBulk) {
    if (savedCount === 1) {
      return {
        tone: "ok",
        text: "已添加到 Toolbox",
        detail: summary.newlySaved[0].name,
        canUndo,
        undoLabel: "撤销",
      };
    }
    if (queuedCount === 1) {
      return {
        tone: "ok",
        text: "已暂存待同步",
        detail: `${summary.newlyQueued[0].name} · 恢复联网后可同步`,
        canUndo,
        undoLabel: "撤销",
      };
    }
    if (existingSavedCount === 1) {
      return {
        tone: "info",
        text: `已收藏「${summary.alreadySaved[0].name}」`,
        detail: "已保留原有记录与笔记",
        canUndo: false,
      };
    }
    if (existingQueuedCount === 1) {
      return {
        tone: "info",
        text: `已在待同步队列中（${summary.alreadyQueued[0].name}）`,
        canUndo: false,
      };
    }
    if (failedCount === 1) {
      return {
        tone: "error",
        text: `添加失败：${summary.failed[0].error}`,
        canUndo: false,
      };
    }
  }

  // Bulk pure URL list paste copy (PRD 39)
  const parts: string[] = [];
  if (savedCount > 0) {
    parts.push(`已添加 ${savedCount} 个工具`);
  }
  if (queuedCount > 0) {
    parts.push(
      savedCount > 0 ? `已暂存 ${queuedCount} 个待同步` : `已暂存 ${queuedCount} 个工具`
    );
  }
  if (existingSavedCount > 0) {
    parts.push(`${existingSavedCount} 个已收藏`);
  }
  if (existingQueuedCount > 0) {
    parts.push(`${existingQueuedCount} 个已在待同步队列`);
  }
  if (failedCount > 0) {
    parts.push(`${failedCount} 个失败`);
  }

  if (savedCount === 0 && queuedCount === 0) {
    if (failedCount > 0 && existingSavedCount === 0 && existingQueuedCount === 0) {
      return {
        tone: "error",
        text: `${failedCount} 个网址添加失败`,
        detail: summary.failed[0]?.error,
        canUndo: false,
      };
    }
    if (existingSavedCount > 0 && existingQueuedCount === 0 && failedCount === 0) {
      return {
        tone: "info",
        text: `${existingSavedCount} 个网址均已收藏`,
        detail: "已保留原有记录与笔记",
        canUndo: false,
      };
    }
    return {
      tone: failedCount > 0 ? "warning" : "info",
      text: parts.join("，") || "未发现可新增的网址",
      detail: existingSavedCount > 0 ? "已保留原有记录与笔记" : undefined,
      canUndo: false,
    };
  }

  const tone: ImportToastTone = failedCount > 0 ? "warning" : "ok";
  const detailParts: string[] = [];
  if (queuedCount > 0 && savedCount === 0) {
    detailParts.push("恢复联网后可同步");
  }
  if (existingSavedCount > 0) {
    detailParts.push("已有工具与笔记已保留");
  }
  if (failedCount > 0 && summary.failed[0]?.error) {
    detailParts.push(`失败原因：${summary.failed[0].error}`);
  }

  return {
    tone,
    text: parts.join("，"),
    detail: detailParts.length > 0 ? detailParts.join(" · ") : undefined,
    canUndo,
    undoLabel: "撤销",
  };
}

export function formatUndoToast(result: PasteUndoResult): FormattedToastMessage {
  if (result.accountMismatch) {
    return {
      tone: "warning",
      text: "当前登录账号已变更，已取消撤销操作",
      canUndo: false,
    };
  }

  const totalUndone = result.undoneSavedCount + result.undoneQueuedCount;
  const remainingCount = result.remainingUndoItems.length;
  const failedCount = result.failed.length;
  const offlineBlocked = result.offlineBlockedCount;

  const parts: string[] = [];
  if (result.undoneSavedCount > 0 && result.undoneQueuedCount > 0) {
    parts.push(`已撤销本次新增的 ${totalUndone} 项`);
  } else if (result.undoneSavedCount > 0) {
    parts.push(
      result.undoneSavedCount === 1
        ? "已撤销本次添加"
        : `已撤销本次添加的 ${result.undoneSavedCount} 个工具`
    );
  } else if (result.undoneQueuedCount > 0) {
    parts.push(
      result.undoneQueuedCount === 1
        ? "已撤销本次暂存"
        : `已撤销本次暂存的 ${result.undoneQueuedCount} 个待同步项`
    );
  } else if (
    result.alreadyGoneCount > 0 &&
    remainingCount === 0 &&
    result.preservedExistingCount === 0 &&
    result.preservedReaddedCount === 0 &&
    result.preservedWithNotesCount === 0
  ) {
    parts.push("本次新增项已移除");
  }

  const notes: string[] = [];
  if (result.preservedExistingCount > 0) {
    notes.push(`已保留 ${result.preservedExistingCount} 个云端原有收藏`);
  }
  if (result.preservedReaddedCount > 0) {
    notes.push(`已保留 ${result.preservedReaddedCount} 个重新收藏的工具`);
  }
  if (result.preservedWithNotesCount > 0) {
    notes.push(`已保留 ${result.preservedWithNotesCount} 个含个人笔记的工具`);
  }

  if (offlineBlocked > 0) {
    parts.push(`${offlineBlocked} 个已同步项需恢复联网后撤销`);
  }
  if (failedCount > 0) {
    parts.push(`${failedCount} 项撤销失败`);
  }

  if (parts.length === 0 && notes.length > 0) {
    return {
      tone: "info",
      text: notes.join("，"),
      canUndo: false,
    };
  }

  const tone: ImportToastTone =
    failedCount > 0 && totalUndone === 0
      ? "error"
      : failedCount > 0 || offlineBlocked > 0
        ? "warning"
        : "ok";

  return {
    tone,
    text: parts.join("，") || "已完成撤销",
    detail:
      notes.length > 0
        ? notes.join(" · ")
        : failedCount > 0
          ? result.failed[0]?.error
          : undefined,
    canUndo: remainingCount > 0,
    undoLabel: remainingCount > 0 ? "重试撤销" : undefined,
  };
}
