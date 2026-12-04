import { unified } from "unified";
import remarkParse from "remark-parse";
import { isPublicTarget } from "./public-target.ts";

const markdown = unified().use(remarkParse);

export function readmeCover(markup: string, downloadUrl: string) {
  const base = URL.parse(downloadUrl);
  if (base?.origin !== "https://raw.githubusercontent.com") return null;
  const tree = markdown.parse(markup);
  const definitions = new Map(tree.children.flatMap(node =>
    node.type === "definition" ? [[node.identifier, node.url] as const] : [],
  ));
  let cover: string | null = null;
  let score = 0;
  function image(src: string, alt: string) {
    let url = URL.parse(src, base!);
    if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return;
    if (url.hostname === "github.com") {
      const blob = /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.pathname);
      if (blob) url = new URL(`https://raw.githubusercontent.com/${blob[1]}/${blob[2].replace(/^refs\/heads\//, "")}`);
    }
    const path = url.pathname.replace(/%20/g, " ");
    const label = `${alt} ${path.split("/").at(-1)}`;
    if (/\.svgz?$/i.test(path) || !isPublicTarget(url.origin) ||
        /(?:^|\.)shields\.io$/i.test(url.hostname) || /\/(?:badges?|workflows)\//i.test(path) ||
        /\b(?:badges?|logos?|avatars?|icons?|sponsors?|build status)\b/i.test(label.replace(/_/g, " "))) return;
    const rank = /screenshot|screen shot|demo|preview|interface/i.test(label) ? 2 : 1;
    if (rank > score) {
      score = rank;
      cover = url.href;
    }
  }

  type Node = { type: string; url?: string; alt?: string | null; identifier?: string; value?: string; children?: Node[] };
  function visit(node: Node) {
    if (node.type === "image" || node.type === "imageReference") {
      const src = node.url ?? definitions.get(node.identifier ?? "");
      if (src) image(src, node.alt ?? "");
    }
    if (node.type === "html" && !node.value?.trimStart().startsWith("<!--")) {
      for (const tag of (node.value ?? "").matchAll(/<img\b[^>]*>/gi)) {
        const src = /\s+src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag[0]);
        const alt = /\s+alt\s*=\s*["']([^"']*)["']/i.exec(tag[0]);
        if (src) image((src[1] ?? src[2] ?? src[3]).replace(/&amp;/g, "&"), alt?.[1] ?? "");
      }
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  return cover;
}

export async function githubReadmeCover(repo: string) {
  const response = await fetch(`https://api.github.com/repos/${repo}/readme`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw Error("GitHub README HTTP " + response.status);
  const readme = await response.json();
  if (readme.encoding !== "base64" || typeof readme.content !== "string" ||
      typeof readme.download_url !== "string" || readme.content.length > 1_400_000) return null;
  return readmeCover(Buffer.from(readme.content, "base64").toString("utf8"), readme.download_url);
}
