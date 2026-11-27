"use client";

import * as React from "react";
import { AlertCircle, Check, Clipboard, Loader2, X } from "lucide-react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import { catalogUrlKey } from "@/lib/library-view";
import { canonicalizeUrl } from "@/lib/url-parser";
import { cn } from "@/lib/utils";

const CLIPBOARD_PROMPT_DISMISSED = "toolbox:clipboard-prompt-dismissed";

type OfferNoticeTone = "info" | "ok" | "warning" | "error";

export function ClipboardOffer({
  ref,
}: {
  ref: React.Ref<{ readClipboard(): void }>;
}) {
  const { user, saveLimit, accountEpoch, tools, pendingImports, addToolByUrl } =
    useToolbox();
  const [showPermissionPrompt, setShowPermissionPrompt] = React.useState(false);
  const permissionPromptDismissed = React.useRef(false);
  const [url, setUrl] = React.useState("");
  const [notice, setNotice] = React.useState<{
    tone: OfferNoticeTone;
    text: string;
  } | null>(null);
  const [paste, setPaste] = React.useState(false);
  const [pasteValue, setPasteValue] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const dismissed = React.useRef("");
  const sequence = React.useRef(0);
  const lock = React.useRef(false);
  const manualRead = React.useRef(false);

  const saved = React.useMemo(
    () =>
      new Set(
        [...tools, ...pendingImports]
          .map((t) => catalogUrlKey(t.canonicalUrl))
          .filter(Boolean)
      ),
    [tools, pendingImports]
  );
  const savedRef = React.useRef(saved);
  savedRef.current = saved;

  const savedCount = React.useMemo(
    () => tools.filter((t) => !t.offlinePending).length,
    [tools]
  );
  const atFreeLimit = saveLimit !== null && savedCount >= saveLimit;

  const offer = React.useCallback((text: string, manual: boolean) => {
    const candidate = canonicalizeUrl(text).canonicalUrl;
    const exists = Boolean(candidate && savedRef.current.has(candidate));
    if (!manual && (lock.current || candidate === dismissed.current)) return;
    setUrl(candidate && !exists ? candidate : "");
    setPaste(false);
    setPasteValue("");
    if (manual && !candidate) {
      setNotice({ tone: "info", text: "剪贴板里没有可收藏的公开网址" });
    } else if (manual && exists) {
      setNotice({ tone: "ok", text: "工具库中已收藏这个网址" });
    } else {
      setNotice(null);
    }
  }, []);

  const read = React.useCallback(
    async (manual: boolean) => {
      if (
        lock.current ||
        manualRead.current ||
        document.hidden ||
        (!manual && !document.hasFocus())
      ) {
        return;
      }
      if (manual) {
        manualRead.current = true;
        setShowPermissionPrompt(false);
      }
      const ticket = ++sequence.current;
      try {
        if (!manual) {
          if (!navigator.clipboard?.readText) return;
          const permission = await navigator.permissions?.query({
            name: "clipboard-read" as PermissionName,
          }).catch(() => undefined);
          if (ticket !== sequence.current) return;
          if (permission?.state !== "granted") {
            setShowPermissionPrompt(permission?.state !== "denied" && !permissionPromptDismissed.current);
            return;
          }
          setShowPermissionPrompt(false);
        }
        const text = await navigator.clipboard.readText();
        if (ticket === sequence.current && !document.hidden) offer(text, manual);
      } catch {
        if (manual && ticket === sequence.current) {
          setUrl("");
          setNotice(null);
          setPaste(true);
          setPasteValue("");
        }
      } finally {
        if (manual) manualRead.current = false;
      }
    },
    [offer]
  );

  React.useEffect(() => {
    const resume = () => {
      if (document.hidden) {
        sequence.current++;
        setUrl("");
      } else {
        void read(false);
      }
    };
    try {
      permissionPromptDismissed.current ||= localStorage.getItem(CLIPBOARD_PROMPT_DISMISSED) === "1";
    } catch { /* Keep dismissal for this visit if storage is unavailable. */ }
    resume();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      sequence.current++;
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [read]);

  React.useImperativeHandle(
    ref,
    () => ({
      readClipboard: () => {
        void read(true);
      },
    }),
    [read]
  );

  const close = React.useCallback(() => {
    sequence.current++;
    if (showPermissionPrompt) {
      permissionPromptDismissed.current = true;
      setShowPermissionPrompt(false);
      try { localStorage.setItem(CLIPBOARD_PROMPT_DISMISSED, "1"); } catch { /* In-memory dismissal still applies. */ }
    }
    if (url) dismissed.current = url;
    setUrl("");
    setNotice(null);
    setPaste(false);
    setPasteValue("");
  }, [showPermissionPrompt, url]);

  async function save() {
    if (!user || lock.current || !url) return;
    if (atFreeLimit && saveLimit !== null) {
      setNotice({
        tone: "warning",
        text: `免费账号收藏已达上限（${savedCount} / ${saveLimit}），请先移除一个工具。`,
      });
      return;
    }
    lock.current = true;
    setSaving(true);
    try {
      const result = await addToolByUrl(url, {
        accountId: user.id,
        epoch: accountEpoch,
      });
      if (result.ok) {
        dismissed.current = url;
        setUrl("");
        setNotice({
          tone: "ok",
          text: result.alreadySaved
            ? "工具库中已收藏这个网址"
            : result.offlineQueued
              ? "已暂存，联网后自动同步"
              : "已添加到工具库",
        });
      } else if (!result.aborted) {
        setNotice({
          tone: result.limitReached ? "warning" : "error",
          text: result.error || "收藏失败，请重试",
        });
      }
    } catch {
      setNotice({ tone: "error", text: "收藏失败，请重试" });
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  const visibleUrl = url && !saved.has(url) ? url : "";
  const showEnableAction = showPermissionPrompt && !visibleUrl && !paste && !notice;
  if (!visibleUrl && !paste && !notice && !showEnableAction) return null;

  const tone: OfferNoticeTone = notice?.tone ?? (visibleUrl && atFreeLimit ? "warning" : "info");

  return (
    <aside
      aria-label="剪贴板网址"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !saving) {
          e.stopPropagation();
          close();
        }
      }}
      className={cn(
        "sticky top-[54px] z-20 border-b backdrop-blur-md transition-colors",
        tone === "ok"
          ? "border-[var(--positive-border)] bg-[var(--positive-soft)]/95 text-[var(--positive)]"
          : tone === "warning"
            ? "border-[var(--warning-border)] bg-[var(--warning-soft)]/95 text-[var(--warning)]"
            : tone === "error"
              ? "border-[var(--negative-border)] bg-[var(--negative-soft)]/95 text-[var(--negative)]"
              : "border-[var(--brand-border)]/85 bg-[var(--brand-soft)]/95 text-foreground"
      )}
    >
      <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-6">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[13px]">
          <span className="mt-0.5 shrink-0" aria-hidden="true">
            {tone === "ok" ? (
              <Check className="h-4 w-4 text-[var(--positive)]" />
            ) : tone === "warning" || tone === "error" ? (
              <AlertCircle className="h-4 w-4" />
            ) : (
              <Clipboard className="h-4 w-4 text-[var(--brand)]" />
            )}
          </span>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p role="status" aria-live="polite" className="font-medium leading-snug">
                {notice?.text ||
                  (showEnableAction ? "复制网址后，切回 Toolbox 即可收藏" : paste
                    ? "粘贴要收藏的网址"
                    : atFreeLimit && saveLimit !== null
                      ? `识别到复制的网址（已达 ${saveLimit} 个免费上限）`
                      : "收藏复制的网址？")}
              </p>
              {visibleUrl && (
                <p
                  className="max-w-full truncate font-mono text-[12px] text-muted-foreground"
                  title={visibleUrl}
                >
                  {visibleUrl.replace(/^https?:\/\//, "")}
                </p>
              )}
            </div>

            {paste && (
              <input
                autoFocus
                type="url"
                value={pasteValue}
                onChange={(e) => setPasteValue(e.target.value)}
                aria-label="粘贴网址"
                placeholder="粘贴网址后自动识别，或按 Enter 确认…"
                className="h-9 w-full max-w-[440px] rounded-[7px] border border-border bg-card px-2.5 font-mono text-[12.5px] text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:border-[var(--brand)] focus:outline-none"
                onPaste={(e) => {
                  e.preventDefault();
                  offer(e.clipboardData.getData("text/plain"), true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    offer(pasteValue, true);
                  }
                }}
              />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 ml-auto">
          {showEnableAction && (
            <Button type="button" size="sm" variant="brand" className="touch-hit h-8 px-3" onClick={() => void read(true)}>
              启用剪贴板识别
            </Button>
          )}
          {visibleUrl && !atFreeLimit && (
            <Button
              type="button"
              size="sm"
              variant="brand"
              disabled={saving}
              onClick={save}
              className="touch-hit h-8 px-3"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>收藏中</span>
                </>
              ) : (
                <span>收藏</span>
              )}
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="关闭剪贴板提示"
            onClick={close}
            disabled={saving}
            className="touch-hit h-8 w-8 text-current opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </aside>
  );
}
