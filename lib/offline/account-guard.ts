export const ACCOUNT_BROADCAST_CHANNEL = "toolbox:account-sync:v1";
export const ACCOUNT_EVENT_STORAGE_KEY = "toolbox:account_event_v1";
export const LAST_USER_STORAGE_KEY = "toolbox:last_user_v1";
export const HOME_STATE_STORAGE_KEY = "toolbox:home_state_v1";
export const THUMB_CACHE_NAME = "toolbox-thumbs-v1";
export const SHELL_CACHE_NAME = "toolbox-shell-v1";

export class AccountScopeError extends Error {
  readonly code = "ACCOUNT_SCOPE_INVALIDATED";
  readonly stale = true;
  readonly expectedAccountId: string | null;
  readonly activeAccountId: string | null;

  constructor(
    message = "Account session changed or signed out",
    expectedAccountId: string | null = null,
    activeAccountId: string | null = null
  ) {
    super(message);
    this.name = "AccountScopeError";
    this.expectedAccountId = expectedAccountId;
    this.activeAccountId = activeAccountId;
  }
}

export function isAccountScopeError(err: unknown): err is AccountScopeError {
  return (
    err instanceof AccountScopeError ||
    (Boolean(err) &&
      typeof err === "object" &&
      (err as { code?: unknown }).code === "ACCOUNT_SCOPE_INVALIDATED")
  );
}

export interface AccountScope {
  accountId: string;
  epoch: number;
  signal: AbortSignal;
}

export interface AccountGuardState {
  accountId: string | null;
  epoch: number;
  signal: AbortSignal;
  enforced: boolean;
}

export class AccountSessionGuard {
  private activeAccountId: string | null = null;
  private epoch = 0;
  private controller: AbortController = new AbortController();
  private enforced = false;

  getState(): AccountGuardState {
    return {
      accountId: this.activeAccountId,
      epoch: this.epoch,
      signal: this.controller.signal,
      enforced: this.enforced,
    };
  }

  getActiveAccountId(): string | null {
    return this.activeAccountId;
  }

  getEpoch(): number {
    return this.epoch;
  }

  setEnforced(enforced: boolean): void {
    this.enforced = enforced;
  }

  isCurrent(accountId: string, epoch?: number): boolean {
    if (!accountId) return false;
    if (this.activeAccountId !== accountId) return false;
    if (epoch !== undefined && this.epoch !== epoch) return false;
    return true;
  }

  /**
   * Returns true if IndexedDB writes for `userId` (and optional `epoch`) are allowed.
   * When enforcement is active (always in the running app), writes are strictly blocked
   * after logout (`activeAccountId === null`) or once the account/epoch has changed.
   */
  canWriteToStorage(userId: string, expectedEpoch?: number): boolean {
    if (!userId) return false;
    if (!this.enforced) return true;
    return this.isCurrent(userId, expectedEpoch);
  }

  /**
   * Activates `accountId`. If switching from a different account (or uninitialized),
   * increments epoch and aborts any in-flight work belonging to the previous epoch first.
   */
  activate(accountId: string): AccountScope {
    if (!accountId) {
      throw new AccountScopeError("Cannot activate empty account", null, this.activeAccountId);
    }
    if (this.enforced && this.activeAccountId === accountId && !this.controller.signal.aborted) {
      return {
        accountId: this.activeAccountId,
        epoch: this.epoch,
        signal: this.controller.signal,
      };
    }

    const prevController = this.controller;
    const prevAccount = this.activeAccountId;
    this.epoch += 1;
    this.activeAccountId = accountId;
    this.controller = new AbortController();
    this.enforced = true;

    if (!prevController.signal.aborted) {
      prevController.abort(
        new AccountScopeError("Account switched", prevAccount, accountId)
      );
    }

    return {
      accountId: this.activeAccountId,
      epoch: this.epoch,
      signal: this.controller.signal,
    };
  }

  /**
   * Unconditionally invalidates all in-flight work BEFORE any storage clearing occurs.
   * Increments epoch, aborts the previous AbortController, and transitions to `nextAccountId`.
   */
  invalidate(nextAccountId: string | null = null, reason = "Account session invalidated"): AccountGuardState {
    const prevController = this.controller;
    const prevAccount = this.activeAccountId;

    this.epoch += 1;
    this.activeAccountId = nextAccountId;
    this.controller = new AbortController();
    this.enforced = true;

    if (!prevController.signal.aborted) {
      prevController.abort(new AccountScopeError(reason, prevAccount, nextAccountId));
    }

    return this.getState();
  }

  /**
   * Captures a bound scope for a private request or async workflow.
   * Fails closed if no active account matches `expectedAccountId`.
   */
  captureScope(expectedAccountId?: string, expectedEpoch?: number): AccountScope {
    const resolvedAccountId = expectedAccountId ?? this.activeAccountId;
    if (!resolvedAccountId) {
      throw new AccountScopeError(
        "No active account for private operation",
        expectedAccountId ?? null,
        this.activeAccountId
      );
    }

    if (this.enforced) {
      if (!this.isCurrent(resolvedAccountId, expectedEpoch)) {
        throw new AccountScopeError(
          "Private operation bound to stale account scope",
          resolvedAccountId,
          this.activeAccountId
        );
      }
      return {
        accountId: resolvedAccountId,
        epoch: this.epoch,
        signal: this.controller.signal,
      };
    }

    // Standalone/uninitialized usage (e.g. direct unit test without provider):
    // still bind to the caller's explicit accountId and current controller signal.
    return {
      accountId: resolvedAccountId,
      epoch: expectedEpoch ?? this.epoch,
      signal: this.controller.signal,
    };
  }

  resetForTesting(): void {
    this.activeAccountId = null;
    this.epoch = 0;
    this.controller = new AbortController();
    this.enforced = false;
  }
}

export const accountGuard = new AccountSessionGuard();

export type AccountBroadcastEvent =
  | {
      type: "SIGN_OUT";
      previousAccountId: string | null;
      senderId: string;
      ts: number;
    }
  | {
      type: "ACCOUNT_SWITCH";
      accountId: string;
      previousAccountId: string | null;
      senderId: string;
      ts: number;
    };

export interface AccountBroadcaster {
  senderId: string;
  publishSignOut: (previousAccountId: string | null) => void;
  publishAccountSwitch: (accountId: string, previousAccountId: string | null) => void;
  close: () => void;
}

function makeSenderId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseBroadcastEvent(raw: unknown): AccountBroadcastEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.senderId !== "string" || typeof r.ts !== "number") return null;
  if (r.type === "SIGN_OUT") {
    return {
      type: "SIGN_OUT",
      previousAccountId: typeof r.previousAccountId === "string" ? r.previousAccountId : null,
      senderId: r.senderId,
      ts: r.ts,
    };
  }
  if (r.type === "ACCOUNT_SWITCH" && typeof r.accountId === "string" && r.accountId.length > 0) {
    return {
      type: "ACCOUNT_SWITCH",
      accountId: r.accountId,
      previousAccountId: typeof r.previousAccountId === "string" ? r.previousAccountId : null,
      senderId: r.senderId,
      ts: r.ts,
    };
  }
  return null;
}

/**
 * Cross-tab account event broadcaster using BroadcastChannel with a localStorage
 * `storage` event fallback so sign-outs and account switches propagate immediately
 * across every open tab on the same origin.
 */
export function createAccountBroadcaster(
  onEvent: (event: AccountBroadcastEvent) => void,
  opts?: {
    senderId?: string;
    channelFactory?: (name: string) => BroadcastChannel | null;
    targetWindow?: Pick<Window, "addEventListener" | "removeEventListener" | "localStorage"> | null;
  }
): AccountBroadcaster {
  const senderId = opts?.senderId ?? makeSenderId();
  const win = opts?.targetWindow !== undefined
    ? opts.targetWindow
    : typeof window !== "undefined"
      ? window
      : null;

  let channel: BroadcastChannel | null = null;
  try {
    if (opts?.channelFactory) {
      channel = opts.channelFactory(ACCOUNT_BROADCAST_CHANNEL);
    } else if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(ACCOUNT_BROADCAST_CHANNEL);
    }
  } catch {
    channel = null;
  }

  const seenEvents = new Set<string>();
  const dispatch = (evt: AccountBroadcastEvent | null) => {
    if (!evt || evt.senderId === senderId) return;
    const dedupeKey = `${evt.senderId}:${evt.ts}:${evt.type}:${evt.type === "ACCOUNT_SWITCH" ? evt.accountId : ""}`;
    if (seenEvents.has(dedupeKey)) return;
    seenEvents.add(dedupeKey);
    if (seenEvents.size > 64) {
      const first = seenEvents.values().next().value;
      if (first) seenEvents.delete(first);
    }
    onEvent(evt);
  };

  const handleChannelMessage = (e: MessageEvent) => {
    dispatch(parseBroadcastEvent(e.data));
  };

  if (channel) {
    channel.addEventListener("message", handleChannelMessage);
  }

  const handleStorage = (e: StorageEvent) => {
    if (e.key === ACCOUNT_EVENT_STORAGE_KEY && e.newValue) {
      try {
        dispatch(parseBroadcastEvent(JSON.parse(e.newValue)));
      } catch {
        // Ignore malformed storage payload
      }
      return;
    }

    if (e.key === LAST_USER_STORAGE_KEY) {
      if (!e.newValue) {
        let prevId: string | null = null;
        if (e.oldValue) {
          try {
            const parsed = JSON.parse(e.oldValue) as { id?: unknown };
            if (typeof parsed?.id === "string") prevId = parsed.id;
          } catch {
            // ignore
          }
        }
        onEvent({
          type: "SIGN_OUT",
          previousAccountId: prevId,
          senderId: "storage-fallback",
          ts: Date.now(),
        });
      } else {
        try {
          const parsed = JSON.parse(e.newValue) as { id?: unknown };
          if (typeof parsed?.id === "string" && parsed.id) {
            onEvent({
              type: "ACCOUNT_SWITCH",
              accountId: parsed.id,
              previousAccountId: null,
              senderId: "storage-fallback",
              ts: Date.now(),
            });
          }
        } catch {
          // ignore
        }
      }
    }
  };

  if (win) {
    win.addEventListener("storage", handleStorage as EventListener);
  }

  const emit = (evt: AccountBroadcastEvent) => {
    try {
      channel?.postMessage(evt);
    } catch {
      // Non-fatal
    }
    try {
      win?.localStorage?.setItem(ACCOUNT_EVENT_STORAGE_KEY, JSON.stringify(evt));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  };

  return {
    senderId,
    publishSignOut(previousAccountId: string | null) {
      emit({
        type: "SIGN_OUT",
        previousAccountId,
        senderId,
        ts: Date.now(),
      });
    },
    publishAccountSwitch(accountId: string, previousAccountId: string | null) {
      emit({
        type: "ACCOUNT_SWITCH",
        accountId,
        previousAccountId,
        senderId,
        ts: Date.now(),
      });
    },
    close() {
      if (channel) {
        channel.removeEventListener("message", handleChannelMessage);
        try {
          channel.close();
        } catch {
          // ignore
        }
      }
      if (win) {
        win.removeEventListener("storage", handleStorage as EventListener);
      }
    },
  };
}

async function postMessageToServiceWorker(
  payload: Record<string, unknown>,
  timeoutMs = 1500
): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }

  try {
    let target: ServiceWorker | null = navigator.serviceWorker.controller;
    if (!target) {
      const reg = await navigator.serviceWorker.getRegistration?.();
      target = reg?.active ?? reg?.waiting ?? null;
    }
    if (!target) return false;

    if (typeof MessageChannel === "undefined") {
      target.postMessage(payload);
      return true;
    }

    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(false), timeoutMs);
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        resolve(true);
      };
      try {
        target!.postMessage(payload, [channel.port2]);
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

/**
 * Clears private thumbnail cache and cached `/tools/*` shell routes.
 * Sends the clear signal to the Service Worker FIRST so its epoch bumps
 * before cache deletion, preventing any in-flight SW image fetch from
 * repopulating the thumbnail cache after logout or account switch.
 */
export async function clearPrivateCaches(
  reason: "signout" | "account-switch"
): Promise<void> {
  await postMessageToServiceWorker({
    type: "CLEAR_PRIVATE_CACHES",
    reason,
    suspend: reason === "signout",
  });

  if (typeof window === "undefined" || typeof window.caches === "undefined") {
    return;
  }

  try {
    await window.caches.delete(THUMB_CACHE_NAME);
  } catch {
    // Non-fatal
  }

  try {
    const shell = await window.caches.open(SHELL_CACHE_NAME);
    const keys = await shell.keys();
    await Promise.all(
      keys.map((req) => {
        try {
          const u = new URL(req.url);
          if (u.pathname.startsWith("/tools/")) {
            return shell.delete(req);
          }
        } catch {
          // ignore
        }
        return undefined;
      })
    );
  } catch {
    // Non-fatal
  }
}

/**
 * Asks the Service Worker to keep (or drop) the document for one tool detail
 * route. Client-side navigation never reaches the SW as a navigation request,
 * so without this an already-read detail cannot be reopened offline.
 */
export async function syncToolShell(
  toolId: string,
  action: "cache" | "forget"
): Promise<boolean> {
  return postMessageToServiceWorker(
    { type: "TOOL_SHELL", action, path: `/tools/${encodeURIComponent(toolId)}` },
    action === "cache" ? 10000 : 1500
  );
}

export async function notifyServiceWorkerAccountActive(
  accountId: string | null
): Promise<void> {
  await postMessageToServiceWorker({
    type: "ACCOUNT_ACTIVE",
    accountId,
  });
}
