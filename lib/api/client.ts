import { extractPrompt, isPromptCategory } from "../prompts.ts";
import { xPostId } from "../x-post.ts";
import { githubCover, githubRepo } from "../github-repo.ts";
import { huggingFaceCover, huggingFaceModel } from "../hugging-face.ts";
import type { TrafficSort } from "@/lib/traffic";
import type {
  CommunityEvidence,
  CommunityPoint,
  CommunityStatus,
  CommunitySummary,
  EnrichmentStatus,
  FeedResponse,
  PopularityData,
  ProductEvent,
  ProductEventSource,
  ProductEventType,
  RoadmapItem,
  SavedPrompt,
  SessionResponse,
  ToolDetail,
  ToolDetailResponse,
  ToolNote,
  ToolSummary,
} from "@/lib/types";
import {
  AccountScopeError,
  accountGuard,
  isAccountScopeError,
} from "../offline/account-guard.ts";

export const ACCOUNT_HEADER = "X-Toolbox-Account";

export type ApiErrorCode =
  | "ACCOUNT_MISMATCH"
  | "NOTE_VERSION_CONFLICT"
  | "UNAUTHORIZED"
  | "HTTP_ERROR";

export interface PrivateRequestOptions {
  accountId?: string;
  epoch?: number;
  signal?: AbortSignal;
}

export interface SessionWithOwnerResponse extends SessionResponse {
  owner: string | null;
  saveLimit?: number | null;
}

export class ApiError extends Error {
  status: number;
  payload: unknown;
  code: ApiErrorCode;
  accountId?: string;

  constructor(
    message: string,
    status: number,
    payload?: unknown,
    meta?: { code?: ApiErrorCode; accountId?: string }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
    this.code = meta?.code ?? "HTTP_ERROR";
    this.accountId = meta?.accountId;
  }
}

export function toolSaveError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
      case 413:
        return "请输入有效的公开网站或仓库网址。";
      case 403:
        return "当前页面无法收藏。请刷新页面后重试，或前往 tool.inevitable.tech 收藏。";
      case 429:
        return "工具库已达到收藏上限。请移除一个工具后重试。";
      default:
        break;
    }
  }
  return "暂时无法收藏，请稍后重试。";
}

const RAW_TECHNICAL_ERROR_RE =
  /^(failed to fetch|load failed|network ?error|fetch failed|internal server error|bad gateway|service unavailable|gateway timeout|invalid origin|forbidden|unauthorized|not found|too many requests|request failed|请求失败 \(\d+\))$/i;

export function formatActionError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return "当前页面无权执行该操作，请刷新页面后重试。";
    }
    if (err.status === 429) {
      return "操作过于频繁，请稍后重试。";
    }
    if (err.status >= 500) {
      return "服务暂时不可用，请稍后重试。";
    }
    const msg = err.message.trim();
    if (msg && !RAW_TECHNICAL_ERROR_RE.test(msg)) {
      return msg;
    }
    return fallback;
  }
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (msg && !RAW_TECHNICAL_ERROR_RE.test(msg)) {
      return msg;
    }
  }
  return fallback;
}

export function isAccountMismatchError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "ACCOUNT_MISMATCH";
}

export function isNoteVersionConflictError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "NOTE_VERSION_CONFLICT";
}

export function isUnauthorizedError(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.code === "UNAUTHORIZED" || err.status === 401);
}

type AccountErrorHandler = (accountId: string, error: ApiError) => void;

let accountMismatchHandler: AccountErrorHandler | null = null;
let unauthorizedHandler: AccountErrorHandler | null = null;

export function setAccountMismatchHandler(handler: AccountErrorHandler | null): void {
  accountMismatchHandler = handler;
}

export function setUnauthorizedHandler(handler: AccountErrorHandler | null): void {
  unauthorizedHandler = handler;
}

type AnyRecord = Record<string, unknown>;

function asRecord(v: unknown): AnyRecord {
  return v && typeof v === "object" ? (v as AnyRecord) : {};
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
    return Number(v);
  }
  return null;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function normalizeRate(raw: number | null, isFractionHint = true): number | null {
  if (raw === null) return null;
  if (raw === 0) return 0;
  if (raw > 0 && raw < 1) return Math.round(raw * 1000) / 10;
  if (raw === 1 && isFractionHint) return 100;
  return Math.round(raw * 10) / 10;
}

function normalizeCommunityPoints(raw: unknown): CommunityPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") {
        return { summary: item, evidence: [] };
      }
      const r = asRecord(item);
      const summary =
        asString(r.summary) ??
        asString(r.text) ??
        asString(r.reason) ??
        asString(r.excerpt);
      if (!summary) return null;
      const evidenceRaw = Array.isArray(r.evidence)
        ? r.evidence
        : Array.isArray(r.sources)
          ? r.sources
          : [];
      const evidence: CommunityEvidence[] = evidenceRaw
        .map((ev) => {
          const e = asRecord(ev);
          const url = asString(e.url) ?? asString(e.postUrl) ?? "";
          const quote =
            asString(e.quote) ?? asString(e.excerpt) ?? asString(e.snippet) ?? "";
          if (!url && !quote) return null;
          return {
            id: asString(e.id) ?? undefined,
            platform: formatPlatformName(asString(e.platform) ?? "Web"),
            author: asString(e.author) ?? "匿名作者",
            date: asString(e.date) ?? asString(e.publishedAt),
            url,
            quote,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        id: asString(r.id) ?? undefined,
        summary,
        sentiment: (asString(r.sentiment) as CommunityPoint["sentiment"]) ?? undefined,
        evidence,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

function normalizeObservationsToPoints(observationsRaw: unknown): {
  positives: CommunityPoint[];
  negatives: CommunityPoint[];
  mixed: CommunityPoint[];
  neutral: CommunityPoint[];
  platforms: string[];
  platformCounts: Array<{ platform: string; count: number }>;
} {
  if (!Array.isArray(observationsRaw)) {
    return {
      positives: [],
      negatives: [],
      mixed: [],
      neutral: [],
      platforms: [],
      platformCounts: [],
    };
  }

  const positives: CommunityPoint[] = [];
  const negatives: CommunityPoint[] = [];
  const mixed: CommunityPoint[] = [];
  const neutral: CommunityPoint[] = [];
  const platformCountMap = new Map<string, number>();

  observationsRaw.forEach((item, index) => {
    const obs = asRecord(item);
    const platform = asString(obs.platform) ?? "Web";
    const formattedPlatform = formatPlatformName(platform);
    const author = asString(obs.author) ?? "匿名作者";
    const date = asString(obs.date) ?? asString(obs.publishedAt);
    const url = asString(obs.url) ?? "";
    const excerpt =
      asString(obs.excerpt) ?? asString(obs.quote) ?? asString(obs.summary) ?? "";
    const sentiment = (asString(obs.sentiment) ?? "neutral").toLowerCase();

    platformCountMap.set(
      formattedPlatform,
      (platformCountMap.get(formattedPlatform) ?? 0) + 1
    );
    if (!excerpt) return;

    const point: CommunityPoint = {
      id: asString(obs.id) ?? `obs-${index}`,
      summary: excerpt,
      sentiment:
        sentiment === "positive"
          ? "positive"
          : sentiment === "negative"
            ? "negative"
            : sentiment === "mixed"
              ? "mixed"
              : "neutral",
      evidence: [
        {
          id: asString(obs.id) ?? `ev-${index}`,
          platform: formattedPlatform,
          author,
          date,
          url,
          quote: excerpt,
        },
      ],
    };

    if (sentiment === "positive") {
      positives.push(point);
    } else if (sentiment === "negative") {
      negatives.push(point);
    } else if (sentiment === "mixed") {
      mixed.push(point);
    } else {
      neutral.push(point);
    }
  });

  const platformCounts = Array.from(platformCountMap.entries())
    .map(([platform, count]) => ({ platform, count }))
    .sort((a, b) => b.count - a.count);

  return {
    positives,
    negatives,
    mixed,
    neutral,
    platforms: platformCounts.map((p) => p.platform),
    platformCounts,
  };
}

function formatPlatformName(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower === "hn" || lower === "hackernews" || lower === "hacker_news") {
    return "Hacker News";
  }
  if (lower === "github.com" || lower === "github") return "GitHub";
  if (lower === "post.smzdm.com") return "什么值得买";
  if (lower === "news.ycombinator.com") return "Hacker News";
  if (lower === "reddit.com" || lower === "reddit") return "Reddit";
  if (lower === "x.com" || lower === "twitter.com" || lower === "x" || lower === "twitter") return "X";
  return raw;
}

function normalizeCommunitySummary(rawTool: AnyRecord): CommunitySummary {
  const detailObj = asRecord(rawTool.detail);
  const c = asRecord(
    rawTool.communityDetail ??
      rawTool.community ??
      detailObj.community ??
      rawTool.review ??
      {}
  );
  const counts = asRecord(c.counts ?? {});

  const positiveCount =
    asNumber(counts.positive ?? c.positiveCount ?? c.positive) ?? 0;
  const negativeCount =
    asNumber(counts.negative ?? c.negativeCount ?? c.negative) ?? 0;
  const mixedCount = asNumber(counts.mixed ?? c.mixedCount ?? c.mixed) ?? 0;
  const neutralCount = asNumber(counts.neutral ?? c.neutralCount ?? c.neutral) ?? 0;

  const derivedTotal = positiveCount + negativeCount + mixedCount + neutralCount;
  const sampleCount =
    asNumber(
      c.sampleSize ??
        c.sampleCount ??
        c.totalAuthors ??
        c.authorCount ??
        rawTool.communitySampleCount
    ) ?? derivedTotal;

  const rawPosRate = asNumber(
    c.positiveRate ?? rawTool.positiveRate ?? rawTool.communityPositiveRate
  );
  let positiveRate = normalizeRate(rawPosRate, true);
  if (positiveRate === null && sampleCount > 0) {
    positiveRate = Math.round((positiveCount / sampleCount) * 1000) / 10;
  }

  let negativeRate = normalizeRate(asNumber(c.negativeRate), true);
  if (negativeRate === null && sampleCount > 0) {
    negativeRate = Math.round((negativeCount / sampleCount) * 1000) / 10;
  }

  let mixedRate = normalizeRate(asNumber(c.mixedRate), true);
  if (mixedRate === null && sampleCount > 0) {
    mixedRate = Math.round((mixedCount / sampleCount) * 1000) / 10;
  }

  let neutralRate = normalizeRate(asNumber(c.neutralRate), true);
  if (neutralRate === null && sampleCount > 0) {
    neutralRate = Math.round((neutralCount / sampleCount) * 1000) / 10;
  }

  const rawStatus = (asString(c.status ?? rawTool.communityStatus) ?? "").toLowerCase();
  let status: CommunityStatus;
  if (rawStatus === "ready" || rawStatus === "ok" || rawStatus === "complete") {
    status = sampleCount > 0 && sampleCount < 5 ? "insufficient" : "ready";
  } else if (rawStatus === "insufficient" || rawStatus === "insufficient_sample") {
    status = "insufficient";
  } else if (rawStatus === "not_started" || rawStatus === "pending" || rawStatus === "idle") {
    status = "not_started";
  } else if (rawStatus === "no_results" || rawStatus === "empty") {
    status = "no_results";
  } else if (rawStatus === "source_error" || rawStatus === "error" || rawStatus === "failed") {
    status = "source_error";
  } else if (sampleCount >= 5) {
    status = "ready";
  } else if (sampleCount > 0) {
    status = "insufficient";
  } else {
    status = "not_started";
  }

  const obsPoints = normalizeObservationsToPoints(c.observations);
  const explicitPositives = normalizeCommunityPoints(c.positives ?? c.pros);
  const explicitNegatives = normalizeCommunityPoints(c.negatives ?? c.cons);
  const explicitMixed = normalizeCommunityPoints(c.mixed);
  const explicitNeutral = normalizeCommunityPoints(c.neutral ?? c.usage);

  const explicitPlatforms = asStringArray(c.platforms).map(formatPlatformName);
  const platforms =
    explicitPlatforms.length > 0 ? explicitPlatforms : obsPoints.platforms;

  return {
    status,
    windowDays: asNumber(c.windowDays) ?? 90,
    sampleCount,
    positiveCount,
    negativeCount,
    mixedCount,
    neutralCount,
    positiveRate,
    negativeRate,
    mixedRate,
    neutralRate,
    platforms,
    platformCounts: obsPoints.platformCounts,
    positives: explicitPositives.length > 0 ? explicitPositives : obsPoints.positives,
    negatives: explicitNegatives.length > 0 ? explicitNegatives : obsPoints.negatives,
    mixed: explicitMixed.length > 0 ? explicitMixed : obsPoints.mixed,
    neutral: explicitNeutral.length > 0 ? explicitNeutral : obsPoints.neutral,
    lastCheckedAt: asString(c.checkedAt ?? c.lastCheckedAt ?? c.updatedAt),
    errorMessage: asString(c.errorMessage ?? c.error),
  };
}

export function normalizeToolSummary(raw: unknown): ToolSummary {
  const r = asRecord(raw);
  const detailObj = asRecord(r.detail);
  const linksRaw = asRecord(r.links ?? detailObj.links ?? {});

  const canonicalUrl =
    asString(r.url ?? r.canonicalUrl ?? r.canonical_url ?? detailObj.sourceUrl) ?? "";

  let domain = asString(r.domain) ?? "";
  if (!domain && canonicalUrl) {
    try {
      domain = new URL(canonicalUrl).hostname.replace(/^www\./, "");
    } catch {
      domain = canonicalUrl;
    }
  }

  const github = asString(
    linksRaw.github ?? detailObj.githubUrl ?? r.githubUrl ?? r.repoUrl ?? r.github
  );
  const x = asString(
    linksRaw.x ?? detailObj.xUrl ?? r.xUrl ?? r.twitterUrl ?? r.x
  );
  const repo = githubRepo(canonicalUrl);
  const url = URL.parse(canonicalUrl);
  const post = url && xPostId(url.hostname, url.pathname);
  const model = url && huggingFaceModel(url.hostname.replace(/^www\./, ""), url.pathname);
  const storedCover = asString(r.bannerUrl ?? detailObj.bannerUrl ?? r.screenshotUrl ?? r.thumbnailUrl);
  const defaultCover = repo ? githubCover(repo) : model ? huggingFaceCover(model) : null;
  const isCanonicalRepo =
    Boolean(repo) || /^https:\/\/gitlab\.com\//i.test(canonicalUrl);

  const website =
    asString(
      linksRaw.website ??
        detailObj.websiteUrl ??
        detailObj.homepageUrl ??
        r.websiteUrl ??
        r.homepageUrl ??
        r.website
    ) ?? (!isCanonicalRepo && canonicalUrl ? canonicalUrl : null);

  const effectiveGithub = github ?? (isCanonicalRepo ? canonicalUrl : null);

  const communityFull = normalizeCommunitySummary(r);
  const sourceText = asString(detailObj.promptText ?? r.promptText) ?? "";
  const promptRecord = asRecord(r.prompt);
  const promptTitle = asString(promptRecord.title);
  const promptText = asString(promptRecord.text);
  const promptVersion = asNumber(promptRecord.version);
  let prompt: SavedPrompt | null = null;
  if (post) {
    if (promptTitle && promptText && isPromptCategory(promptRecord.category) && promptVersion && promptVersion > 0) {
      prompt = { title: promptTitle, text: promptText, category: promptRecord.category, version: promptVersion };
    } else {
      const text = extractPrompt(sourceText);
      const title = text.split("\n", 1)[0].slice(0, 100) || asString(r.name ?? r.title) || "X 提示词";
      prompt = { title, text, category: "general", version: 0 };
    }
  }

  const rawEnrichment = asString(
    r.enrichmentStatus ?? detailObj.enrichmentStatus ?? r.status
  );
  let enrichmentStatus: EnrichmentStatus = "ready";
  if (
    rawEnrichment === "pending" ||
    rawEnrichment === "enriching" ||
    rawEnrichment === "failed" ||
    rawEnrichment === "ready"
  ) {
    enrichmentStatus = rawEnrichment;
  }

  const useCases = asStringArray(
    r.useCases ?? detailObj.useCases ?? r.scenarios ?? detailObj.scenarios
  );
  const useCaseText = asString(
    r.useCaseSummary ?? detailObj.useCaseSummary ?? r.useCase ?? detailObj.useCase
  );
  if (useCases.length === 0 && useCaseText) {
    useCases.push(useCaseText);
  }

  const features = asStringArray(
    r.features ?? detailObj.features ?? r.highlights ?? detailObj.highlights
  );

  const description = asString(
    r.description ?? detailObj.description ?? r.summary ?? detailObj.summary
  );

  return {
    traffic: (r.traffic as ToolSummary["traffic"]) ?? null,
    id: String(r.id ?? canonicalUrl),
    prompt,
    name: prompt?.title ?? repo ?? model ?? asString(r.name ?? r.title) ?? domain ?? "未命名工具",
    domain,
    canonicalUrl,
    displayUrl: asString(r.displayUrl ?? detailObj.sourceUrl) ?? canonicalUrl,
    aliases: asStringArray(r.aliases ?? detailObj.aliases),
    tagline: prompt ? prompt.text.replace(/\s+/g, " ").slice(0, 180) : asString(r.tagline ?? detailObj.tagline),
    summary: description,
    useCases,
    features,
    screenshotUrl: defaultCover && (!storedCover || storedCover.startsWith("https://image.thum.io/")) ? defaultCover : storedCover,
    screenshotCapturedAt: asString(
      r.screenshotCapturedAt ?? detailObj.screenshotCapturedAt ?? r.lastCheckedAt
    ),
    links: {
      website: post ? null : website,
      github: post ? null : effectiveGithub,
      x: post ? canonicalUrl : x,
      repoOnly: Boolean(linksRaw.repoOnly ?? (!website && Boolean(effectiveGithub))),
    },
    community: {
      status: communityFull.status,
      sampleCount: communityFull.sampleCount,
      positiveRate: communityFull.positiveRate,
      positiveCount: communityFull.positiveCount,
      negativeCount: communityFull.negativeCount,
      mixedCount: communityFull.mixedCount,
      neutralCount: communityFull.neutralCount,
    },
    enrichmentStatus,
    enrichmentError: asString(r.enrichmentError ?? detailObj.enrichmentError),
    collectedAt:
      asString(r.savedAt ?? r.collectedAt ?? r.createdAt) ?? new Date().toISOString(),
    updatedAt: asString(r.lastCheckedAt ?? r.updatedAt),
  };
}

export function normalizeToolDetail(raw: unknown): ToolDetail {
  const base = normalizeToolSummary(raw);
  const r = asRecord(raw);
  const detailObj = asRecord(r.detail);
  const communityDetail = normalizeCommunitySummary(r);

  const roadmapRaw = Array.isArray(r.roadmap)
    ? r.roadmap
    : Array.isArray(detailObj.roadmap)
      ? detailObj.roadmap
      : null;
  const roadmap: RoadmapItem[] | null = roadmapRaw
    ? roadmapRaw
        .map((item) => {
          const obj = asRecord(item);
          const title = asString(obj.title ?? obj.name);
          if (!title) return null;
          return {
            title,
            status: asString(obj.status) ?? "planned",
            detail: asString(obj.detail ?? obj.description),
            url: asString(obj.url),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : null;

  const makerVal = r.maker ?? detailObj.maker;
  const makerRaw = makerVal && typeof makerVal === "object" ? asRecord(makerVal) : null;
  const maker =
    makerRaw && (asString(makerRaw.name) || asString(makerRaw.summary))
      ? {
          name: asString(makerRaw.name),
          summary: asString(makerRaw.summary ?? makerRaw.bio),
          url: asString(makerRaw.url),
          location: asString(makerRaw.location),
        }
      : typeof makerVal === "string" && makerVal.trim()
        ? { name: makerVal.trim() }
        : null;

  const pricingVal = r.pricing ?? detailObj.pricing;
  const pricingRaw =
    pricingVal && typeof pricingVal === "object" ? asRecord(pricingVal) : null;
  const pricing =
    pricingRaw && (asString(pricingRaw.model) || asString(pricingRaw.summary))
      ? {
          model: asString(pricingRaw.model ?? pricingRaw.tier),
          summary: asString(pricingRaw.summary ?? pricingRaw.detail),
          url: asString(pricingRaw.url),
        }
      : typeof pricingVal === "string" && pricingVal.trim()
        ? { summary: pricingVal.trim() }
        : null;

  const popRaw =
    r.popularity || detailObj.popularity
      ? asRecord(r.popularity ?? detailObj.popularity)
      : null;
  let popularity: PopularityData | null = null;
  if (popRaw) {
    const trafficRaw = popRaw.traffic ? asRecord(popRaw.traffic) : null;
    const starsRaw = popRaw.githubStars ? asRecord(popRaw.githubStars) : null;
    const monthlyVisits = trafficRaw
      ? asNumber(trafficRaw.monthlyVisits ?? trafficRaw.value)
      : null;
    const starCount = starsRaw
      ? asNumber(starsRaw.count)
      : asNumber(popRaw.githubStars);

    const traffic =
      monthlyVisits !== null && monthlyVisits > 0
        ? {
            monthlyVisits,
            formatted: asString(trafficRaw?.formatted),
            region: asString(trafficRaw?.region),
            scope: asString(trafficRaw?.scope),
            source: asString(trafficRaw?.source),
            sampledAt: asString(trafficRaw?.sampledAt),
            trend: Array.isArray(trafficRaw?.trend)
              ? trafficRaw.trend
                  .map((pt) => {
                    const p = asRecord(pt);
                    const month = asString(p.month ?? p.label);
                    const value = asNumber(p.value);
                    return month && value !== null ? { month, value } : null;
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null)
              : undefined,
          }
        : null;

    const githubStars =
      starCount !== null && starCount > 0
        ? {
            count: starCount,
            sampledAt: asString(starsRaw?.sampledAt),
            repoUrl: asString(starsRaw?.repoUrl) ?? base.links.github,
          }
        : null;

    if (traffic || githubStars) {
      popularity = { traffic, githubStars };
    }
  }

  const sourcesRaw = Array.isArray(r.sources)
    ? r.sources
    : Array.isArray(detailObj.sources)
      ? detailObj.sources
      : null;
  const sources = sourcesRaw
    ? sourcesRaw
        .map((s) => {
          const obj = asRecord(s);
          const url = asString(obj.url);
          if (!url) return null;
          return {
            id: asString(obj.id) ?? undefined,
            kind: asString(obj.kind ?? obj.type) ?? "website",
            label: asString(obj.label ?? obj.name),
            url,
            status: asString(obj.status) ?? "ok",
            lastCheckedAt: asString(obj.lastCheckedAt),
            error: asString(obj.error),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : undefined;

  return {
    ...base,
    description:
      asString(detailObj.description ?? r.description ?? r.overview) ?? base.summary,
    communityDetail,
    promptText: asString(detailObj.promptText ?? r.promptText),
    mechanism: asString(r.mechanism ?? detailObj.mechanism ?? r.architecture),
    roadmap: roadmap && roadmap.length > 0 ? roadmap : null,
    maker,
    pricing,
    popularity,
    sources,
  };
}

export function normalizeNote(raw: unknown, fallbackToolId = ""): ToolNote {
  const r = asRecord(raw);
  return {
    id: String(r.id ?? ""),
    toolId: String(r.toolId ?? r.tool_id ?? fallbackToolId),
    body: String(r.body ?? r.content ?? ""),
    version: asNumber(r.version) ?? 1,
    createdAt: asString(r.createdAt ?? r.created_at) ?? new Date().toISOString(),
    updatedAt:
      asString(r.updatedAt ?? r.updated_at ?? r.createdAt ?? r.created_at) ??
      new Date().toISOString(),
  };
}

export function normalizeProductEvent(raw: unknown): ProductEvent | null {
  const r = asRecord(raw);
  const rawType = (
    asString(r.kind ?? r.type ?? r.category) ?? "update"
  ).toLowerCase();

  // Strictly product updates only: filter out any incident/outage records defensively
  if (rawType === "incident" || rawType === "outage" || rawType === "downtime") {
    return null;
  }

  const type: ProductEventType =
    rawType === "feature" || rawType === "new_feature" || rawType === "launch"
      ? "feature"
      : "update";

  const at = asString(r.at);
  const basis = (asString(r.basis ?? r.timePrecision) ?? "").toLowerCase();

  let occurredAt = asString(r.occurredAt ?? r.publishedAt ?? r.eventDate);
  let reportedAt = asString(r.reportedAt);
  let discoveredAt = asString(r.discoveredAt ?? r.createdAt);

  let timePrecision: ProductEvent["timePrecision"] = "occurred";
  if (basis === "reported") {
    timePrecision = "reported";
    if (!reportedAt && at) reportedAt = at;
  } else if (basis === "discovered") {
    timePrecision = "discovered";
    if (!discoveredAt && at) discoveredAt = at;
  } else if (basis === "occurred") {
    timePrecision = "occurred";
    if (!occurredAt && at) occurredAt = at;
  } else if (occurredAt || at) {
    timePrecision = "occurred";
    if (!occurredAt && at) occurredAt = at;
  } else if (reportedAt) {
    timePrecision = "reported";
  } else {
    timePrecision = "discovered";
  }

  const sources: ProductEventSource[] = [];
  if (Array.isArray(r.sources)) {
    for (const s of r.sources) {
      const so = asRecord(s);
      const url = asString(typeof s === "string" ? s : so.url);
      if (url) {
        sources.push({
          label: asString(so.label ?? so.title ?? so.sourceName),
          url,
          publishedAt: asString(so.publishedAt),
        });
      }
    }
  }
  const singleUrl = asString(r.url ?? r.sourceUrl);
  if (sources.length === 0 && singleUrl) {
    sources.push({
      label: asString(r.sourceLabel ?? r.sourceName) ?? "查看原文",
      url: singleUrl,
    });
  }

  const presentation = asRecord(r.presentation);
  const originalTitle = asString(r.title);
  const title = asString(presentation.title) ?? asString(presentation.headline) ?? originalTitle;
  const summary =
    asString(presentation.summary ?? r.summary ?? r.description) ?? title ?? "发布了一项产品更新";

  return {
    id: String(r.id ?? `${r.toolId ?? ""}-${at ?? occurredAt ?? discoveredAt ?? summary}`),
    toolId: String(r.toolId ?? r.tool_id ?? ""),
    toolName: asString(r.toolName ?? r.tool_name),
    toolDomain: asString(r.toolDomain ?? r.tool_domain),
    type,
    title,
    summary,
    releaseTitle: title !== originalTitle ? originalTitle : null,
    changes: asStringArray(presentation.changes),
    demo: asString(presentation.demo),
    version: asString(r.version),
    occurredAt,
    reportedAt,
    discoveredAt,
    timePrecision,
    image: asString(presentation.image),
    video: asString(presentation.video),
    poster: asString(presentation.poster),
    readers: typeof r.readers === "number" ? r.readers : undefined,
    isBackfill: Boolean(r.isBackfill ?? r.is_backfill ?? r.backfilled),
    sources,
    sourceStatus: asString(r.sourceStatus),
    lastCheckedAt: asString(r.lastCheckedAt),
  };
}

export function extractConflictNote(
  err: unknown,
  fallbackToolId = ""
): ToolNote | null {
  if (!isNoteVersionConflictError(err)) return null;
  const r = asRecord(err.payload);
  if (!r.note || typeof r.note !== "object" || Array.isArray(r.note)) {
    return null;
  }
  const normalized = normalizeNote(r.note, fallbackToolId);
  return normalized.id ? normalized : null;
}

/**
 * Pure, deduplicating merge for feed pagination so React state and IndexedDB
 * cache always stay in sync across pages without stale closures.
 */
export function mergeFeedEvents(
  prev: readonly ProductEvent[],
  incoming: readonly ProductEvent[],
  isReset: boolean
): ProductEvent[] {
  const base = isReset ? [] : [...prev];
  const seen = new Set(base.map((e) => e.id));
  for (const ev of incoming) {
    if (!seen.has(ev.id)) {
      seen.add(ev.id);
      base.push(ev);
    }
  }
  return base;
}

function combineAbortSignals(
  primary?: AbortSignal,
  secondary?: AbortSignal
): { signal?: AbortSignal; cleanup: () => void } {
  if (!primary && !secondary) return { signal: undefined, cleanup: () => {} };
  if (primary && !secondary) return { signal: primary, cleanup: () => {} };
  if (!primary && secondary) return { signal: secondary, cleanup: () => {} };

  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return {
      signal: AbortSignal.any([primary!, secondary!]),
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  const onPrimaryAbort = () => controller.abort(primary!.reason);
  const onSecondaryAbort = () => controller.abort(secondary!.reason);

  if (primary!.aborted) {
    controller.abort(primary!.reason);
    return { signal: controller.signal, cleanup: () => {} };
  }
  if (secondary!.aborted) {
    controller.abort(secondary!.reason);
    return { signal: controller.signal, cleanup: () => {} };
  }

  primary!.addEventListener("abort", onPrimaryAbort, { once: true });
  secondary!.addEventListener("abort", onSecondaryAbort, { once: true });

  return {
    signal: controller.signal,
    cleanup: () => {
      primary!.removeEventListener("abort", onPrimaryAbort);
      secondary!.removeEventListener("abort", onSecondaryAbort);
    },
  };
}

function isNoteVersionConflictPayload(
  data: unknown,
  allowVersionConflict: boolean
): boolean {
  if (!allowVersionConflict) return false;
  const r = asRecord(data);
  if (r.note && typeof r.note === "object" && !Array.isArray(r.note)) {
    return true;
  }
  const code = (asString(r.code) ?? "").toLowerCase();
  const errText = (asString(r.error ?? r.message) ?? "").toLowerCase();
  return code === "version_conflict" || errText.includes("version conflict");
}

interface RequestJsonMeta {
  private?: boolean;
  accountId?: string;
  epoch?: number;
  allowVersionConflict?: boolean;
}

async function requestJson<T>(
  input: string,
  init?: RequestInit,
  meta?: RequestJsonMeta
): Promise<T> {
  const isPrivate = Boolean(meta?.private);
  const scope = isPrivate
    ? accountGuard.captureScope(meta?.accountId, meta?.epoch)
    : null;

  const ensureStillCurrent = () => {
    if (!scope) return;
    if (
      accountGuard.getState().enforced &&
      !accountGuard.isCurrent(scope.accountId, scope.epoch)
    ) {
      throw new AccountScopeError(
        "Discarded late response from inactive account",
        scope.accountId,
        accountGuard.getActiveAccountId()
      );
    }
  };

  const { signal, cleanup } = combineAbortSignals(scope?.signal, init?.signal ?? undefined);

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init?.body ? { "Content-Type": "application/json" } : {}),
    ...(init?.headers ? Object.fromEntries(new Headers(init.headers).entries()) : {}),
    ...(scope ? { [ACCOUNT_HEADER]: scope.accountId } : {}),
  };

  let response: Response;
  try {
    response = await fetch(input, {
      credentials: "same-origin",
      ...init,
      headers,
      signal,
    });
  } catch (err) {
    cleanup();
    if (scope) {
      if (isAccountScopeError(scope.signal.reason)) {
        throw scope.signal.reason;
      }
      ensureStillCurrent();
    }
    throw err;
  }

  let text: string;
  try {
    ensureStillCurrent();
    text = await response.text();
    ensureStillCurrent();
  } catch (err) {
    cleanup();
    if (scope && isAccountScopeError(scope.signal.reason)) {
      throw scope.signal.reason;
    }
    throw err;
  } finally {
    cleanup();
  }

  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    const errRecord = asRecord(data);
    const message =
      asString(errRecord.error ?? errRecord.message) ??
      `请求失败 (${response.status})`;

    if (response.status === 409 && scope) {
      if (isNoteVersionConflictPayload(data, Boolean(meta?.allowVersionConflict))) {
        throw new ApiError(message, 409, data, {
          code: "NOTE_VERSION_CONFLICT",
          accountId: scope.accountId,
        });
      }
      const mismatchErr = new ApiError(message, 409, data, {
        code: "ACCOUNT_MISMATCH",
        accountId: scope.accountId,
      });
      accountMismatchHandler?.(scope.accountId, mismatchErr);
      throw mismatchErr;
    }

    if (response.status === 401 && scope) {
      const unauthErr = new ApiError(message, 401, data, {
        code: "UNAUTHORIZED",
        accountId: scope.accountId,
      });
      unauthorizedHandler?.(scope.accountId, unauthErr);
      throw unauthErr;
    }

    throw new ApiError(message, response.status, data, {
      code: "HTTP_ERROR",
      accountId: scope?.accountId,
    });
  }

  return data as T;
}

export async function fetchSession(
  options?: { signal?: AbortSignal }
): Promise<SessionWithOwnerResponse> {
  const data = await requestJson<unknown>("/api/session", {
    cache: "no-store",
    signal: options?.signal,
  });
  const r = asRecord(data);
  const explicitOwnerNull = "owner" in r && r.owner === null;
  if (explicitOwnerNull) {
    return { user: null, owner: null };
  }

  const owner = asString(r.owner);
  if (!r.user || typeof r.user !== "object") {
    return { user: null, owner: null };
  }
  const u = asRecord(r.user);
  const id = owner ?? asString(u.id ?? u.sub);
  if (!id) return { user: null, owner: null };
  const rawLimit = asNumber(r.saveLimit);
  const saveLimit = rawLimit !== null && rawLimit > 0 ? Math.floor(rawLimit) : null;
  return {
    user: {
      id,
      name: asString(u.name),
      email: asString(u.email),
      image: asString(u.image ?? u.avatar),
    },
    owner: id,
    saveLimit,
  };
}

export async function fetchTools(
  options?: PrivateRequestOptions
): Promise<ToolSummary[]> {
  const data = await requestJson<unknown>(
    "/api/tools",
    { cache: "no-store", signal: options?.signal },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const list = Array.isArray(r.tools) ? r.tools : Array.isArray(data) ? data : [];
  return list.map(normalizeToolSummary);
}

export async function createTool(
  url: string,
  options?: PrivateRequestOptions
): Promise<{ tool: ToolSummary; created: boolean }> {
  const data = await requestJson<unknown>(
    "/api/tools",
    {
      method: "POST",
      body: JSON.stringify({ url }),
      signal: options?.signal,
    },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const toolRaw = r.tool ?? data;
  return {
    tool: normalizeToolSummary(toolRaw),
    created: typeof r.created === "boolean" ? r.created : true,
  };
}

export async function fetchToolDetail(
  id: string,
  options?: PrivateRequestOptions
): Promise<ToolDetailResponse> {
  const data = await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(id)}`,
    {
      cache: "no-store",
      signal: options?.signal,
    },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const tool = normalizeToolDetail(r.tool ?? data);
  const notesRaw = Array.isArray(r.notes) ? r.notes : [];
  const eventsRaw = Array.isArray(r.events) ? r.events : [];
  return {
    tool,
    notes: notesRaw.map((n) => normalizeNote(n, tool.id)),
    events: eventsRaw
      .map(normalizeProductEvent)
      .filter((e): e is ProductEvent => e !== null),
  };
}

export async function saveToolPrompt(
  id: string,
  prompt: SavedPrompt,
  options?: PrivateRequestOptions
): Promise<ToolSummary> {
  const data = await requestJson<{ tool: unknown }>(
    `/api/tools/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(prompt), signal: options?.signal },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  return normalizeToolSummary(data.tool);
}

export async function fetchToolNotes(
  toolId: string,
  options?: PrivateRequestOptions
): Promise<ToolNote[]> {
  const data = await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(toolId)}/notes`,
    { cache: "no-store", signal: options?.signal },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const list = Array.isArray(r.notes) ? r.notes : [];
  return list.map((n) => normalizeNote(n, toolId));
}

export async function createToolNote(
  toolId: string,
  body: string,
  options?: PrivateRequestOptions
): Promise<ToolNote> {
  const data = await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(toolId)}/notes`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
      signal: options?.signal,
    },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  return normalizeNote(r.note ?? data, toolId);
}

export async function updateToolNote(
  toolId: string,
  params: { id: string; body: string; version?: number },
  options?: PrivateRequestOptions
): Promise<ToolNote> {
  const data = await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(toolId)}/notes`,
    {
      method: "PATCH",
      body: JSON.stringify({
        id: params.id,
        body: params.body,
        ...(typeof params.version === "number" ? { version: params.version } : {}),
      }),
      signal: options?.signal,
    },
    {
      private: true,
      accountId: options?.accountId,
      epoch: options?.epoch,
      allowVersionConflict: true,
    }
  );
  const r = asRecord(data);
  return normalizeNote(r.note ?? data, toolId);
}

export async function deleteToolNote(
  toolId: string,
  id: string,
  version: number,
  options?: PrivateRequestOptions
): Promise<void> {
  await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(toolId)}/notes`,
    {
      method: "DELETE",
      body: JSON.stringify({ id, version }),
      signal: options?.signal,
    },
    {
      private: true,
      accountId: options?.accountId,
      epoch: options?.epoch,
      allowVersionConflict: true,
    }
  );
}

export async function fetchFeed(
  params: {
    cursor?: string | null;
    toolId?: string | null;
    sort?: "latest" | "popular" | TrafficSort;
    type?: ProductEventType | "all";
    limit?: number;
  },
  options?: PrivateRequestOptions
): Promise<FeedResponse> {
  const sp = new URLSearchParams();
  if (params.sort) sp.set("sort", params.sort);
  if (params.cursor) sp.set("cursor", params.cursor);
  if (params.toolId && params.toolId !== "all") sp.set("toolId", params.toolId);
  if (params.type && params.type !== "all") {
    sp.set("kind", params.type);
    sp.set("type", params.type);
  }
  if (params.limit) sp.set("limit", String(params.limit));

  const query = sp.toString();
  const data = await requestJson<unknown>(
    `/api/feed${query ? `?${query}` : ""}`,
    {
      cache: "no-store",
      signal: options?.signal,
    },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const eventsRaw = Array.isArray(r.events) ? r.events : [];
  return {
    events: eventsRaw
      .map(normalizeProductEvent)
      .filter((e): e is ProductEvent => e !== null),
    nextCursor: asString(r.nextCursor),
  };
}

export async function signOutAccount(): Promise<void> {
  try {
    const csrfRes = await fetch("/api/auth/csrf", { credentials: "same-origin" });
    if (csrfRes.ok) {
      const { csrfToken } = (await csrfRes.json()) as { csrfToken?: string };
      if (csrfToken) {
        const body = new URLSearchParams({
          csrfToken,
          callbackUrl: window.location.origin,
          json: "true",
        });
        await fetch("/api/auth/signout", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString(),
        });
        return;
      }
    }
  } catch {
    // Fallback to navigating directly to NextAuth signout route
  }
  window.location.href = "/api/auth/signout";
}

export async function createToolShareLink(
  id: string,
  options?: PrivateRequestOptions
): Promise<{ path: string }> {
  const data = await requestJson<unknown>(
    `/api/tools/${encodeURIComponent(id)}/share`,
    {
      method: "POST",
      signal: options?.signal,
    },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
  const r = asRecord(data);
  const path = asString(r.path);
  if (!path) {
    throw new ApiError("未能生成分享链接，请重试。", 500, data);
  }
  return { path };
}

export function requestLibraryShare(
  method: "GET" | "POST" | "DELETE",
  options: PrivateRequestOptions
) {
  return requestJson<{ path: string | null }>(
    "/api/library/share",
    { method, cache: "no-store", signal: options.signal },
    { private: true, accountId: options.accountId, epoch: options.epoch }
  );
}

export function updateTool(
  id: string,
  method: "POST" | "DELETE",
  options?: PrivateRequestOptions
) {
  return requestJson(
    `/api/tools/${encodeURIComponent(id)}`,
    { method, signal: options?.signal },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  );
}

export interface EnrichmentRetryResult {
  /**
   * queued: due now, the worker picks it up within a minute or two.
   * waiting: the data source asked to wait until retryAt.
   * excluded: private or restricted URL that is never sent for enrichment.
   * inactive: not failed any more (already running, queued or complete).
   */
  state: "queued" | "waiting" | "excluded" | "inactive";
  retryAt: string | null;
}

/** Asks the server to retry failed enrichment for a saved tool. */
export async function retryToolEnrichment(
  id: string,
  options?: PrivateRequestOptions
): Promise<EnrichmentRetryResult> {
  const metadata = asRecord(asRecord(await requestJson(
    `/api/tools/${encodeURIComponent(id)}?retry=metadata`,
    { method: "POST", signal: options?.signal },
    { private: true, accountId: options?.accountId, epoch: options?.epoch }
  )).metadata);
  const state = metadata.state;
  return {
    state:
      state === "queued" || state === "waiting" || state === "excluded" ? state : "inactive",
    retryAt: typeof metadata.retryAt === "string" ? metadata.retryAt : null,
  };
}

export function enrichmentRetryMessage(result: EnrichmentRetryResult): string {
  switch (result.state) {
    case "queued":
      return "已重新排队补全。";
    case "waiting":
      return result.retryAt
        ? `数据源要求稍后再试，将在 ${new Date(result.retryAt).toLocaleString("zh-CN", { hour12: false })} 后自动重试。`
        : "数据源要求稍后再试，稍后会自动重试。";
    case "excluded":
      return "这个网页是私有或受限链接，不会发送去补全，重试不会改变结果。";
    default:
      return "补全已在进行或已完成。";
  }
}
