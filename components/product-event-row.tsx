"use client";

import Link from "next/link";
import { useToolbox } from "@/components/providers/toolbox-provider";
import type { ProductEvent } from "@/lib/types";
import { canonicalizeUrl } from "@/lib/url-parser";
import { cn, formatZhDate } from "@/lib/utils";

function safeUrl(raw?: string | null) {
  return raw && /^https?:\/\//i.test(raw) && canonicalizeUrl(raw).canonicalUrl ? raw : undefined;
}

function plain(text?: string | null) {
  return (text || "").replace(/!?(?:\[([^\]]+)\])\([^)]+\)/g,"$1").replace(/\*\*|__|<[^>]+>/g,"").replace(/\s+/g," ").trim();
}

export function formatEventTimeLabel(event: ProductEvent) {
  if (event.timePrecision === "occurred" && event.occurredAt) return "发布于 " + formatZhDate(event.occurredAt);
  if (event.timePrecision === "reported" && event.reportedAt) return "报道于 " + formatZhDate(event.reportedAt);
  return event.discoveredAt ? "发现于 " + formatZhDate(event.discoveredAt) : "日期未知";
}

const brands: Record<string,string> = {"dub.co":"Dub","temporal.io":"Temporal","scale.com":"Scale AI","signoz.io":"SigNoz","middleware.io":"Middleware"};

export function ProductEventRow({event, showToolName = false, highlighted = false}: {
  event: ProductEvent; showToolName?: boolean; highlighted?: boolean;
}) {
  const {user} = useToolbox();
  const sources = (event.sources || []).filter(src => safeUrl(src?.url));
  const domain = event.toolDomain || (sources[0] && new URL(sources[0].url).hostname.replace(/^www\./,""));
  const name = plain(event.toolName);
  const brand = brands[domain || ""] || (name.length <= 28 && !/[|—:]/.test(name) ? name : domain) || "";
  const title = plain(event.title || event.summary);
  const headline = [brand && !title.toLowerCase().includes(brand.toLowerCase()) ? brand : "", title].filter(Boolean).join(" ");
  const href = `/tools/${encodeURIComponent(event.toolId)}?event=${encodeURIComponent(event.id)}#event-${encodeURIComponent(event.id)}`;
  const video = safeUrl(event.video), image = safeUrl(event.image), poster = safeUrl(event.poster);
  function recordOpen() {
    if (user) void fetch(`/api/feed/${encodeURIComponent(event.id)}/open`, {method:"POST",headers:{"X-Toolbox-Account":user.id},keepalive:true}).catch(() => {});
  }
  return <article id={`event-${event.id}`} className={cn("min-w-0 space-y-2 rounded-md px-3 py-4", highlighted && "event-highlight")}>
    <h3 className="break-words text-base font-semibold leading-snug">{showToolName ? <Link href={href}>{headline}</Link> : headline}</h3>
    {event.summary && plain(event.summary) !== title && <p className="text-sm text-muted-foreground">{plain(event.summary)}</p>}
    {video ? <div><video controls preload="none" poster={poster} src={video} className="max-h-72 max-w-full rounded-md" /><a href={video} target="_blank" rel="noreferrer" className="text-xs underline">打开演示视频</a></div> :
      image && <img src={image} alt={headline} loading="lazy" referrerPolicy="no-referrer" className="max-h-72 max-w-full rounded-md object-contain" />}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>{event.type === "feature" ? "新功能" : "更新"}</span><span>{formatEventTimeLabel(event)}</span>
      {event.version && <span>{event.version}</span>}{event.isBackfill && <span>历史补录</span>}
      {event.readers != null && <span>{event.readers} 人打开原文</span>}
      {sources.map(src => <a key={src.url} href={src.url} target="_blank" rel="noreferrer" className="underline underline-offset-2" onClick={recordOpen}>公告原文 · {new URL(src.url).hostname}</a>)}
    </div>
  </article>;
}
