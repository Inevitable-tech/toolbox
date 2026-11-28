import { FREE_TOOL_SAVE_LIMIT } from "./library-limits.ts";
export { FREE_TOOL_SAVE_LIMIT } from "./library-limits.ts";
export const SHARE_SAVE_INTENT_PARAM = "save";
export const SHARE_SAVE_INTENT_VALUE = "1";

export type SharedSaveViewState =
  | { kind: "checking" }
  | {
      kind: "signed_out";
      limitNote: string;
    }
  | {
      kind: "returning_saving";
    }
  | {
      kind: "already_saved";
      toolId: string | null;
      justSaved: boolean;
    }
  | {
      kind: "offline_queued";
    }
  | {
      kind: "limit_reached";
      used: number;
      limit: number;
    }
  | {
      kind: "ready";
      capacityNote: string | null;
      nearLimit: boolean;
    };

export interface DeriveSharedSaveStateInput {
  authLoading: boolean;
  toolsLoading: boolean;
  signedIn: boolean;
  saveLimit: number | null;
  savedCount: number;
  existingToolId: string | null;
  isPendingOffline: boolean;
  returningSaving: boolean;
  justSavedToolId: string | null;
  offlineQueued: boolean;
  limitReachedByServer: boolean;
}

export function buildShareReturnUrl(currentHref: string): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.set(SHARE_SAVE_INTENT_PARAM, SHARE_SAVE_INTENT_VALUE);
    return url.toString();
  } catch {
    return currentHref;
  }
}

export function hasShareSaveIntent(search: string): boolean {
  try {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    return params.get(SHARE_SAVE_INTENT_PARAM) === SHARE_SAVE_INTENT_VALUE;
  } catch {
    return false;
  }
}

export function stripShareSaveIntent(currentHref: string): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.delete(SHARE_SAVE_INTENT_PARAM);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return currentHref;
  }
}

export function isLibraryLimitError(status?: number, message?: string | null): boolean {
  if (status !== 429) return false;
  if (!message) return true;
  if (/daily/i.test(message)) return false;
  return true;
}

export function deriveSharedSaveState(input: DeriveSharedSaveStateInput): SharedSaveViewState {
  if (input.authLoading) {
    return { kind: "checking" };
  }

  if (!input.signedIn) {
    return {
      kind: "signed_out",
      limitNote: `免费账号可收藏 ${FREE_TOOL_SAVE_LIMIT} 个工具`,
    };
  }

  if (input.justSavedToolId) {
    return {
      kind: "already_saved",
      toolId: input.justSavedToolId,
      justSaved: true,
    };
  }

  if (input.offlineQueued || input.isPendingOffline) {
    return { kind: "offline_queued" };
  }

  if (input.existingToolId) {
    return {
      kind: "already_saved",
      toolId: input.existingToolId,
      justSaved: false,
    };
  }

  if (input.returningSaving) {
    return { kind: "returning_saving" };
  }

  if (input.toolsLoading) {
    return { kind: "checking" };
  }

  const limit = input.saveLimit;
  const reachedUpfront = limit !== null && input.savedCount >= limit;
  if (input.limitReachedByServer || reachedUpfront) {
    const effectiveLimit = limit ?? FREE_TOOL_SAVE_LIMIT;
    return {
      kind: "limit_reached",
      used: Math.max(input.savedCount, effectiveLimit),
      limit: effectiveLimit,
    };
  }

  if (limit !== null) {
    const remaining = Math.max(0, limit - input.savedCount);
    const nearLimit = remaining <= 10;
    return {
      kind: "ready",
      capacityNote: nearLimit
        ? `已收藏 ${input.savedCount} / ${limit}，还可收藏 ${remaining} 个`
        : `免费账号已收藏 ${input.savedCount} / ${limit}`,
      nearLimit,
    };
  }

  return {
    kind: "ready",
    capacityNote: null,
    nearLimit: false,
  };
}

export interface LibraryCapacitySummary {
  level: "normal" | "warning" | "limit";
  used: number;
  limit: number;
  remaining: number;
  ratio: number;
}

export function deriveLibraryCapacity(
  saveLimit: number | null,
  savedCount: number
): LibraryCapacitySummary | null {
  if (saveLimit === null || saveLimit <= 0) return null;
  const used = Math.max(0, savedCount);
  const remaining = Math.max(0, saveLimit - used);
  const ratio = Math.min(1, used / saveLimit);
  const level =
    used >= saveLimit ? "limit" : remaining <= 10 ? "warning" : "normal";
  return { level, used, limit: saveLimit, remaining, ratio };
}

export interface CopyResult {
  copied: boolean;
  method: "clipboard" | "execCommand" | "manual";
}

export async function copyTextWithFallback(
  text: string,
  inputEl?: HTMLInputElement | null,
  deps?: {
    writeText?: (value: string) => Promise<void>;
    execCopy?: () => boolean;
  }
): Promise<CopyResult> {
  const writeText =
    deps?.writeText ??
    (typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
      ? (value: string) => navigator.clipboard.writeText(value)
      : null);

  if (writeText) {
    try {
      await writeText(text);
      return { copied: true, method: "clipboard" };
    } catch {
      // Fall through to selection / execCommand fallback
    }
  }

  if (inputEl) {
    try {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange?.(0, text.length);
    } catch {
      // Ignore selection quirks
    }
  }

  const execCopy =
    deps?.execCopy ??
    (typeof document !== "undefined" && typeof document.execCommand === "function"
      ? () => document.execCommand("copy")
      : null);

  if (execCopy) {
    try {
      if (execCopy()) {
        return { copied: true, method: "execCommand" };
      }
    } catch {
      // Fall through to manual copy instruction
    }
  }

  return { copied: false, method: "manual" };
}
