"use client";

import * as React from "react";
import { X } from "lucide-react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import { canonicalizeUrl } from "@/lib/url-parser";

export function ClipboardOffer({ ref }: { ref: React.Ref<{ readClipboard(): void }> }) {
  const { user, accountEpoch, tools, pendingImports, addToolByUrl } = useToolbox();
  const [url, setUrl] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [paste, setPaste] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const dismissed = React.useRef("");
  const sequence = React.useRef(0);
  const lock = React.useRef(false);
  const manualRead = React.useRef(false);
  const saved = React.useMemo(() => new Set([...tools, ...pendingImports].map(t => canonicalizeUrl(t.canonicalUrl).canonicalUrl)), [tools, pendingImports]);
  const savedRef = React.useRef(saved);
  savedRef.current = saved;

  const offer = React.useCallback((text: string, manual: boolean) => {
    const candidate = canonicalizeUrl(text).canonicalUrl;
    const exists = candidate && savedRef.current.has(candidate);
    if (!manual && (lock.current || candidate === dismissed.current)) return;
    setUrl(candidate && !exists ? candidate : "");
    setNotice(manual && !candidate ? "剪贴板里没有可收藏的网址" : manual && exists ? "已收藏这个网址" : "");
    setPaste(false);
  }, []);

  const read = React.useCallback(async (manual: boolean) => {
    if (lock.current || manualRead.current || document.hidden || (!manual && !document.hasFocus())) return;
    if (manual) manualRead.current = true;
    const ticket = ++sequence.current;
    try {
      if (!manual) {
        const permission = await navigator.permissions.query({ name: "clipboard-read" as PermissionName });
        if (permission.state !== "granted" || ticket !== sequence.current) return;
      }
      const text = await navigator.clipboard.readText();
      if (ticket === sequence.current && !document.hidden) offer(text, manual);
    } catch {
      if (manual && ticket === sequence.current) { setUrl(""); setNotice(""); setPaste(true); }
    } finally { if (manual) manualRead.current = false; }
  }, [offer]);

  React.useEffect(() => {
    const resume = () => { if (document.hidden) { sequence.current++; setUrl(""); } else void read(false); };
    resume();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => { sequence.current++; window.removeEventListener("focus", resume); document.removeEventListener("visibilitychange", resume); };
  }, [read]);

  React.useImperativeHandle(ref, () => ({ readClipboard: () => { void read(true); } }), [read]);

  function close() { sequence.current++; dismissed.current = url; setUrl(""); setNotice(""); setPaste(false); }
  async function save() {
    if (!user || lock.current || !url) return;
    lock.current = true;
    setSaving(true);
    try {
      const result = await addToolByUrl(url, { accountId: user.id, epoch: accountEpoch });
      if (result.ok) { dismissed.current = url; setUrl(""); setNotice(result.alreadySaved ? "已收藏这个网址" : result.offlineQueued ? "已暂存，联网后同步" : "已添加到工具库"); }
      else if (!result.aborted) setNotice(result.error || "收藏失败，请重试");
    } catch { setNotice("收藏失败，请重试"); }
    finally { lock.current = false; setSaving(false); }
  }

  if ((!url || saved.has(url)) && !paste && !notice) return null;
  return <aside aria-label="剪贴板网址" className="fixed inset-x-3 top-[62px] z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-lg">
    <div className="min-w-0 flex-1 text-sm">
      <p role="status" className="font-medium">{notice || (paste ? "粘贴要收藏的网址" : "收藏复制的网址？")}</p>
      {paste && <input autoFocus aria-label="粘贴网址" placeholder="粘贴网址…" className="mt-1 w-full rounded border bg-background px-2 py-1" onPaste={e => { e.preventDefault(); offer(e.clipboardData.getData("text/plain"), true); }} />}
      {url && <p className="truncate text-muted-foreground" title={url}>{url.replace(/^https?:\/\//, "")}</p>}
    </div>
    {url && <Button size="sm" variant="brand" disabled={saving} onClick={save}>{saving ? "收藏中" : "收藏"}</Button>}
    <Button size="icon" variant="ghost" aria-label="关闭剪贴板提示" onClick={close} disabled={saving}><X className="h-4 w-4" /></Button>
  </aside>;
}
