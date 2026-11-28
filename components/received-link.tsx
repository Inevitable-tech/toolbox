"use client";

import { useEffect, useRef, useState } from "react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import { receivedLink } from "@/lib/received-link";

export function ReceivedLink() {
  const { addToolByUrl } = useToolbox();
  const [url, setUrl] = useState<string | null>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    const read = () => { setUrl(receivedLink(location.hash)); setMessage(""); };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  function clear() {
    history.replaceState(history.state, "", location.pathname + location.search);
    setUrl(undefined);
  }
  async function save() {
    if (!url || saving.current) return;
    saving.current = true;
    const originalHash = location.hash;
    setBusy(true);
    try {
      const result = await addToolByUrl(url);
      if (location.hash !== originalHash || result.aborted) return;
      if (result.ok) {
        clear();
        setMessage(result.alreadySaved ? "已在工具库中" : result.offlineQueued ? "已暂存，联网后同步" : "已添加到工具库");
      } else setMessage(result.error || "收藏失败，请重试");
    } catch {
      if (location.hash === originalHash) setMessage("收藏失败，请重试");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  if (url === undefined && !message) return null;
  return <section aria-label="接收分享" className="field-plate mb-4 flex flex-wrap items-center gap-3 p-4">
    <div className="min-w-0 flex-1"><p role="status">{message || (url ? "收藏分享的网址？" : "分享内容中没有有效网址")}</p>{url && <p className="break-all text-sm text-muted-foreground">{url}</p>}</div>
    {url && <Button disabled={busy} onClick={save}>收藏</Button>}
    <Button variant="ghost" disabled={busy} onClick={()=>{clear();setMessage("");}}>关闭</Button>
  </section>;
}
