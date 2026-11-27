"use client";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToolbox } from "@/components/providers/toolbox-provider";
export function SaveShared({url}:{url:string}) {
  const {user,authLoading,addToolByUrl}=useToolbox();
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function save() {
    if(!user){await signIn("google",{callbackUrl:location.href});return;}
    setBusy(true);
    try {
      const result=await addToolByUrl(url);
      setMessage(result.ok ? result.offlineQueued ? "已暂存待同步" : "已收藏" : result.error || "收藏失败");
    } catch {setMessage("收藏失败，请重试");} finally {setBusy(false);}
  }
  return <div><Button variant="brand" onClick={save} disabled={busy||authLoading}>{user?"加入我的收藏":"登录并收藏"}</Button><small className="ml-3 text-muted-foreground">免费账号可收藏 50 个工具</small><span role="status" className="ml-3">{message}</span></div>;
}
