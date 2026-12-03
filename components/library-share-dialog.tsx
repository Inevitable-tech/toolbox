"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { Drawer } from "@base-ui/react/drawer";
import { BayerDitherStrip } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
  requestLibraryShare,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import { copyTextWithFallback } from "@/lib/share-ui";

type Feedback =
  | { tone: "idle"; text: "" }
  | { tone: "copied"; text: string }
  | { tone: "manual"; text: string }
  | { tone: "notice"; text: string }
  | { tone: "warning"; text: string };

export function LibraryShareDialog({
  userId,
  accountEpoch,
  isOnline,
}: {
  userId: string;
  accountEpoch: number;
  isOnline: boolean;
}) {
  const inputId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const copiedTimerRef = React.useRef<number | null>(null);
  const requestSeqRef = React.useRef(0);

  const [open, setOpen] = React.useState(false);
  const [sharePath, setSharePath] = React.useState<string | null | undefined>(undefined);
  const [shareUrl, setShareUrl] = React.useState("");
  const [pendingAction, setPendingAction] = React.useState<"load" | "enable" | "disable" | null>(
    null
  );
  const [confirmRevoke, setConfirmRevoke] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<Feedback>({ tone: "idle", text: "" });
  const [canNativeShare, setCanNativeShare] = React.useState(false);
  const [sharingNative, setSharingNative] = React.useState(false);

  React.useEffect(() => {
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  React.useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const clearCopiedTimer = () => {
    if (copiedTimerRef.current) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  };

  const runShareRequest = React.useCallback(
    async (method: "GET" | "POST" | "DELETE") => {
      let scope;
      try {
        scope = accountGuard.captureScope(userId, accountEpoch);
      } catch {
        return;
      }

      const seq = ++requestSeqRef.current;
      const action = method === "GET" ? "load" : method === "POST" ? "enable" : "disable";
      clearCopiedTimer();
      setPendingAction(action);
      setError(null);
      if (method !== "GET") {
        setFeedback({ tone: "idle", text: "" });
      }

      try {
        const share = await requestLibraryShare(method, {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: scope.signal,
        });
        if (
          requestSeqRef.current !== seq ||
          !accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          return;
        }
        setSharePath(share.path);
        setShareUrl(
          share.path && typeof window !== "undefined"
            ? new URL(share.path, window.location.origin).href
            : ""
        );
        setConfirmRevoke(false);
        if (method === "DELETE") {
          setFeedback({ tone: "notice", text: "分享已关闭，旧链接已失效。" });
        }
      } catch (err) {
        if (
          requestSeqRef.current !== seq ||
          isAccountScopeError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err) ||
          !accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          return;
        }
        const fallback =
          method === "GET"
            ? "无法读取分享状态，请重试。"
            : method === "POST"
              ? "无法开启分享，请重试。"
              : "无法关闭分享，请重试。";
        setError(formatActionError(err, fallback));
      } finally {
        if (
          requestSeqRef.current === seq &&
          accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          setPendingAction(null);
        }
      }
    },
    [userId, accountEpoch]
  );

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setConfirmRevoke(false);
      setFeedback({ tone: "idle", text: "" });
      void runShareRequest("GET");
    } else {
      clearCopiedTimer();
      setConfirmRevoke(false);
      setFeedback({ tone: "idle", text: "" });
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    clearCopiedTimer();
    const result = await copyTextWithFallback(shareUrl, inputRef.current);
    if (result.copied) {
      setFeedback({ tone: "copied", text: "分享链接已复制到剪贴板" });
      copiedTimerRef.current = window.setTimeout(() => {
        setFeedback({ tone: "idle", text: "" });
      }, 2800);
    } else {
      setFeedback({
        tone: "manual",
        text: "已选中链接，请按 ⌘C / Ctrl+C 或长按复制。",
      });
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !canNativeShare || sharingNative) return;
    setSharingNative(true);
    try {
      await navigator.share({
        title: "我的 Toolbox 工具库",
        url: shareUrl,
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setFeedback({
          tone: "warning",
          text: "无法打开系统分享，请复制链接。",
        });
      }
    } finally {
      setSharingNative(false);
    }
  };

  const busy = pendingAction !== null;
  const isInitialLoading = pendingAction === "load" && sharePath === undefined;
  const isCopied = feedback.tone === "copied";
  const mutationsDisabled = busy || !isOnline;

  return (
    <Drawer.Root open={open} onOpenChange={handleOpenChange} swipeDirection="down">
      <Drawer.Trigger
        disabled={!isOnline}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!isOnline}
            title={!isOnline ? "离线模式无法管理分享链接" : "分享整个工具库"}
            className="touch-hit"
          />
        }
      >
        <Share2 aria-hidden="true" className="h-3.5 w-3.5" />
        <span>分享工具库</span>
      </Drawer.Trigger>

      <Drawer.Portal>
        <Drawer.Backdrop className="drawer-backdrop fixed inset-0 z-50 bg-[#0f1726]/40 sm:backdrop-blur-[2px]" />
        <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <Drawer.Popup className="drawer-popup relative grid max-h-[92dvh] w-full gap-4 overflow-y-auto rounded-t-[16px] border-t border-[var(--border-strong)] bg-card px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_-20px_rgba(19,18,16,0.32)] outline-none sm:max-w-[468px] sm:rounded-[12px] sm:border sm:p-5 sm:shadow-[0_20px_54px_-18px_rgba(19,18,16,0.32),0_3px_0_rgba(19,18,16,0.08)]">
            {/* Mobile drag grabber */}
            <div
              aria-hidden="true"
              className="mx-auto -mt-0.5 mb-0.5 h-1 w-9 rounded-full bg-[var(--border-strong)]/80 sm:hidden"
            />

            <Drawer.Close
              data-base-ui-swipe-ignore=""
              className="touch-hit absolute right-3.5 top-3.5 rounded-[6px] p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--brand)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">关闭</span>
            </Drawer.Close>

            <div className="flex flex-col space-y-1.5 pr-7 text-left">
              <div className="flex flex-wrap items-center gap-2">
                {shareUrl ? (
                  <>
                    <Badge variant="positive" className="font-mono text-[10.5px]">
                      已开启分享
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      实时同步
                    </span>
                  </>
                ) : sharePath === null ? (
                  <Badge variant="outline" className="font-mono text-[10.5px]">
                    未开启
                  </Badge>
                ) : (
                  <Badge variant="brand" className="font-mono text-[10.5px]">
                    公开只读链接
                  </Badge>
                )}
              </div>
              <Drawer.Title className="font-editorial text-[20px] font-medium leading-snug tracking-[-0.02em] text-foreground">
                分享工具库
              </Drawer.Title>
              <Drawer.Description className="text-[12.5px] leading-relaxed text-muted-foreground">
                通过一个长期公开链接分享你的工具库，访客无需登录即可浏览。
              </Drawer.Description>
            </div>

            <BayerDitherStrip cols={56} rows={2} direction="ltr" className="h-[3px]" />

            {/* Visibility & Privacy Boundary */}
            <div className="divide-y divide-border/75 rounded-[9px] border border-border bg-[var(--surface-tint)] text-[12.5px]">
              <div className="flex items-start gap-2.5 px-3.5 py-2.5">
                <Globe
                  aria-hidden="true"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--brand)]"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-foreground">公开且实时同步</div>
                  <p className="text-[12px] leading-relaxed text-muted-foreground">
                    可分享工具的名称、网址与简介；之后新增或移除的工具会自动更新（不被搜索引擎收录）。
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 px-3.5 py-2.5">
                <Lock
                  aria-hidden="true"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--positive)]"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-foreground">始终私密</div>
                  <p className="text-[12px] leading-relaxed text-muted-foreground">
                    你的个人笔记、账号信息，以及可能含隐私信息的网址会自动排除，仅自己可见。
                  </p>
                </div>
              </div>
            </div>

            {/* Share State & Action Surface */}
            <div className="space-y-2.5">
              {error && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3 py-2.5 text-[12.5px] text-[var(--negative)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span className="break-words">{error}</span>
                  </span>
                  {sharePath === undefined && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutationsDisabled}
                      onClick={() => void runShareRequest("GET")}
                      className="h-7 shrink-0 bg-card text-foreground"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>重试</span>
                    </Button>
                  )}
                </div>
              )}

              {!isOnline && (
                <p
                  role="status"
                  className="rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-[12px] text-[var(--warning)]"
                >
                  当前处于离线模式，联网后可开启或关闭分享。
                </p>
              )}

              {isInitialLoading ? (
                <div
                  aria-busy="true"
                  className="flex h-10 items-center gap-2 rounded-[8px] border border-border bg-[var(--surface-tint)] px-3 text-[12.5px] text-muted-foreground"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand)]" />
                  <span>正在读取分享状态…</span>
                </div>
              ) : shareUrl ? (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={inputId}
                      className="block text-[12px] font-medium text-foreground"
                    >
                      公开分享链接
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        ref={inputRef}
                        id={inputId}
                        type="text"
                        readOnly
                        data-base-ui-swipe-ignore=""
                        value={shareUrl}
                        aria-label="工具库分享链接"
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        className="h-10 sm:h-9 w-full sm:w-auto sm:flex-1 min-w-0 rounded-[7px] border border-border bg-[var(--surface-tint)] px-3 font-mono text-[12px] text-foreground selection:bg-[#cfe0fc] focus:border-[var(--brand)] focus:bg-card focus:outline-none"
                      />
                      <Button
                        type="button"
                        variant="brand"
                        onClick={handleCopy}
                        disabled={busy}
                        className="h-10 sm:h-9 w-full sm:w-auto sm:min-w-[104px] shrink-0"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>复制链接</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {confirmRevoke && (
                    <div
                      role="alert"
                      className="flex flex-col gap-2.5 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] p-3 text-[12px] text-[var(--negative)]"
                    >
                      <p className="leading-relaxed">
                        关闭后当前链接将立即失效，已分享给他人也无法再打开；之后重新开启会生成新链接。
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmRevoke(false)}
                          className="h-7 bg-card text-foreground"
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={mutationsDisabled}
                          onClick={() => void runShareRequest("DELETE")}
                          className="h-7"
                        >
                          {pendingAction === "disable" ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>正在关闭…</span>
                            </>
                          ) : (
                            <span>确认关闭</span>
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : sharePath === null ? (
                <div className="flex flex-col gap-3 rounded-[9px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-tint)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                    {feedback.tone === "notice"
                      ? feedback.text
                      : "当前未开启分享。开启后会生成一个专属公开链接。"}
                  </p>
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    disabled={mutationsDisabled}
                    onClick={() => void runShareRequest("POST")}
                    className="h-9 sm:h-8 w-full sm:w-auto shrink-0 px-3.5"
                  >
                    {pendingAction === "enable" ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>正在开启…</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="h-3.5 w-3.5" />
                        <span>开启分享</span>
                      </>
                    )}
                  </Button>
                </div>
              ) : null}

              {feedback.text && feedback.tone !== "notice" && (
                <p
                  role="status"
                  aria-live="polite"
                  className={
                    feedback.tone === "copied"
                      ? "sr-only"
                      : feedback.tone === "manual"
                        ? "text-[12px] leading-relaxed text-[var(--brand-ink)]"
                        : "text-[12px] leading-relaxed text-[var(--warning)]"
                  }
                >
                  {feedback.text}
                </p>
              )}
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/75 pt-3">
              {shareUrl ? (
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="touch-hit inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-[var(--brand-ink)]"
                >
                  <span>预览公开页</span>
                  <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-70" />
                </a>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-1.5 sm:gap-2">
                {canNativeShare && shareUrl && !confirmRevoke && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleNativeShare}
                    disabled={sharingNative || busy}
                    className="h-9 sm:h-8 px-3"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>系统分享</span>
                  </Button>
                )}
                {shareUrl && !confirmRevoke && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={mutationsDisabled}
                    onClick={() => setConfirmRevoke(true)}
                    className="h-9 sm:h-8 px-2.5 text-muted-foreground hover:bg-[var(--negative-soft)] hover:text-[var(--negative)]"
                  >
                    关闭分享
                  </Button>
                )}
                <Drawer.Close
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 sm:h-8 px-3"
                    />
                  }
                >
                  完成
                </Drawer.Close>
              </div>
            </div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
