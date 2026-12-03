"use client";

import * as React from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import {
  AlertCircle,
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  CloudOff,
  Loader2,
} from "lucide-react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import { StateButton } from "@/components/ui/state-button";
import { catalogUrlKey } from "@/lib/library-view";
import {
  buildShareReturnUrl,
  deriveSharedSaveState,
  hasShareSaveIntent,
  stripShareSaveIntent,
} from "@/lib/share-ui";
import { LEGACY_PRODUCTION_ORIGIN } from "@/lib/toolbox-origins";
import { cn } from "@/lib/utils";

interface SaveSharedProps {
  url: string;
  toolName: string;
}

export function SaveShared({ url, toolName }: SaveSharedProps) {
  const {
    user,
    saveLimit,
    accountEpoch,
    authLoading,
    tools,
    toolsLoading,
    pendingImports,
    addToolByUrl,
  } = useToolbox();

  const [busy, setBusy] = React.useState(false);
  const [returningSaving, setReturningSaving] = React.useState(false);
  const [justSavedToolId, setJustSavedToolId] = React.useState<string | null>(null);
  const [offlineQueued, setOfflineQueued] = React.useState(false);
  const [limitReachedByServer, setLimitReachedByServer] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");
  const [returnIntentActive, setReturnIntentActive] = React.useState(false);
  const autoSaveTriggeredRef = React.useRef(false);

  // Detect whether guest returned from Google OAuth after clicking "登录并收藏"
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasShareSaveIntent(window.location.search)) {
      setReturnIntentActive(true);
    }
  }, []);

  // Reset per-account ephemeral save states on account switch/sign-out
  React.useEffect(() => {
    setBusy(false);
    setReturningSaving(false);
    setJustSavedToolId(null);
    setOfflineQueued(false);
    setLimitReachedByServer(false);
    setErrorMessage("");
    autoSaveTriggeredRef.current = false;
  }, [user?.id, accountEpoch, url]);

  const targetKey = React.useMemo(() => catalogUrlKey(url), [url]);

  const existingTool = React.useMemo(
    () =>
      tools.find(
        (item) =>
          !item.offlinePending &&
          item.canonicalUrl &&
          catalogUrlKey(item.canonicalUrl) === targetKey
      ) ?? null,
    [tools, targetKey]
  );

  const isPendingOffline = React.useMemo(
    () =>
      pendingImports.some(
        (item) => item.canonicalUrl && catalogUrlKey(item.canonicalUrl) === targetKey
      ),
    [pendingImports, targetKey]
  );

  const savedCount = React.useMemo(
    () => tools.filter((item) => !item.offlinePending).length,
    [tools]
  );

  const executeSave = React.useCallback(
    async (isReturningFlow: boolean) => {
      if (!user || busy) return;
      setBusy(true);
      if (isReturningFlow) setReturningSaving(true);
      setErrorMessage("");
      setLimitReachedByServer(false);

      try {
        const result = await addToolByUrl(url, {
          accountId: user.id,
          epoch: accountEpoch,
        });
        if (result.aborted) return;

        if (result.ok) {
          if (result.offlineQueued) {
            setOfflineQueued(true);
          } else {
            setJustSavedToolId(result.tool?.id ?? existingTool?.id ?? "saved");
          }
          return;
        }

        if (result.limitReached) {
          setLimitReachedByServer(true);
          return;
        }

        setErrorMessage(result.error || "收藏失败，请重试。");
      } catch {
        setErrorMessage("收藏失败，请稍后重试。");
      } finally {
        setBusy(false);
        setReturningSaving(false);
      }
    },
    [user, busy, addToolByUrl, url, accountEpoch, existingTool?.id]
  );

  // Auto-complete save when returning from Google sign-in with ?save=1
  React.useEffect(() => {
    if (
      !returnIntentActive ||
      autoSaveTriggeredRef.current ||
      authLoading ||
      toolsLoading ||
      !user
    ) {
      return;
    }

    autoSaveTriggeredRef.current = true;
    setReturnIntentActive(false);

    if (typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        stripShareSaveIntent(window.location.href)
      );
    }

    if (existingTool || isPendingOffline) {
      return;
    }
    if (saveLimit !== null && savedCount >= saveLimit) {
      return;
    }

    void executeSave(true);
  }, [
    returnIntentActive,
    authLoading,
    toolsLoading,
    user,
    existingTool,
    isPendingOffline,
    saveLimit,
    savedCount,
    executeSave,
  ]);

  const handleSignInAndSave = async () => {
    if (busy || authLoading) return;
    const callbackUrl = buildShareReturnUrl(window.location.href);
    if (window.location.origin === LEGACY_PRODUCTION_ORIGIN) {
      window.location.assign(
        `/api/auth/signin/google?callbackUrl=${encodeURIComponent(callbackUrl)}`
      );
      return;
    }
    await signIn("google", { callbackUrl });
  };

  const viewState = deriveSharedSaveState({
    authLoading,
    toolsLoading,
    signedIn: Boolean(user),
    saveLimit,
    savedCount,
    existingToolId: existingTool?.id ?? null,
    isPendingOffline,
    returningSaving: returningSaving || (returnIntentActive && Boolean(user)),
    justSavedToolId,
    offlineQueued,
    limitReachedByServer,
  });

  const resolvedSavedToolId =
    viewState.kind === "already_saved"
      ? viewState.toolId && viewState.toolId !== "saved"
        ? viewState.toolId
        : existingTool?.id ?? null
      : null;

  return (
    <div
      data-testid="shared-save-bar"
      className="grid grid-rows-[6.75rem_2.25rem] pt-1 sm:grid-rows-[5.5rem_2.25rem] [&>*:first-child]:min-w-0 [&>*:first-child]:overflow-y-auto"
    >
      {viewState.kind === "checking" && (
        <div
          role="status"
          className="flex items-center gap-2 text-[12.5px] text-muted-foreground"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand)]" />
          <span>正在检查工具库状态…</span>
        </div>
      )}

      {viewState.kind === "signed_out" && (
        <div className="flex flex-col gap-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {viewState.limitNote} · 登录后可记私密笔记并追踪后续更新
          </p>
          <Button
            type="button"
            variant="default"
            onClick={handleSignInAndSave}
            className="h-10 w-full shrink-0 px-4"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>登录并收藏</span>
          </Button>
        </div>
      )}

      {viewState.kind === "returning_saving" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3"
        >
          <Button
            type="button"
            variant="default"
            disabled
            className="h-10 w-full shrink-0 px-4"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="sr-only">正在收藏「{toolName}」…</span>
          </Button>
        </div>
      )}

      {viewState.kind === "already_saved" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <BookmarkCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--positive)]"
            />
            <p className="min-w-0 text-[13.5px] font-medium text-[var(--positive)]">
              {viewState.justSaved ? "已收藏到你的工具库" : "已在你的工具库中"}
            </p>
          </div>
          <Button
            asChild
            variant="outline"
            className="h-10 w-full shrink-0 bg-card px-3.5"
          >
            <Link
              href={
                resolvedSavedToolId
                  ? `/tools/${encodeURIComponent(resolvedSavedToolId)}`
                  : "/"
              }
            >
              <span>查看我的档案</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      )}

      {viewState.kind === "offline_queued" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <CloudOff
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand)]"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13.5px] font-medium text-foreground">
                已暂存待同步
              </p>
              <p className="text-[12px] text-muted-foreground">
                联网后自动收藏。
              </p>
            </div>
          </div>
          <Button
            asChild
            variant="outline"
            className="h-10 w-full shrink-0 bg-card px-3.5"
          >
            <Link href="/">
              <span>前往工具库</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      )}

      {viewState.kind === "limit_reached" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13.5px] font-medium text-[var(--warning)]">
                免费账号收藏已达上限（
                <span className="font-mono tabular-nums">
                  {viewState.used} / {viewState.limit}
                </span>
                ）
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--warning)]/90">
                <span className="block max-h-[2lh] overflow-y-auto break-words">移除一个工具后再回来收藏「{toolName}」。</span>
              </p>
            </div>
          </div>
          <Button
            asChild
            variant="outline"
            className="h-10 w-full shrink-0 border-[var(--warning-border)] bg-card px-3.5 text-foreground hover:border-[var(--warning)]"
          >
            <Link href="/">
              <span>管理我的工具库</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      )}

      {viewState.kind === "ready" && (
        <div className="flex flex-col gap-3">
          <p
            className={cn(
              "text-[12px] leading-relaxed",
              viewState.nearLimit
                ? "font-medium text-[var(--warning)]"
                : "text-muted-foreground"
            )}
          >
            {viewState.capacityNote ?? "收藏后可记私密笔记并追踪后续更新"}
          </p>
          <StateButton busy={busy}
            type="button"
            variant="default"
            onClick={() => void executeSave(false)}
            disabled={busy}
            className="h-10 w-full shrink-0 px-4"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>加入我的工具库</span>
          </StateButton>
        </div>
      )}

      <div className="h-[2lh] overflow-y-auto break-words text-[12px] text-[var(--negative)]">
        {errorMessage && (
          <p
            role="alert"
            className="flex items-start gap-1.5"
          >
            <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </p>
        )}
      </div>
    </div>
  );
}
