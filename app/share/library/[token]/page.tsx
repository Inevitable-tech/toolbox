import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  SharedLibraryView,
  type SharedLibraryTool,
} from "@/components/shared-library-view";
import { SharedToolMasthead } from "@/components/shared-tool-masthead";
import { githubCover, githubRepo } from "@/lib/github-repo";
import { huggingFaceCover, huggingFaceModel } from "@/lib/hugging-face";
import { db } from "@/lib/server/base";
import { isPublicTarget } from "@/lib/server/public-target";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "分享的工具库 · Toolbox",
  robots: { index: false, follow: false },
};

type SharedToolRow = {
  id: string;
  name: string;
  url: string;
  domain: string;
  tagline: string | null;
  description: string | null;
  bannerUrl: string | null;
};

function resolvePublicCover(url: string, bannerUrl: string | null): string | null {
  const trimmed = bannerUrl?.trim();
  if (trimmed && (/^\/covers\/[\da-f-]+$/i.test(trimmed) || /^https?:\/\//i.test(trimmed))) {
    return trimmed;
  }
  const repo = githubRepo(url);
  if (repo) return githubCover(repo);
  const parsed = URL.parse(url);
  const model =
    parsed && huggingFaceModel(parsed.hostname.replace(/^www\./, ""), parsed.pathname);
  return model ? huggingFaceCover(model) : null;
}

export default async function SharedLibrary({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) notFound();

  const rows = await db()<(SharedToolRow | { id: null; url: null })[]>`
    SELECT
      p.id,
      p.name,
      p.url,
      p.domain,
      p.detail->>'tagline' AS tagline,
      p.detail->>'description' AS description,
      COALESCE(NULLIF(btrim(p.detail->>'bannerUrl'), ''), '/covers/' || c.id) AS "bannerUrl"
    FROM library_shares s
    LEFT JOIN library l ON l.owner = s.owner
    LEFT JOIN products p ON p.id = l.product_id
    LEFT JOIN website_covers c ON c.product_id = p.id
    WHERE s.token = ${token}
    ORDER BY l.saved_at DESC, l.product_id DESC
  `;
  if (!rows.length) notFound();

  const tools: SharedLibraryTool[] = rows
    .filter((row): row is SharedToolRow => row.id !== null && isPublicTarget(row.url))
    .map((row) => ({
      id: row.id,
      name: row.name,
      url: row.url,
      domain: row.domain,
      summary: row.tagline?.trim() || row.description?.trim() || null,
      screenshotUrl: resolvePublicCover(row.url, row.bannerUrl),
    }));

  return (
    <div className="min-h-dvh flex flex-col dither-canvas-top">
      <SharedToolMasthead label="分享工具库" maxWidthClassName="max-w-[1160px]" />
      <SharedLibraryView tools={tools} />
    </div>
  );
}
