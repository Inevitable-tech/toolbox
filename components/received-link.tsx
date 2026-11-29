"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImportToast, type ImportToastData } from "@/components/import-toast";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import { accountGuard } from "@/lib/offline/account-guard";
import { consumeShareReceipt, receivedLink } from "@/lib/received-link";

function clearShareHash() {
  history.replaceState(history.state, "", location.pathname + location.search);
}

export function ReceivedLink() {
  const { accountEpoch, user, addToolByUrl } = useToolbox();
  const userId = user?.id;
  const [draft, setDraft] = useState<string | null>();
  const [toast, setToast] = useState<ImportToastData | null>(null);
  const saving = useRef(new Set<string>());
  const dismissToast = useCallback(() => setToast(null), []);

  const save = useCallback(async (hash: string, url: string) => {
    if (!userId || saving.current.has(hash)) return;
    saving.current.add(hash);
    const isCurrent = () => location.hash === hash && accountGuard.isCurrent(userId, accountEpoch);
    setDraft(undefined);
    setToast({ id: "share-saving", tone: "info", text: "正在添加到 Toolbox…", busy: true, canUndo: false });
    const showError = (text: string) => {
      setToast({ id: "share-error", tone: "error", text, canUndo: false });
      setDraft(url);
    };

    try {
      const result = await addToolByUrl(url, { accountId: userId, epoch: accountEpoch });
      if (!isCurrent()) return;
      if (!result.ok) {
        showError(result.error || "收藏失败，请重试");
      } else {
        clearShareHash();
        setToast({
          id: "share-saved",
          tone: result.offlineQueued || result.alreadySaved ? "info" : "ok",
          text: result.offlineQueued ? "已暂存，联网后同步" : result.alreadySaved ? "已在工具库中" : "已添加到工具库",
          canUndo: false,
        });
      }
    } catch {
      if (isCurrent()) showError("收藏失败，请重试");
    } finally {
      saving.current.delete(hash);
    }
  }, [accountEpoch, addToolByUrl, userId]);

  useEffect(() => {
    if (!userId) return;
    const read = () => {
      const hash = location.hash;
      const url = receivedLink(hash);
      if (saving.current.has(hash)) return;
      setDraft(undefined);
      setToast(null);
      if (url === undefined) return;

      let authorized = false;
      try {
        authorized = consumeShareReceipt(hash, sessionStorage);
      } catch {
        // The draft remains available when browser storage is disabled.
      }
      if (!authorized) {
        setDraft(url);
      } else if (url) {
        void save(hash, url);
      } else {
        clearShareHash();
        setToast({ id: "share-invalid", tone: "error", text: "分享内容中没有有效网址", canUndo: false });
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [save, userId]);

  return (
    <>
      {draft !== undefined && (
        <section aria-label="接收分享" className="field-plate mb-4 flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p role="status">{draft ? "收藏分享的网址？" : "分享内容中没有有效网址"}</p>
            {draft && <p className="break-all text-sm text-muted-foreground">{draft}</p>}
          </div>
          {draft && <Button onClick={() => void save(location.hash, draft)}>收藏</Button>}
          <Button variant="ghost" onClick={() => { clearShareHash(); setDraft(undefined); dismissToast(); }}>关闭</Button>
        </section>
      )}
      <ImportToast toast={toast} undoing={false} onUndo={() => {}} onDismiss={dismissToast} />
    </>
  );
}
