"use client";

import * as React from "react";
import { AnimatedHeight } from "@/components/ui/animated-height";
import {
  AlertTriangle,
  Check,
  CloudOff,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StateButton } from "@/components/ui/state-button";
import { Textarea } from "@/components/ui/textarea";
import {
  createToolNote,
  deleteToolNote,
  extractConflictNote,
  fetchToolNotes,
  formatActionError,
  isAccountMismatchError,
  isNoteVersionConflictError,
  isUnauthorizedError,
  updateToolNote,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import {
  deleteNoteDraft,
  listNoteDrafts,
  putNoteDraft,
  writeCachedNotes,
} from "@/lib/offline/db";
import type { NoteDraft, ToolNote } from "@/lib/types";
import { formatZhDateTime } from "@/lib/utils";

interface ToolNotesSectionProps {
  userId: string;
  accountEpoch?: number;
  toolId: string;
  isOnline: boolean;
  notes: ToolNote[];
  onNotesChange: (notes: ToolNote[]) => void;
  /** "sheet" drops the page plate when the section sits inside a bottom sheet. */
  variant?: "plate" | "sheet";
}

interface ConflictState {
  noteId: string;
  draftBody: string;
  latestServerNote: ToolNote;
}

function isAbortLikeError(err: unknown): boolean {
  return (
    isAccountScopeError(err) ||
    (Boolean(err) && typeof err === "object" && (err as { name?: unknown }).name === "AbortError")
  );
}

export function ToolNotesSection({
  userId,
  accountEpoch,
  toolId,
  isOnline,
  notes,
  onNotesChange,
  variant = "plate",
}: ToolNotesSectionProps) {
  const [newBody, setNewBody] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [hasNewDraft, setHasNewDraft] = React.useState(false);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editBody, setEditBody] = React.useState("");
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [editError, setEditError] = React.useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const [savedDrafts, setSavedDrafts] = React.useState<Record<string, NoteDraft>>({});
  const [conflict, setConflict] = React.useState<ConflictState | null>(null);

  const resolvedEpoch = accountEpoch ?? accountGuard.getEpoch();

  // Restore any local offline/unsaved drafts for this tool & account
  React.useEffect(() => {
    let cancelled = false;
    setNewBody("");
    setHasNewDraft(false);
    setCreateError(null);
    setEditingId(null);
    setEditBody("");
    setEditError(null);
    setConfirmDeleteId(null);
    setDeletingId(null);
    setConflict(null);
    setSavedDrafts({});

    (async () => {
      const drafts = await listNoteDrafts(userId, toolId);
      if (cancelled || !accountGuard.isCurrent(userId, resolvedEpoch)) return;
      const map: Record<string, NoteDraft> = {};
      for (const d of drafts) {
        map[d.noteId] = d;
        if (d.noteId === "new") {
          setNewBody(d.body);
          setHasNewDraft(true);
        }
      }
      setSavedDrafts(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, toolId, resolvedEpoch]);

  const persistNotesCache = React.useCallback(
    (updated: ToolNote[], epoch = resolvedEpoch) => {
      if (!accountGuard.isCurrent(userId, epoch)) return;
      onNotesChange(updated);
      writeCachedNotes(userId, toolId, updated, { epoch }).catch(() => undefined);
    },
    [userId, toolId, resolvedEpoch, onNotesChange]
  );

  const saveDraftLocally = React.useCallback(
    async (
      noteId: string,
      body: string,
      baseVersion?: number | null,
      baseUpdatedAt?: string | null,
      epoch = resolvedEpoch
    ) => {
      if (!accountGuard.isCurrent(userId, epoch)) return;

      const trimmed = body.trim();
      if (!trimmed) {
        await deleteNoteDraft(userId, toolId, noteId, { epoch });
        if (!accountGuard.isCurrent(userId, epoch)) return;
        setSavedDrafts((prev) => {
          const next = { ...prev };
          delete next[noteId];
          return next;
        });
        if (noteId === "new") setHasNewDraft(false);
        return;
      }

      const draft: NoteDraft = {
        key: `${userId}::${toolId}::${noteId}`,
        userId,
        toolId,
        noteId,
        body,
        baseVersion: baseVersion ?? null,
        baseUpdatedAt: baseUpdatedAt ?? null,
        updatedAt: new Date().toISOString(),
      };
      const wrote = await putNoteDraft(draft, { epoch });
      if (!wrote || !accountGuard.isCurrent(userId, epoch)) return;
      setSavedDrafts((prev) => ({ ...prev, [noteId]: draft }));
      if (noteId === "new") setHasNewDraft(true);
    },
    [userId, toolId, resolvedEpoch]
  );

  const clearDraftLocally = React.useCallback(
    async (noteId: string, epoch = resolvedEpoch) => {
      if (!accountGuard.isCurrent(userId, epoch)) return;
      await deleteNoteDraft(userId, toolId, noteId, { epoch });
      if (!accountGuard.isCurrent(userId, epoch)) return;
      setSavedDrafts((prev) => {
        const next = { ...prev };
        delete next[noteId];
        return next;
      });
      if (noteId === "new") setHasNewDraft(false);
    },
    [userId, toolId, resolvedEpoch]
  );

  const handleCreate = async () => {
    const trimmed = newBody.trim();
    if (!trimmed || creating) return;
    let scope;
    try {
      scope = accountGuard.captureScope(userId, resolvedEpoch);
    } catch {
      return;
    }

    setCreateError(null);

    if (!isOnline) {
      await saveDraftLocally("new", newBody, null, null, scope.epoch);
      return;
    }

    setCreating(true);
    try {
      const created = await createToolNote(toolId, trimmed, {
        accountId: scope.accountId,
        epoch: scope.epoch,
        signal: scope.signal,
      });
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      persistNotesCache([created, ...notes], scope.epoch);
      setNewBody("");
      await clearDraftLocally("new", scope.epoch);
    } catch (err) {
      if (
        isAbortLikeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }
      // Preserve input on failure per PRD 41
      await saveDraftLocally("new", newBody, null, null, scope.epoch);
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setCreateError(
          `${formatActionError(err, "保存失败，请稍后重试。")}（输入已保留在本机草稿）`
        );
      }
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setCreating(false);
      }
    }
  };

  const startEdit = (note: ToolNote) => {
    const existingDraft = savedDrafts[note.id];
    setEditingId(note.id);
    setEditBody(existingDraft ? existingDraft.body : note.body);
    setEditError(null);
    setConfirmDeleteId(null);

    // If an offline draft exists and the server version moved ahead, show conflict comparison (PRD 50)
    if (
      existingDraft &&
      ((existingDraft.baseVersion != null && note.version > existingDraft.baseVersion) ||
        (existingDraft.baseUpdatedAt &&
          Date.parse(note.updatedAt) > Date.parse(existingDraft.baseUpdatedAt)))
    ) {
      setConflict({
        noteId: note.id,
        draftBody: existingDraft.body,
        latestServerNote: note,
      });
    } else {
      setConflict(null);
    }
  };

  const handleSaveEdit = async (note: ToolNote, forceVersion?: number) => {
    const trimmed = editBody.trim();
    if (!trimmed || savingEdit) return;
    let scope;
    try {
      scope = accountGuard.captureScope(userId, resolvedEpoch);
    } catch {
      return;
    }

    setEditError(null);

    if (!isOnline) {
      await saveDraftLocally(note.id, editBody, note.version, note.updatedAt, scope.epoch);
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setEditingId(null);
      }
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await updateToolNote(
        toolId,
        {
          id: note.id,
          body: trimmed,
          version: forceVersion ?? note.version,
        },
        {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: scope.signal,
        }
      );
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

      persistNotesCache(
        notes.map((n) => (n.id === updated.id ? updated : n)),
        scope.epoch
      );
      await clearDraftLocally(note.id, scope.epoch);
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setEditingId(null);
        setConflict(null);
      }
    } catch (err) {
      // Account mismatch (409 ACCOUNT_MISMATCH), 401, or aborted scope MUST NOT be
      // treated as a note version conflict and MUST NOT persist drafts or refetch notes.
      if (
        isAbortLikeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }

      // Preserve draft on same-account failure or genuine note version conflict
      await saveDraftLocally(note.id, editBody, note.version, note.updatedAt, scope.epoch);
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

      if (isNoteVersionConflictError(err)) {
        const inlineLatest = extractConflictNote(err, toolId);
        let latestNote: ToolNote | null = inlineLatest;

        try {
          const latestList = await fetchToolNotes(toolId, {
            accountId: scope.accountId,
            epoch: scope.epoch,
            signal: scope.signal,
          });
          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
          persistNotesCache(latestList, scope.epoch);
          latestNote = latestList.find((n) => n.id === note.id) ?? inlineLatest;
        } catch (refreshErr) {
          if (
            isAbortLikeError(refreshErr) ||
            isAccountMismatchError(refreshErr) ||
            isUnauthorizedError(refreshErr) ||
            !accountGuard.isCurrent(scope.accountId, scope.epoch)
          ) {
            return;
          }
          if (inlineLatest) {
            persistNotesCache(
              notes.map((n) => (n.id === inlineLatest.id ? inlineLatest : n)),
              scope.epoch
            );
          }
        }

        if (latestNote && accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          setConflict({
            noteId: note.id,
            draftBody: editBody,
            latestServerNote: latestNote,
          });
          return;
        }
      }

      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setEditError(
          `${formatActionError(err, "保存失败，请稍后重试。")}（修改已保留为本机草稿）`
        );
      }
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setSavingEdit(false);
      }
    }
  };

  const handleDelete = async (noteId: string, version: number) => {
    if (!isOnline || deletingId) return;
    let scope;
    try {
      scope = accountGuard.captureScope(userId, resolvedEpoch);
    } catch {
      return;
    }

    setDeletingId(noteId);
    try {
      await deleteToolNote(toolId, noteId, version, {
        accountId: scope.accountId,
        epoch: scope.epoch,
        signal: scope.signal,
      });
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      persistNotesCache(
        notes.filter((n) => n.id !== noteId),
        scope.epoch
      );
      await clearDraftLocally(noteId, scope.epoch);
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setConfirmDeleteId(null);
      }
    } catch (err) {
      if (
        isAbortLikeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }
      if (isNoteVersionConflictError(err)) {
        try {
          const latestList = await fetchToolNotes(toolId, {
            accountId: scope.accountId,
            epoch: scope.epoch,
            signal: scope.signal,
          });
          if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
            persistNotesCache(latestList, scope.epoch);
            setConfirmDeleteId(null);
            setEditError("该笔记已在其他设备更新，已刷新最新版本，请确认后再删除。");
          }
          return;
        } catch {
          // Fall through to generic message
        }
      }
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setEditError(formatActionError(err, "删除失败，请稍后重试。"));
      }
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setDeletingId(null);
      }
    }
  };

  return (
    <section
      aria-labelledby="section-notes"
      className={variant === "sheet" ? "space-y-4" : "field-plate rounded-[11px] p-4 sm:p-6 space-y-4"}
    >
      <FieldSectionHeader
        id="section-notes"
        title="个人笔记"
        count={notes.length > 0 ? notes.length : undefined}
        meta={
          !isOnline ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <CloudOff className="h-3 w-3" />
              <span>离线草稿</span>
            </span>
          ) : undefined
        }
      />

      {/* Add new note composer */}
      <div className="space-y-2">
        <Textarea
          value={newBody}
          onChange={(e) => {
            const val = e.target.value;
            setNewBody(val);
            if (!isOnline) {
              saveDraftLocally("new", val).catch(() => undefined);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              handleCreate();
            }
          }}
          placeholder="记一条个人笔记…"
          aria-label="添加个人笔记"
          className="min-h-[68px] bg-[var(--surface-tint)] focus:bg-card"
        />

        <div className="h-[2lh] overflow-y-auto break-words text-[12px] text-destructive [scrollbar-gutter:stable]">
          {createError && <p role="alert">{createError}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {hasNewDraft && (
              <Badge variant="brand">
                {isOnline ? "本机草稿" : "已暂存"}
              </Badge>
            )}
            <span className="hidden sm:inline font-mono">⌘↵</span>
          </div>

          <div className="flex items-center gap-2">
            {hasNewDraft && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={async () => {
                  setNewBody("");
                  await clearDraftLocally("new");
                }}
              >
                清空
              </Button>
            )}
            <StateButton busy={creating}
              type="button"
              variant={isOnline ? "default" : "secondary"}
              size="sm"
              disabled={!newBody.trim() || creating}
              onClick={handleCreate}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {!isOnline
                  ? "暂存草稿"
                  : hasNewDraft
                    ? "保存草稿"
                    : "添加笔记"}
              </span>
            </StateButton>
          </div>
        </div>
      </div>

      {/* Existing notes list — plain entries separated by whitespace with a quiet left margin rule */}
      <AnimatedHeight>
      {notes.length > 0 && (
        <div className="space-y-4 pt-1">
          {notes.map((note) => {
            const isEditing = editingId === note.id;
            const localDraft = savedDrafts[note.id];
            const isConfirmingDelete = confirmDeleteId === note.id;
            const noteConflict =
              conflict && conflict.noteId === note.id ? conflict : null;

            return (
              <article
                key={note.id}
                className="border-l-2 border-foreground/20 pl-3.5 space-y-2"
              >
                <AnimatedHeight>
                {isEditing ? (
                  <div className="space-y-2.5">
                    {noteConflict && (
                      <div
                        role="alert"
                        className="rounded-[8px] border border-[var(--brand-border)] bg-[var(--brand-soft)] p-3.5 text-[12.5px] space-y-2.5"
                      >
                        <div className="flex items-center gap-1.5 font-medium text-[var(--brand-ink)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>检测到原笔记已有更新，已保留你的本机草稿供核对</span>
                        </div>
                        <div className="border-l-2 border-[var(--brand)]/55 pl-3 text-[12px] space-y-1">
                          <div className="font-mono text-[11px] text-muted-foreground">
                            云端最新版本（更新于{" "}
                            {formatZhDateTime(noteConflict.latestServerNote.updatedAt)}）：
                          </div>
                          <p className="whitespace-pre-wrap text-foreground">
                            {noteConflict.latestServerNote.body}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="brand"
                            size="sm"
                            disabled={savingEdit}
                            onClick={() =>
                              handleSaveEdit(
                                noteConflict.latestServerNote,
                                noteConflict.latestServerNote.version
                              )
                            }
                          >
                            用我的草稿覆盖保存
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                              await clearDraftLocally(note.id);
                              setEditBody(noteConflict.latestServerNote.body);
                              setConflict(null);
                              setEditingId(null);
                            }}
                          >
                            放弃草稿，保留最新版本
                          </Button>
                        </div>
                      </div>
                    )}

                    <Textarea
                      value={editBody}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditBody(val);
                        if (!isOnline) {
                          saveDraftLocally(
                            note.id,
                            val,
                            note.version,
                            note.updatedAt
                          ).catch(() => undefined);
                        }
                      }}
                      aria-label="编辑笔记内容"
                      className="bg-card"
                    />

                    <div className="h-[2lh] overflow-y-auto break-words text-[12px] text-destructive [scrollbar-gutter:stable]">
          {editError && <p role="alert">{editError}</p>}
        </div>

                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingId(null);
                          setEditError(null);
                          setConflict(null);
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                        取消
                      </Button>
                      <StateButton busy={savingEdit} labelKey={String(isOnline)}
                        type="button"
                        size="sm"
                        disabled={!editBody.trim() || savingEdit}
                        onClick={() => handleSaveEdit(note)}
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{isOnline ? "保存修改" : "保存为本机草稿"}</span>
                      </StateButton>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap text-[13.5px] leading-[1.7] text-foreground">
                      {note.body}
                    </p>

                    {localDraft && (
                      <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[var(--brand-border)] bg-[var(--brand-soft)] px-3 py-1.5 text-[12px] text-[var(--brand-ink)]"
                      >
                        <span>有未保存的本机草稿</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => startEdit(note)}
                        >
                          查看并保存草稿
                        </Button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                      <span className="font-mono">
                        更新于 {formatZhDateTime(note.updatedAt)}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {isConfirmingDelete ? (
                          <>
                            <span className="mr-1 text-[11.5px] text-destructive">
                              确认删除？
                            </span>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={!isOnline || deletingId === note.id}
                              onClick={() => handleDelete(note.id, note.version)}
                              className="touch-hit h-6 px-2 text-[11px]"
                            >
                              {deletingId === note.id ? "删除中…" : "确认"}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                              className="touch-hit h-6 px-2 text-[11px]"
                            >
                              取消
                            </Button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(note)}
                              className="touch-hit inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>编辑</span>
                            </button>
                            <button
                              type="button"
                              disabled={!isOnline}
                              onClick={() => setConfirmDeleteId(note.id)}
                              title={isOnline ? "删除笔记" : "离线时暂不可删除"}
                              className="touch-hit inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>删除</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </>
                )}
                </AnimatedHeight>
              </article>
            );
          })}
        </div>
      )}
      </AnimatedHeight>
    </section>
  );
}
