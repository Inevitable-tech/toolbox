"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StateButton } from "@/components/ui/state-button";
import { Textarea } from "@/components/ui/textarea";
import {
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
  saveToolPrompt,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import { PROMPT_CATEGORIES, type PromptCategory } from "@/lib/prompts";
import type { EnrichmentStatus, SavedPrompt, ToolSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_TITLE_LENGTH = 160;
const MAX_TEXT_LENGTH = 25000;

interface ToolPromptSectionProps {
  userId: string;
  accountEpoch: number;
  toolId: string;
  sourceUrl: string;
  prompt: SavedPrompt;
  enrichmentStatus: EnrichmentStatus;
  enrichmentError?: string | null;
  isOnline: boolean;
  onSaved: (
    updated: ToolSummary,
    scope: { accountId: string; epoch: number }
  ) => Promise<void> | void;
}

function isAbortLikeError(err: unknown): boolean {
  return (
    isAccountScopeError(err) ||
    (Boolean(err) && typeof err === "object" && (err as { name?: unknown }).name === "AbortError")
  );
}

function promptsEqual(a: SavedPrompt, b: SavedPrompt): boolean {
  return (
    a.title === b.title &&
    a.text === b.text &&
    a.category === b.category &&
    a.version === b.version
  );
}

export function ToolPromptSection({
  userId,
  accountEpoch,
  toolId,
  sourceUrl,
  prompt,
  enrichmentStatus,
  enrichmentError,
  isOnline,
  onSaved,
}: ToolPromptSectionProps) {
  const [basePrompt, setBasePrompt] = React.useState<SavedPrompt>(prompt);
  const [title, setTitle] = React.useState(prompt.title);
  const [category, setCategory] = React.useState<PromptCategory>(prompt.category);
  const [text, setText] = React.useState(prompt.text);
  const [newerServerPrompt, setNewerServerPrompt] = React.useState<SavedPrompt | null>(null);

  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const saveSeqRef = React.useRef(0);
  const saveAbortRef = React.useRef<AbortController | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);

  const isDirty =
    title !== basePrompt.title ||
    category !== basePrompt.category ||
    text !== basePrompt.text;

  const isDirtyRef = React.useRef(isDirty);
  isDirtyRef.current = isDirty;

  // Sync incoming prompt updates from enrichment/refresh without clobbering unsaved input
  React.useEffect(() => {
    if (promptsEqual(prompt, basePrompt)) {
      return;
    }

    if (!isDirtyRef.current) {
      setBasePrompt(prompt);
      setTitle(prompt.title);
      setCategory(prompt.category);
      setText(prompt.text);
      setNewerServerPrompt(null);
      return;
    }

    // User has unsaved edits: never overwrite them.
    // If another session saved a newer version, surface a non-destructive notice.
    if (prompt.version > basePrompt.version) {
      setNewerServerPrompt(prompt);
    }
  }, [prompt, basePrompt]);

  React.useEffect(() => {
    return () => {
      saveSeqRef.current += 1;
      saveAbortRef.current?.abort();
      saveAbortRef.current = null;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isEnriching = enrichmentStatus === "pending" || enrichmentStatus === "enriching";
  const isEnrichmentFailed = enrichmentStatus === "failed";
  const trimmedTitle = title.trim();
  const trimmedText = text.trim();

  const canSave =
    isOnline &&
    !saving &&
    trimmedTitle.length > 0 &&
    trimmedText.length > 0 &&
    (isDirty || basePrompt.version === 0);

  const handleCopy = async () => {
    const content = text.trim();
    if (!content) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("已复制提示词");
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      toast.error("复制失败，请选中文本后复制。");
    }
  };

  const handleSave = async () => {
    if (saving || !isOnline) return;

    if (!trimmedTitle) {
      setSaveError("请填写提示词标题。");
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setSaveError(`标题不能超过 ${MAX_TITLE_LENGTH} 个字符。`);
      return;
    }
    if (!trimmedText) {
      setSaveError("请填写提示词内容。");
      return;
    }
    if (trimmedText.length > MAX_TEXT_LENGTH) {
      setSaveError(`提示词内容不能超过 ${MAX_TEXT_LENGTH} 个字符。`);
      return;
    }

    let scope;
    try {
      scope = accountGuard.captureScope(userId, accountEpoch);
    } catch {
      return;
    }

    saveSeqRef.current += 1;
    const seq = saveSeqRef.current;
    saveAbortRef.current?.abort();
    const localController = new AbortController();
    saveAbortRef.current = localController;

    const isStillCurrent = () =>
      saveSeqRef.current === seq &&
      accountGuard.isCurrent(scope.accountId, scope.epoch);

    const submittedTitle = title;
    const submittedCategory = category;
    const submittedText = text;

    setSaving(true);
    setSaveError(null);
    try {
      const updated = await saveToolPrompt(
        toolId,
        {
          title: trimmedTitle,
          text: trimmedText,
          category,
          version: basePrompt.version,
        },
        {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: localController.signal,
        }
      );
      if (!isStillCurrent()) return;

      const committedPrompt: SavedPrompt = updated.prompt ?? {
        title: trimmedTitle,
        text: trimmedText,
        category,
        version: basePrompt.version + 1,
      };
      setBasePrompt(committedPrompt);
      setTitle((cur) => (cur === submittedTitle ? committedPrompt.title : cur));
      setCategory((cur) => (cur === submittedCategory ? committedPrompt.category : cur));
      setText((cur) => (cur === submittedText ? committedPrompt.text : cur));
      setNewerServerPrompt(null);

      await onSaved(updated, {
        accountId: scope.accountId,
        epoch: scope.epoch,
      });

      if (isStillCurrent()) {
        toast.success("已保存提示词");
      }
    } catch (err) {
      if (
        !isStillCurrent() ||
        isAbortLikeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err)
      ) {
        return;
      }
      setSaveError(formatActionError(err, "保存失败，请稍后重试。"));
    } finally {
      if (saveAbortRef.current === localController) {
        saveAbortRef.current = null;
      }
      if (isStillCurrent()) {
        setSaving(false);
      }
    }
  };

  const handleLoadServerPrompt = () => {
    if (!newerServerPrompt) return;
    setBasePrompt(newerServerPrompt);
    setTitle(newerServerPrompt.title);
    setCategory(newerServerPrompt.category);
    setText(newerServerPrompt.text);
    setNewerServerPrompt(null);
    setSaveError(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleSave();
    }
  };

  return (
    <section
      aria-labelledby="section-prompt-editor"
      className="border-t border-border px-5 py-5 sm:px-6 sm:py-6 space-y-4"
    >
      <FieldSectionHeader
        id="section-prompt-editor"
        title="提示词"
        badge={
          isDirty ? (
            <Badge variant="brand">未保存</Badge>
          ) : basePrompt.version > 0 ? (
            <Badge variant="outline" className="font-mono">
              已保存
            </Badge>
          ) : null
        }
        meta={
          <div className="flex flex-wrap items-center gap-2.5">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                <CloudOff className="h-3 w-3" />
                <span>离线只读</span>
              </span>
            )}
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-hit inline-flex items-center gap-1 font-medium text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
            >
              <span>查看 X 原帖</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-70" />
            </a>
          </div>
        }
      />

      {/* Calm import status guidance (editor stays fully typeable) */}
      {isEnriching && !trimmedText && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[8px] border border-border bg-[var(--surface-tint)] px-3 py-2 text-[12.5px] text-muted-foreground"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--brand)]" />
          <span>正在从 X 导入原文，你也可以直接在此输入或粘贴提示词。</span>
        </div>
      )}

      {!isEnriching && !trimmedText && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-[var(--surface-tint)] px-3 py-2 text-[12.5px] text-muted-foreground"
        >
          <span>
            {isEnrichmentFailed && !enrichmentError
              ? "未能自动读取 X 帖子原文，可打开 X 原帖复制后直接粘贴到这里。"
              : "暂未获取到原文，可打开 X 原帖复制后直接在此输入并保存。"}
          </span>
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="touch-hit inline-flex shrink-0 items-center gap-1 font-medium text-[var(--brand-ink)] hover:underline"
          >
            <span>打开 X 原帖</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </a>
        </div>
      )}

      {/* Non-destructive notice when cloud version moved ahead while user has unsaved edits */}
      {newerServerPrompt && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--brand-border)] bg-[var(--brand-soft)] px-3 py-2 text-[12px] text-[var(--brand-ink)]"
        >
          <span>云端提示词已有更新，当前已保留你的未保存修改。</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoadServerPrompt}
            className="h-6 px-2 text-[11px]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>载入云端版本</span>
          </Button>
        </div>
      )}

      {/* Title field */}
      <div className="space-y-1.5">
        <label
          htmlFor="prompt-title-input"
          className="block text-[12px] font-medium text-muted-foreground"
        >
          标题
        </label>
        <input
          id="prompt-title-input"
          type="text"
          value={title}
          maxLength={MAX_TITLE_LENGTH}
          onChange={(e) => {
            setTitle(e.target.value);
            if (saveError) setSaveError(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder="输入便于搜索的提示词标题…"
          className="flex h-9 w-full rounded-[7px] border border-input bg-[var(--surface-tint)] px-3 text-[13.5px] font-medium text-foreground placeholder:text-muted-foreground/80 transition-colors focus:bg-card focus-visible:outline-none focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring/12"
        />
      </div>

      {/* Category chips */}
      <div className="space-y-1.5">
        <span
          id="prompt-category-label"
          className="block text-[12px] font-medium text-muted-foreground"
        >
          分类
        </span>
        <div
          role="radiogroup"
          aria-labelledby="prompt-category-label"
          className="flex flex-wrap items-center gap-1.5"
        >
          {PROMPT_CATEGORIES.map((item) => {
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setCategory(item.id);
                  if (saveError) setSaveError(null);
                }}
                className={cn(
                  "touch-hit inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                  active
                    ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                    : "border-border bg-card text-muted-foreground hover:border-foreground/35 hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 rounded-[1px] shrink-0 transition-colors",
                    active ? "bg-[var(--brand)]" : "bg-transparent"
                  )}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Directly editable prompt body */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="prompt-text-input"
            className="block text-[12px] font-medium text-muted-foreground"
          >
            提示词内容
          </label>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {text.length.toLocaleString("zh-CN")} 字
          </span>
        </div>
        <Textarea
          id="prompt-text-input"
          value={text}
          maxLength={MAX_TEXT_LENGTH}
          onChange={(e) => {
            setText(e.target.value);
            if (saveError) setSaveError(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder="输入、修改或粘贴提示词内容…"
          aria-label="提示词内容"
          className="min-h-[210px] resize-y bg-[var(--surface-tint)] font-sans text-[13.5px] leading-[1.7] focus:bg-card"
        />
      </div>

      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3 py-2 text-[12.5px] text-[var(--negative)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="break-words">{saveError}</span>
        </div>
      )}

      {/* Action footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
          {!isOnline ? (
            <span>联网后可保存修改</span>
          ) : (
            <span className="hidden sm:inline font-mono">⌘↵ 保存</span>
          )}
          {isDirty && !saving && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setTitle(basePrompt.title);
                setCategory(basePrompt.category);
                setText(basePrompt.text);
                setSaveError(null);
              }}
              className="h-7 px-2 text-[12px]"
            >
              还原
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!trimmedText}
            onClick={handleCopy}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? "已复制" : "复制"}</span>
          </Button>

          <StateButton
            busy={saving}
            labelKey={isDirty || basePrompt.version === 0 ? "save" : "saved"}
            type="button"
            variant="brand"
            size="sm"
            disabled={!canSave}
            onClick={handleSave}
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {!isDirty && basePrompt.version > 0 ? "已保存" : "保存提示词"}
            </span>
          </StateButton>
        </div>
      </div>
    </section>
  );
}
