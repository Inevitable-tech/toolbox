import { notFound } from "next/navigation";
import { attachTraffic } from "@/lib/server/library";
import { ToolTrafficSection } from "@/components/tool-traffic-section";
import { db } from "@/lib/server/base";
import { normalizeToolDetail } from "@/lib/api/client";
import { ToolBanner } from "@/components/tool-banner";
import { CommunityReviewSection } from "@/components/community-review-section";
import { SaveShared } from "./save";
export const dynamic="force-dynamic";
export const metadata={robots:{index:false,follow:false}};
export default async function Shared({params}:{params:Promise<{token:string}>}) {
  const {token}=await params;
  if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) notFound();
  const [row]=await db()`SELECT p.id,p.name,p.url,p.domain,p.detail,p.feedback AS community FROM products p JOIN library l ON l.product_id=p.id WHERE l.share_token=${token}`;
  if(!row) notFound();
  const t=normalizeToolDetail((await attachTraffic([row]))[0]);
  const events=await db()`SELECT title,url FROM events WHERE product_id=${row.id} ORDER BY at DESC LIMIT 20`;
  return <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8"><a href="/" className="font-editorial text-xl">Toolbox</a><ToolBanner name={t.name} domain={t.domain} screenshotUrl={t.screenshotUrl} size="detail" showTitleOverlay={false}/><h1 className="font-editorial text-3xl">{t.name}</h1><a className="underline" href={t.canonicalUrl}>{t.domain}</a><p>{t.description}</p><SaveShared url={t.canonicalUrl}/>{[["使用场景",t.useCases],["特点",t.features]].map(([title,items])=>Array.isArray(items)&&items.length>0&&<section key={String(title)}><h2 className="font-semibold">{title}</h2><ul className="list-disc pl-5">{items.map(i=><li key={i}>{i}</li>)}</ul></section>)}<CommunityReviewSection community={t.communityDetail}/>{t.traffic && <ToolTrafficSection traffic={t.traffic}/>} {events.length>0&&<section><h2 className="font-semibold">最近动态</h2>{events.map(e=><p key={e.url+e.title}><a className="underline" href={e.url}>{e.title}</a></p>)}</section>}</main>;
}
