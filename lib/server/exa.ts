import { logger } from "@sentry/nextjs";
import { xPostId } from "../x-post";
import { readXPost } from "./x-post";
import { githubReadmeCover } from "./github-readme";
import { githubCover, githubRepo } from "../github-repo";
import { huggingFaceCover, huggingFaceModel } from "../hugging-face.ts";
import type { TransactionSql } from "postgres";
import { canonical, db } from "./base";

import { research, reviewPosts, useWorkflow } from "./research-workflow";
import { getDomain } from "tldts";
import { repository, githubThreads, organizationIssues, originalDevPost, affiliatedReporter } from "./community";
import { brief, briefSummary, modelCardInstructions, productBriefSource, productEvidence, productEvidenceLimit, retainProductBrief, review, reviewSummary, selectProductBrief } from "./enrichment";
import { releaseDetails, releaseSummary } from "./release-details";
import { isPublicTarget } from "./public-target";
import { captureWebsite, captureWorkerConfig } from "./website-capture";

export type Page = {
  url: string;
  title?: string;
  text?: string;
  summary?: string;
  author?: string;
  publishedDate?: string;
  extras?: { links?: string[] };
};
type Product = {
  id: string;
  url: string;
  domain: string;
  name: string;
  monitor_id: string | null;
  repo_url?: string;
};
export type Run = {
  id: string;
  monitorId: string;
  status: string;
  output?: {
    results?: Page[];
    content?: { updates?: { url: string; title: string; kind: string; mediaUrl?: string; mediaType?: string }[] };
  };
};
class ProviderError extends Error {
  constructor(readonly status: number, readonly retryAt: Date | null) {
    super("Exa HTTP " + status);
  }
}
async function exa<T>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  if (!process.env.EXA_API_KEY) throw Error("EXA_API_KEY missing");
  const response = await fetch("https://api.exa.ai" + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.EXA_API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
    cache: "no-store",
  });
  if (method === "DELETE" && response.status === 404) return undefined as T;
  if (!response.ok) {
    const header = response.headers.get("retry-after") ?? "";
    const retry = /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header);
    throw new ProviderError(response.status, Number.isFinite(new Date(retry).valueOf()) ? new Date(retry) : null);
  }
  if (method === "DELETE") return undefined as T;
  return (await response.json()) as T;
}
function safe(url: unknown) {
  try {
    return canonical(url);
  } catch {
    return null;
  }
}
function official(p: Pick<Product, "url">, u: URL) {
  const base = new URL(p.url),
    path = base.pathname.replace(/\/$/, "");
  return (
    (u.hostname === base.hostname ||
      u.hostname.endsWith("." + base.hostname)) &&
    (!path || u.pathname === path || u.pathname.startsWith(path + "/"))
  );
}
export async function readProductBrief(p: Pick<Product, "url" | "name">) {
  if (!isPublicTarget(p.url)) throw Error("Private URL excluded from enrichment");
  const workflow = useWorkflow();
  const target = canonical(p.url);
  const model = huggingFaceModel(target.hostname, target.pathname);
  const contentOptions = {
    summary: workflow ? undefined : model ? { ...briefSummary, query: briefSummary.query + " " + modelCardInstructions } : briefSummary,
    text: { maxCharacters: productEvidenceLimit },
    extras: { links: 100 },
  };
  const extract = async (page: Page): Promise<Page> => {
    if (!workflow) return page;
    const text = productEvidence(page.text || "");
    if (!text.trim() || text.trim().toLowerCase() === page.title?.trim().toLowerCase()) return page;
    const result = await research("metadata", { url: model ? target.href : page.url, name: model ?? p.name }, async () => [{ ...page, text }]);
    return result.pages.find(r => r.url === page.url) ?? page;
  };
  const { results } = await exa<{ results: Page[] }>("/contents", { ids: [p.url], ...contentOptions });
  const page = results.find((r) => safe(r.url)?.href === target.href);
  if (!page) throw Error("Official page unavailable");
  if (model) {
    const card = await extract(page);
    return { page, productBrief: { ...brief(card.text || "", card.summary), sourceUrl: page.url }, model };
  }
  const officialLinks = page.extras?.links ?? [];
  async function* findAlternates() {
    const linked = productBriefSource(target, officialLinks.map(url => ({ url })));
    const linkedKey = linked && safe(linked.href)?.href;
    if (linked && linkedKey) {
      const content = await exa<{ results: Page[] }>("/contents", { ids: [linked.href], ...contentOptions });
      const candidate = content.results.find(r => safe(r.url)?.href === linkedKey);
      if (candidate) yield await extract(candidate);
    }
    const search = await exa<{ results: Page[] }>("/search", {
      query: `${target.hostname} ${p.name} official product features documentation examples workflows`,
      includeDomains: [target.hostname],
      numResults: 5,
      contents: contentOptions,
    });
    const candidates = search.results.filter(r =>
      (!linkedKey || safe(r.url)?.href !== linkedKey) && productEvidence(r.text || "").trim()
    );
    const source = productBriefSource(target, candidates);
    const candidate = candidates.find(r => source && URL.parse(r.url)?.href === source.href);
    if (candidate) yield await extract(candidate);
  }
  const productBrief = await selectProductBrief(await extract(page), findAlternates);
  return { page, productBrief };
}

export async function metadata(p: Product, lease: string) {
  const url = new URL(p.url);
  const post = xPostId(url.hostname, url.pathname);
  if (post) {
    const { name, detail } = await readXPost(post);
    const sql = db();
    await sql`UPDATE products SET name=${name},detail=${sql.json(detail)} WHERE id=${p.id} AND
      EXISTS(SELECT 1 FROM jobs WHERE product_id=${p.id} AND kind='metadata' AND lease=${lease})`;
    return;
  }
  const repo = githubRepo(p.url);
  const [{ page, productBrief, model }, readmeCover] = await Promise.all([
    readProductBrief(p),
    repo ? githubReadmeCover(repo).catch(() => undefined) : undefined,
  ]);
  const links = (page.extras?.links || []).map(safe);
  let websiteUrl: string | undefined;
  if (repo) {
    try {
      const response = await fetch("https://api.github.com/repos/" + repo, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        const homepage = safe((await response.json()).homepage);
        if (homepage && homepage.hostname !== "github.com") websiteUrl = homepage.href;
      }
    } catch { /* The repo still has a public link and social preview. */ }
  }
  const name = repo || model || page.title?.split(/ [|–—] /)[0]?.slice(0, 160) || p.name;
  const githubUrl =
    p.domain === "github.com"
      ? p.url
      : links.find(
          (u) =>
            u?.hostname === "github.com" &&
            /^\/[\w.-]+(?:\/[\w.-]+)?\/?$/.test(u.pathname),
        )?.href;
  const xUrl = links.find(
    (u) =>
      u &&
      ["x.com", "twitter.com"].includes(u.hostname) &&
      /^\/(?!intent|share|home)[\w]+\/?$/.test(u.pathname),
  )?.href;
  const detail = {
    websiteUrl,
    githubUrl: githubUrl || null,
    xUrl: xUrl || null,
  };
  await db().begin(async sql => {
    const [current] = await sql`SELECT detail FROM products WHERE id=${p.id} AND
      EXISTS(SELECT 1 FROM jobs WHERE product_id=${p.id} AND kind='metadata' AND lease=${lease}) FOR UPDATE`;
    if (!current) return;
    const refreshed = {
      ...(model && productBrief.description ? productBrief : retainProductBrief(current.detail, productBrief)),
      ...detail,
      bannerUrl: repo
        ? (readmeCover === undefined ? current.detail?.bannerUrl : readmeCover) || githubCover(repo)
        : model ? huggingFaceCover(model) : current.detail?.bannerUrl,
    };
    await sql`UPDATE products SET name=${name},detail=${sql.json(refreshed)} WHERE id=${p.id} AND
      EXISTS(SELECT 1 FROM jobs WHERE product_id=${p.id} AND kind='metadata' AND lease=${lease})`;
  });
}
export async function feedback(p: Product, lease: string) {
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const workflow = useWorkflow();
  const repo = repository(p.domain === "github.com" ? p.url : p.repo_url);
  const brand = getDomain(p.domain)?.split(".")[0] || "";
  const standalone = new URL(p.url).pathname === "/" && p.domain.replace(/^www\./,"") === getDomain(p.domain) && getDomain(p.domain) === getDomain(p.domain, {allowPrivateDomains:true});
  const shortName = standalone && brand ? brand : p.name.split(/ [·|–—] /)[0];
  const unavailableSources: string[] = [];
  async function search(query: string) {
    const {results} = await exa<{results: Page[]}>("/search", {
      query, startPublishedDate: since, numResults: 10,
      contents: {text: {maxCharacters: 6000}, summary: workflow ? undefined : reviewSummary(shortName, p.domain)},
    });
    return results.filter(page => {
      const u = safe(page.url);
      return u && !official(p, u) && (page.author && page.publishedDate && page.text || workflow && u.hostname === "dev.to") &&
        (u.hostname !== "github.com" || /\/(issues|discussions)\/\d+$/i.test(u.pathname));
    }).slice(0, 4);
  }
  async function threads(kind: "issues" | "discussions"): Promise<Page[]> {
    const rows = await githubThreads(repo!, kind, since);
    if (workflow || !rows.length) return rows;
    const {results} = await exa<{results: Page[]}>("/contents", {ids: rows.map(r => r.url), summary: reviewSummary(shortName, p.domain)});
    return rows.map(row => ({...row, summary: results.find(r => r.url.toLowerCase() === row.url.toLowerCase())?.summary}));
  }
  async function read() {
    const sources: Record<string, Promise<Page[]>> = {
      "Chinese community search": search(shortName + " " + p.domain + " 用户实测 使用体验 遇到的问题"),
      "Community search": search(shortName + " " + p.domain + " community firsthand usage experience problems"),
    };
    if (!repo && standalone && workflow) sources["GitHub SDK issues"] = organizationIssues(brand,p.domain,since);
    if (repo) {
      sources["GitHub Issues"] = threads("issues");
      sources["GitHub Discussions"] = threads("discussions");
    }
    const results = await Promise.allSettled(Object.values(sources));
    const pages = results.flatMap((result, i) => {
      if (result.status === "fulfilled") return result.value;
      unavailableSources.push(Object.keys(sources)[i]);
      return [];
    });
    if (results.every(r => r.status === "rejected")) throw results[0].reason;
    return pages;
  }
  const found = await read();
  const candidates = [...new Map(found.map(page => [safe(page.url)?.href, page])).values()];
  const hydrated = await Promise.all(candidates.map(async page => {
    if (!workflow || !page.url.startsWith("https://dev.to/")) return page;
    try { return await originalDevPost(page,brand); }
    catch { return null; }
  }));
  if (hydrated.some(p => !p)) unavailableSources.push("DEV original posts");
  const originals = hydrated.filter((p): p is Page => Boolean(p));
  const pages = workflow ? await reviewPosts({name: shortName, url: p.url}, originals) : originals;
  const observations: Array<NonNullable<ReturnType<typeof review>> & { platform: string; author: string; date: string; url: string }> = [];
  const seen = new Set<string>();
  for (const page of pages) {
    const u = safe(page.url),
      author = page.author?.trim(),
      published = Date.parse(page.publishedDate || "");
    if (
      !u ||
      !author || affiliatedReporter(p.domain, author) ||
      !Number.isFinite(published) ||
      published < Date.parse(since) ||
      published > Date.now() ||
      seen.has(u.href)
    )
      continue;
    const platform = u.hostname.replace(/^www\./, "");
    if (!page.text?.trim() || !page.summary) {
      if (!unavailableSources.includes(platform)) unavailableSources.push(platform);
      continue;
    }
    const observation = review(page.text, page.summary, [p.domain, shortName, p.name, ...(repo && u.hostname === "github.com" && u.pathname.toLowerCase().startsWith("/" + repo.toLowerCase() + "/") ? [page.title || ""] : [])]);
    if (!observation) continue;
    // On comparisons, a verbatim quote about a rival can pass page-level identity checks.
    if (/benchmark|compar(?:e|ison)|対決|对比|横评|比較|\bvs\b/i.test((page.title || "") + " " + u.pathname)) {
      const identifiesProduct = (quote: string) => [shortName,p.domain].some(label => label && quote.toLowerCase().includes(label.toLowerCase()));
      if (!identifiesProduct(observation.benefit)) observation.benefit = "";
      if (!identifiesProduct(observation.drawback)) observation.drawback = "";
      if (!observation.benefit && !observation.drawback && !identifiesProduct(observation.excerpt)) continue;
      observation.excerpt = observation.benefit || observation.drawback || observation.excerpt;
      observation.sentiment = observation.benefit && observation.drawback ? "mixed" : observation.benefit ? "positive" : observation.drawback ? "negative" : "neutral";
    }
    observations.push({
      ...observation,
      platform,
      author: platform === "post.smzdm.com" ? author.split(/\s+(?:新锐生活家|生活家)/u)[0] : author,
      date: page.publishedDate!,
      url: u.href,
    });
    seen.add(u.href);
  }
  const authors = new Map<string, Set<string>>();
  for (const o of observations) {
    const k = o.platform + ":" + o.author.toLowerCase(),
      v = authors.get(k) || new Set<string>();
    v.add(o.sentiment);
    authors.set(k, v);
  }
  const counts = { positive: 0, negative: 0, mixed: 0, neutral: 0 };
  for (const v of authors.values()) {
    if (v.has("mixed") || (v.has("positive") && v.has("negative")))
      counts.mixed++;
    else if (v.has("positive")) counts.positive++;
    else if (v.has("negative")) counts.negative++;
    else counts.neutral++;
  }
  const reasons = (key: "benefit" | "drawback") => observations.flatMap(o =>
    o[key] ? [{ summary: o[key], evidence: [{ platform: o.platform, author: o.author, date: o.date, url: o.url, quote: o[key] }] }] : []
  );
  const data = {
    positives: reasons("benefit"),
    negatives: reasons("drawback"),
    unavailableSources,
    platforms: [...new Set(observations.map(o => o.platform))],
    status:
      authors.size === 0
        ? (unavailableSources.length ? "unavailable" : "empty")
        : authors.size < 5
          ? "insufficient"
          : "ready",
    sampleSize: authors.size,
    positiveRate: authors.size ? counts.positive / authors.size : null,
    counts,
    windowDays: 90,
    checkedAt: new Date().toISOString(),
    observations,
  };
  await db()`UPDATE products SET feedback=${db().json(data)} WHERE id=${p.id} AND EXISTS(SELECT 1 FROM jobs WHERE lease=${lease})`;
}
type Listing<T> = { data: T[]; nextCursor?: string };
async function monitor(sql: TransactionSql, p: Product, reconcile: boolean, publicTarget: boolean) {
  const [saved] =
    await sql`SELECT 1 FROM library WHERE product_id=${p.id} AND funded LIMIT 1`;
  if (!saved || !publicTarget) {
    if (p.monitor_id) {
      await exa(
        "/monitors/" + encodeURIComponent(p.monitor_id),
        undefined,
        "DELETE",
      );
      await sql`UPDATE products SET monitor_id=null,monitor_secret=null WHERE id=${p.id}`;
    }
    if (p.monitor_id || !reconcile) return;
  }
  if (p.monitor_id) {
    // Replay missed deliveries since the last committed run.
    let cursor = "",
      pages = 0;
    do {
      const list = await exa<Listing<Run>>(
        "/monitors/" +
          encodeURIComponent(p.monitor_id) +
          "/runs?limit=100" +
          (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      ).catch(error => {
        if (error instanceof ProviderError && error.status === 404) return null;
        throw error;
      });
      if (!list) {
        await sql`UPDATE products SET monitor_id=null, monitor_secret=null WHERE id=${p.id} AND monitor_id=${p.monitor_id}`;
        await sql`UPDATE jobs SET reconcile_requested=true WHERE product_id=${p.id} AND kind='monitor'`;
        return;
      }
      for (const run of list.data) {
        if (run.status !== "completed") continue;
        const [seen] =
          await sql`SELECT 1 FROM monitor_runs WHERE monitor_id=${p.monitor_id} AND run_id=${run.id}`;
        if (seen) continue;
        const full = await exa<Run>(
          "/monitors/" +
            encodeURIComponent(p.monitor_id) +
            "/runs/" +
            encodeURIComponent(run.id),
        );
        await ingest(p, full, sql);
      }
      cursor = list.nextCursor || "";
      pages++;
    } while (cursor && pages < 10);
    return;
  }
  const url = new URL("/api/webhooks/exa", process.env.NEXTAUTH_URL);
  if (url.protocol !== "https:")
    throw Error("Monitor needs public HTTPS NEXTAUTH_URL");
  // After an ambiguous create, remove orphaned monitors for this exact installation and product.
  let cursor = "";
  if (reconcile)
    do {
      const list: Listing<{
        id: string;
        metadata?: { toolId?: string };
        webhook?: { url?: string };
      }> = await exa(
        "/monitors?limit=100" +
          (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      );
      for (const old of list.data)
        if (old.metadata?.toolId === p.id && old.webhook?.url === url.href) {
          await exa(
            "/monitors/" + encodeURIComponent(old.id),
            undefined,
            "DELETE",
          );
        }
      cursor = list.nextCursor || "";
    } while (cursor);
  if (!saved || !publicTarget) return;
  const created = await exa<{ id: string; webhookSecret: string }>(
    "/monitors",
    {
      name: "Toolbox " + p.url,
      metadata: { toolId: p.id },
      trigger: { type: "interval", period: "1d" },
      webhook: { url: url.href, events: ["monitor.run.completed"] },
      search: {
        query:
          "Official new features and version releases specifically for " +
          p.url +
          ". Return dated release announcements only. Write a short plaintext Chinese headline naming the product and specific change. Preserve release stage and version. Only include media clearly depicting this feature, cited inline in the source text. Exclude logos and generic banners.",
        includeDomains: [p.domain],
        numResults: 10,
      },
      outputSchema: {
        type: "object",
        properties: {
          updates: {
            type: "array",
            items: {
              type: "object",
              properties: {
                url: { type: "string" },
                title: { type: "string" },
                mediaUrl: { type: "string", description: "Optional exact feature screenshot or demo URL from the announcement body" },
                mediaType: { type: "string", enum: ["image", "video"] },
                kind: { type: "string", enum: ["feature", "update"] },
              },
              required: ["url", "title", "kind"],
            },
          },
        },
        required: ["updates"],
      },
    },
  );
  if (!created.id || !created.webhookSecret)
    throw Error("Missing monitor credentials");
  await sql`UPDATE products SET monitor_id=${created.id},monitor_secret=${created.webhookSecret} WHERE id=${p.id} AND monitor_id IS NULL`;
}
export async function ingest(p: Product, run: Run, tx?: TransactionSql) {
  if (run.monitorId !== p.monitor_id || run.status !== "completed" || !run.id)
    return;
  if (!run.output || !Array.isArray(run.output.results))
    throw Error("Missing run output");
  const results = run.output.results,
    updates = run.output.content?.updates;
  if (results.length && !Array.isArray(updates))
    throw Error("Missing structured updates");
  const sources = new Map(results.map(page => [safe(page.url)?.href, page]));
  const persist = async (sql: TransactionSql) => {
    const [current] = await sql`SELECT id FROM products WHERE id=${p.id} AND monitor_id=${run.monitorId} FOR UPDATE`;
    if (!current) return;
    const inserted =
      await sql`INSERT INTO monitor_runs(monitor_id,run_id) VALUES(${run.monitorId},${run.id}) ON CONFLICT DO NOTHING RETURNING run_id`;
    if (!inserted.length) return;
    for (const event of updates || []) {
      const u = safe(event.url),
        source = sources.get(u?.href ?? "");
      if (
        !u ||
        !source ||
        !official(p, u) ||
        !event.title ||
        !["feature", "update"].includes(event.kind)
      )
        continue;
      const published = Date.parse(source.publishedDate || "");
      const [previous] = await sql`SELECT fingerprint FROM events WHERE product_id=${p.id} AND ${u.href}=ANY(sources) ORDER BY at,id LIMIT 1`;
      const version = event.title.match(/(?:\bv|\bversion\s+|\brelease\s+)(\d+\.\d+(?:\.\d+)*(?:-[\w.-]+)?)/i)?.[1];
      const fingerprint = previous?.fingerprint ?? (version ? "version:" + version.toLowerCase() : u.href);
      const media = safe(event.mediaUrl);
      const attested = media && media.protocol === "https:" && source.text?.includes(media.href) &&
        !/logo|favicon|avatar|opengraph/i.test(media.pathname) && ["video","image"].includes(event.mediaType ?? "");
      const presentation = attested ? { [event.mediaType!]: media!.href } : {};
      await sql`INSERT INTO events(presentation,fingerprint,sources,product_id,url,title,kind,at,basis) VALUES(${sql.json(presentation)},${fingerprint},ARRAY[${u.href}]::text[],${p.id},${u.href},${event.title.slice(0, 600)},${event.kind},${new Date(Number.isFinite(published) ? published : Date.now())},${Number.isFinite(published) ? "reported" : "discovered"}) ON CONFLICT(product_id,fingerprint) DO UPDATE SET presentation=EXCLUDED.presentation || events.presentation,sources=ARRAY(SELECT DISTINCT unnest(events.sources || EXCLUDED.sources))`;
    }
    await sql`UPDATE products SET last_checked=now() WHERE id=${p.id}`;
  };
  if (tx) await persist(tx);
  else await db().begin(persist);
}

export async function enrichReleaseDetails() {
  if (!process.env.EXA_API_KEY) return;
  const sql = db();
  const productScope = process.env.TOOLBOX_WORKER_PRODUCT_ID || null;
  // Claim work before calling the provider so overlapping workers don't re-fetch it.
  // Unavailable pages become eligible again after a day.
  const claimed = await sql<{ id: string; url: string; productUrl: string }[]>`
    WITH candidates AS (
      SELECT e.id, p.url AS "productUrl"
      FROM events e JOIN products p ON p.id=e.product_id
      WHERE NOT (e.presentation ? 'releaseChecked')
        AND COALESCE((e.presentation->>'releaseRetryAt')::numeric, 0) <= extract(epoch FROM now())
        AND (${productScope}::uuid IS NULL OR e.product_id=${productScope}::uuid)
        AND EXISTS (SELECT 1 FROM library l WHERE l.product_id=e.product_id)
      ORDER BY e.at DESC,e.id DESC
      LIMIT 6 FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE events e SET presentation=e.presentation ||
      jsonb_build_object('releaseRetryAt', extract(epoch FROM now() + interval '1 day'))
    FROM candidates c WHERE e.id=c.id RETURNING e.id,e.url,c."productUrl"`;
  const urls = new Map(claimed.flatMap(row => {
    const url = safe(row.url);
    return url && isPublicTarget(row.url) && isPublicTarget(row.productUrl) && official({ url: row.productUrl }, url)
      ? [[row.id, url.href] as const] : [];
  }));
  if (!urls.size) return;

  const { results } = await exa<{ results: Page[] }>("/contents", {
    urls: [...new Set(urls.values())],
    text: { maxCharacters: 16000 },
    summary: releaseSummary,
  });
  const byUrl = new Map(results.map(page => [safe(page.url)?.href, page]));
  for (const [id, url] of urls) {
    const page = byUrl.get(url);
    const details = releaseDetails(page?.summary, page?.text);
    if (!details) continue;
    await sql`UPDATE events SET presentation=(${sql.json(details)} || presentation ||
      '{"releaseChecked":true}'::jsonb) - 'releaseRetryAt' WHERE id=${id}`;
  }
}

export async function queueMissingWebsiteCover() {
  if (!captureWorkerConfig()) return;
  const productScope = process.env.TOOLBOX_WORKER_PRODUCT_ID || null;
  await db()`INSERT INTO jobs (product_id,kind)
    SELECT p.id,'screenshot' FROM products p
    WHERE NULLIF(btrim(p.detail->>'bannerUrl'), '') IS NULL
      AND p.detail->>'promptText' IS NULL
      AND p.url NOT LIKE 'https://x.com/i/status/%'
      AND (${productScope}::uuid IS NULL OR p.id=${productScope}::uuid)
      AND EXISTS (SELECT 1 FROM library l WHERE l.product_id=p.id AND l.funded)
      AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.product_id=p.id AND j.kind='screenshot')
      AND NOT EXISTS (SELECT 1 FROM website_covers c WHERE c.product_id=p.id)
    ORDER BY p.created_at,p.id LIMIT 1
    ON CONFLICT DO NOTHING`;
}

export async function processJob() {
  const sql = db();
  const productScope = process.env.TOOLBOX_WORKER_PRODUCT_ID || null;
  const captureConfig = captureWorkerConfig();
  const [job] =
    await sql`UPDATE jobs j SET reconcile_requested=false,attempts=attempts+1,lease=gen_random_uuid(),due=now()+interval '10 minutes' FROM
 (SELECT product_id,kind FROM jobs candidate WHERE due<=now()
 AND (candidate.kind<>'screenshot' OR ${Boolean(captureConfig)})
 AND (candidate.kind='monitor' OR EXISTS (SELECT 1 FROM library l WHERE l.funded AND l.product_id=candidate.product_id))
 AND (${productScope}::uuid IS NULL OR product_id=${productScope}::uuid)
 ORDER BY due FOR UPDATE SKIP LOCKED LIMIT 1) q
 WHERE (j.product_id,j.kind)=(q.product_id,q.kind) RETURNING j.*`;
  if (!job) return false;
  try {
    const [p] = await sql<
      Product[]
    >`SELECT id,url,name,domain,monitor_id,detail->>'githubUrl' AS repo_url FROM products WHERE id=${job.product_id}`;
    // Keep query values and private sharing paths out of all provider requests.
    const url = new URL(p.url);
    const post = xPostId(url.hostname, url.pathname);
    const publicTarget = isPublicTarget(p.url);
    if (job.kind === "monitor") {
      await sql.begin(async tx => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${p.id},1))`;
        const [current] = await tx<Product[]>`SELECT id,url,name,domain,monitor_id FROM products WHERE id=${p.id} AND EXISTS(SELECT 1 FROM jobs WHERE lease=${job.lease})`;
        if (current && (!post || current.monitor_id)) await monitor(tx, current, !post && job.attempts > 1, publicTarget && !post);
      });
    }
    else if (job.kind === "screenshot") {
      if (captureConfig && publicTarget && !post && !githubRepo(p.url)) {
        const jpeg = await captureWebsite(p.url, captureConfig);
        if (jpeg) {
          await sql`INSERT INTO website_covers (product_id,jpeg)
            SELECT p.id,${jpeg} FROM products p JOIN jobs j ON j.product_id=p.id
            WHERE p.id=${p.id} AND j.kind='screenshot' AND j.lease=${job.lease}
              AND NULLIF(btrim(p.detail->>'bannerUrl'), '') IS NULL
            ON CONFLICT (product_id) DO NOTHING`;
        }
      }
    }
    else if (!publicTarget && !post) throw Error("Private URL excluded from enrichment");
    else if (job.kind === "metadata") await metadata(p, job.lease);
    else if (!post) await feedback(p, job.lease);
    await sql`UPDATE jobs SET attempts=0,lease=null,last_error=null,due=CASE WHEN reconcile_requested THEN now() WHEN ${Boolean(post)} OR ${job.kind} IN ('feedback', 'screenshot') THEN 'infinity'::timestamptz ELSE now()+${job.kind === "monitor" ? "1 day" : "7 days"}::interval END WHERE lease=${job.lease}`;
  } catch (e) {
    logger.warn("Toolbox job will retry", {
      kind: job.kind,
      attempts: job.attempts,
      errorType: e instanceof Error ? e.name : "Unknown",
      ...(e instanceof ProviderError ? { providerStatus: e.status } : {}),
    });
    const updated = await sql`UPDATE jobs SET lease=null,last_error=${String(e).slice(0, 200)},due=greatest(${e instanceof ProviderError ? e.retryAt : null}::timestamptz,now()+make_interval(mins=>least(1440,power(2,least(attempts,11))::int))) WHERE lease=${job.lease} RETURNING lease`;
    if (updated.length && job.kind === "feedback")
      await sql`UPDATE products SET feedback=feedback || '{"status":"unavailable"}'::jsonb WHERE id=${job.product_id}`;
  }
  return true;
}
