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
import { StateButton } from "@/components/ui/state-button";
import {
  createToolShareLink,
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import { copyTextWithFallback } from "@/lib/share-ui";

interface ToolShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toolId: string;
  toolName: string;
  toolDomain: string;
  userId: string;
  accountEpoch: number;
}

type CopyFeedback =
  | { tone: "idle"; text: "" }
  | { tone: "copied"; text: string }
  | { tone: "manual"; text: string }
  | { tone: "warning"; text: string };

export function ToolShareSheet({
  open,
  onOpenChange,
  toolId,
  toolName,
  toolDomain,
  userId,
  accountEpoch,
}: ToolShareSheetProps) {
  const inputId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const copiedTimerRef = React.useRef<number | null>(null);
  const requestSeqRef = React.useRef(0);

  const [shareUrl, setShareUrl] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = React.useState<CopyFeedback>({
    tone: "idle",
    text: "",
  });
  const [sharingNative, setSharingNative] = React.useState(false);
  const [canNativeShare, setCanNativeShare] = React.useState(false);

  React.useEffect(() => {
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  // Reset cached link whenever tool or signed-in account changes
  React.useEffect(() => {
    requestSeqRef.current += 1;
    setShareUrl("");
    setLoading(false);
    setError(null);
    setCopyFeedback({ tone: "idle", text: "" });
  }, [toolId, userId, accountEpoch]);

  React.useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const ensureShareUrl = React.useCallback(async () => {
    let scope;
    try {
      scope = accountGuard.captureScope(userId, accountEpoch);
    } catch {
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const { path } = await createToolShareLink(toolId, {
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
      const absolute = new URL(path, window.location.origin).href;
      setShareUrl(absolute);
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
      setError(formatActionError(err, "无法生成分享链接，请重试。"));
    } finally {
      if (
        requestSeqRef.current === seq &&
        accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        setLoading(false);
      }
    }
  }, [toolId, userId, accountEpoch]);

  React.useEffect(() => {
    if (!open) {
      setCopyFeedback({ tone: "idle", text: "" });
      return;
    }
    if (!shareUrl && !loading) {
      void ensureShareUrl();
    }
  }, [open, shareUrl, loading, ensureShareUrl]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    if (copiedTimerRef.current) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    const result = await copyTextWithFallback(shareUrl, inputRef.current);
    if (result.copied) {
      setCopyFeedback({ tone: "copied", text: "分享链接已复制到剪贴板" });
      copiedTimerRef.current = window.setTimeout(() => {
        setCopyFeedback({ tone: "idle", text: "" });
      }, 2800);
    } else {
      setCopyFeedback({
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
        title: `${toolName} · Toolbox 工具档案`,
        url: shareUrl,
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setCopyFeedback({
          tone: "warning",
          text: "无法打开系统分享，请复制链接。",
        });
      }
    } finally {
      setSharingNative(false);
    }
  };

  const isCopied = copyFeedback.tone === "copied";

  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      swipeDirection="down"
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="drawer-backdrop fixed inset-0 z-50 bg-[#0f1726]/40 sm:backdrop-blur-[2px]" />
        {/* Mobile: edge-attached bottom sheet. Desktop (sm+): centred card. Flex does the
            positioning so transform stays free for the swipe and the enter/exit. */}
        <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <Drawer.Popup
            className="drawer-popup relative grid max-h-[92dvh] w-full gap-4 overflow-y-auto rounded-t-[16px] border-t border-[var(--border-strong)] bg-card px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_-20px_rgba(19,18,16,0.32)] outline-none sm:max-w-[468px] sm:rounded-[12px] sm:border sm:p-5 sm:shadow-[0_20px_54px_-18px_rgba(19,18,16,0.32),0_3px_0_rgba(19,18,16,0.08)]"
          >
        {/* Grabber: the sheet really drags now (swipe down to dismiss) */}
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
            <Badge variant="brand" className="font-mono text-[10.5px]">
              公开只读链接
            </Badge>
            <span className="truncate font-mono text-[11.5px] text-muted-foreground">
              {toolDomain}
            </span>
          </div>
          <Drawer.Title className="font-editorial text-[20px] font-medium leading-snug tracking-[-0.02em] text-foreground break-words">
            分享「{toolName}」
          </Drawer.Title>
          <Drawer.Description className="text-[12.5px] leading-relaxed text-muted-foreground">
            访客无需登录即可查看，并可收藏到自己的 Toolbox。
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
              <div className="font-medium text-foreground">公开内容</div>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                简介、使用场景、特点、社区评价、网站访问量与最近动态（不被搜索引擎收录）。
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
                你的个人笔记与工具库中的其他条目仅自己可见，不会随链接公开。
              </p>
            </div>
          </div>
        </div>

        {/* Share URL Copy Surface */}
        <div className="space-y-2">
          <label
            htmlFor={inputId}
            className="block text-[12px] font-medium text-foreground"
          >
            分享链接
          </label>

          <div className="min-h-[88px] sm:min-h-9">
          {loading ? (
            <div
              aria-busy="true"
              className="flex h-10 items-center gap-2 rounded-[8px] border border-border bg-[var(--surface-tint)] px-3 text-[12.5px] text-muted-foreground"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand)]" />
              <span>正在生成链接…</span>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex max-h-[88px] flex-wrap items-center justify-between gap-2 overflow-auto rounded-[8px] border border-[var(--negative-border)] sm:max-h-9 sm:flex-nowrap sm:py-0 bg-[var(--negative-soft)] px-3 py-2.5 text-[12.5px] text-[var(--negative)]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{error}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void ensureShareUrl()}
                className="h-7 shrink-0 bg-card text-foreground"
              >
                <RefreshCw className="h-3 w-3" />
                <span>重试</span>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                ref={inputRef}
                id={inputId}
                type="text"
                readOnly
                data-base-ui-swipe-ignore=""
                value={shareUrl}
                aria-label="公开分享链接"
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="h-10 sm:h-9 w-full sm:w-auto sm:flex-1 min-w-0 rounded-[7px] border border-border bg-[var(--surface-tint)] px-3 font-mono text-[12px] text-foreground selection:bg-[#cfe0fc] focus:border-[var(--brand)] focus:bg-card focus:outline-none"
              />
              <StateButton labelKey={isCopied ? "copied" : "copy"}
                type="button"
                variant="brand"
                onClick={handleCopy}
                disabled={!shareUrl}
                className="h-10 sm:h-9 w-full sm:w-auto shrink-0"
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
              </StateButton>
            </div>
          )}

          </div>
          <div className="h-[2lh] overflow-y-auto text-[12px] leading-relaxed">
          {copyFeedback.text && (
            <p
              role="status"
              aria-live="polite"
              className={
                copyFeedback.tone === "copied"
                  ? "sr-only"
                  : copyFeedback.tone === "manual"
                    ? "text-[12px] leading-relaxed text-[var(--brand-ink)]"
                    : "text-[12px] leading-relaxed text-[var(--warning)]"
              }
            >
              {copyFeedback.text}
            </p>
          )}
          </div>
        </div>

        {/* Footer Actions: Preview + Native Share (mobile/supported browsers) + Close */}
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

          <div className="flex items-center gap-2">
            {canNativeShare && shareUrl && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleNativeShare}
                disabled={sharingNative}
                className="h-9 sm:h-8 px-3"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>系统分享</span>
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
