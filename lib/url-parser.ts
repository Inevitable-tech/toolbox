/**
 * URL detection, canonicalization, and multi-URL bulk parser.
 *
 * Design rules from PRD-zh.md:
 * 1. Recognizes full http(s) URLs and bare domains (e.g. `linear.app`, `github.com/org/repo`).
 * 2. Preserves meaningful paths for distinct products on the same domain.
 * 3. Strips tracking query params (utm_*, fbclid, gclid, ref, etc.) for canonical deduplication.
 * 4. Bulk paste supports newlines, blank lines, English commas `,`, and Chinese commas `，`,
 *    while preserving commas inside URL paths and query parameters (e.g. `?coords=12,34` or `/a,b/page`).
 */

import { xPostId } from "./x-post.ts";
import { huggingFaceModel } from "./hugging-face.ts";

const TRACKING_PARAMS = new Set([
  "ref",
  "ref_src",
  "ref_url",
  "fbclid",
  "gclid",
  "gad_source",
  "gad_campaignid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "si",
  "spm",
  "mkt_tok",
  "_hsenc",
  "_hsmi",
  "hsctatracking",
  "oly_anon_id",
  "oly_enc_id",
  "vero_id",
  "wickedid",
  "s_cid",
  "trk",
  "trkcampaign",
  "sc_campaign",
  "sc_channel",
  "sc_content",
  "sc_medium",
  "sc_outcome",
  "sc_geo",
  "sc_country",
]);

/**
 * Common TLDs accepted for bare-domain recognition (without http(s)://).
 * Deliberately excludes code/asset file extensions like `.js`, `.ts`, `.py`, `.css`, `.html`, `.md`, `.json`
 * so searching `next.js` or `README.md` stays in keyword search mode unless prefixed with a protocol.
 */
const COMMON_BARE_TLDS = new Set([
  "com",
  "org",
  "net",
  "io",
  "ai",
  "app",
  "dev",
  "co",
  "so",
  "sh",
  "gg",
  "vc",
  "me",
  "tv",
  "cc",
  "cn",
  "xyz",
  "tech",
  "tools",
  "design",
  "cloud",
  "site",
  "work",
  "page",
  "run",
  "build",
  "studio",
  "pro",
  "info",
  "edu",
  "gov",
  "uk",
  "jp",
  "de",
  "fr",
  "ca",
  "au",
  "in",
  "kr",
  "tw",
  "hk",
  "sg",
  "eu",
  "ch",
  "nl",
  "se",
  "to",
  "fm",
  "ly",
  "it",
  "es",
  "br",
  "mx",
  "pl",
  "cz",
  "fi",
  "no",
  "dk",
  "be",
  "at",
  "nz",
  "za",
  "id",
  "vn",
  "th",
  "my",
  "ph",
  "is",
  "im",
  "ac",
  "la",
  "ms",
  "cx",
  "gs",
  "one",
  "link",
  "live",
  "news",
  "blog",
  "wiki",
  "chat",
  "code",
  "data",
  "docs",
  "fyi",
  "wtf",
  "lol",
  "art",
  "bot",
  "box",
  "inc",
  "new",
  "now",
  "pub",
  "red",
  "rip",
  "win",
  "zip",
  "zone",
  "space",
  "world",
  "store",
  "shop",
  "club",
  "team",
  "labs",
  "plus",
  "cafe",
  "cool",
  "blue",
  "pink",
  "gold",
  "land",
  "life",
  "love",
  "mind",
  "note",
  "open",
  "play",
  "show",
  "soft",
  "star",
  "sync",
  "talk",
  "task",
  "time",
  "type",
  "view",
  "wave",
  "webs",
  "systems",
  "network",
  "digital",
  "software",
  "solutions",
  "services",
  "company",
  "agency",
  "capital",
  "ventures",
  "partners",
  "finance",
  "academy",
  "gallery",
  "domains",
  "express",
  "support",
  "today",
  "guide",
  "media",
  "press",
  "video",
  "audio",
  "music",
  "games",
  "money",
  "trade",
  "earth",
  "green",
  "house",
  "works",
  "tools",
]);

const PROTOCOL_RE = /^https?:\/\//i;
const BARE_DOMAIN_START_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})(?::\d{2,5})?(?:[/?#]|$)/i;

export interface ParsedUrlResult {
  valid: boolean;
  raw: string;
  canonicalUrl?: string;
  normalizedUrl?: string;
  domain?: string;
  displayName?: string;
  isRepoOnly?: boolean;
  reason?: string;
}

export function looksLikeUrlToken(rawToken: string): boolean {
  const token = rawToken.trim();
  if (!token || /\s/.test(token)) return false;

  if (PROTOCOL_RE.test(token)) {
    return true;
  }

  // Reject other explicit schemes like mailto:, javascript:, file:, ftp:
  if (/^[a-z][a-z0-9+.-]*:/i.test(token)) {
    return false;
  }

  const match = token.match(BARE_DOMAIN_START_RE);
  if (!match) return false;

  const tld = match[1].toLowerCase();
  if (!COMMON_BARE_TLDS.has(tld)) {
    return false;
  }

  // Avoid mistaking plain decimals or version strings like v1.2
  if (/^\d+\.\d+/.test(token)) {
    return false;
  }

  return true;
}

export function canonicalizeUrl(rawInput: string): ParsedUrlResult {
  const raw = rawInput.trim().replace(/^[<("'`]+|[>)"'`。；;]+$/g, "");
  if (!raw) {
    return { valid: false, raw: rawInput, reason: "空地址" };
  }

  if (/\s/.test(raw)) {
    return { valid: false, raw, reason: "网址不能包含空格" };
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !PROTOCOL_RE.test(raw)) {
    return { valid: false, raw, reason: "仅支持 http 或 https 网址" };
  }

  const withScheme = PROTOCOL_RE.test(raw) ? raw : `https://${raw}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { valid: false, raw, reason: "网址格式无效" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, raw, reason: "仅支持 http 或 https 协议" };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    raw.length > 4000 || parsed.username || parsed.password || parsed.port ||
    !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(hostname) ||
    /\.(local|localhost|internal|test|invalid)$/i.test(hostname) ||
    !hostname ||
    !hostname.includes(".") ||
    hostname === "localhost" ||
    hostname.startsWith(".") ||
    hostname.endsWith(".") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
  ) {
    return { valid: false, raw, reason: "需要公开有效的域名" };
  }

  const parts = hostname.split(".");
  const tld = parts[parts.length - 1];
  if (!/^[a-z]{2,24}$/.test(tld)) {
    return { valid: false, raw, reason: "域名后缀无效" };
  }

  // When bare domain without protocol, verify TLD to avoid false positives like `next.js`
  if (!PROTOCOL_RE.test(raw) && !COMMON_BARE_TLDS.has(tld)) {
    return { valid: false, raw, reason: "未识别为公开域名" };
  }

  // Strip leading www. for canonical matching
  const canonicalHost = hostname.startsWith("www.") ? hostname.slice(4) : hostname;

  // Normalize port
  const defaultPort =
    (parsed.protocol === "https:" && parsed.port === "443") ||
    (parsed.protocol === "http:" && parsed.port === "80");
  const portSegment = parsed.port && !defaultPort ? `:${parsed.port}` : "";

  // Preserve path segments to distinguish products on the same domain; trim trailing slash except root
  let pathname = parsed.pathname.replace(/\/{2,}/g, "/");
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  if (canonicalHost === "github.com") pathname = pathname.toLowerCase().replace(/\.git$/, "");
  if (pathname === "/") {
    pathname = "";
  }

  // Remove tracking query params and sort remaining query params for stable deduplication
  const keptParams: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    // Some ads encode campaign, ad group, and creative IDs in a generic content field.
    // Keep ordinary content selectors (including other content values on the same URL).
    const adCreative = lowerKey === "content" && /^cid-\d+_agi-\d+_adi-\d+(?:_|$)/i.test(value);
    if (lowerKey.startsWith("utm_") || TRACKING_PARAMS.has(lowerKey) || adCreative) {
      return;
    }
    keptParams.push([key, value]);
  });
  keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
  );

  const search =
    keptParams.length > 0
      ? `?${keptParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`
      : "";

  // Canonicalize scheme to https for deduplication consistency
  const canonicalUrl = `https://${canonicalHost}${portSegment}${pathname}${search}`;
  const normalizedUrl = `${parsed.protocol}//${hostname}${portSegment}${pathname || "/"}${search}`;

  const post = xPostId(canonicalHost, pathname);
  if (post) {
    return {
      valid: true,
      raw,
      canonicalUrl: `https://x.com/i/status/${post}`,
      normalizedUrl,
      domain: "x.com",
      displayName: "X 帖子",
      isRepoOnly: false,
    };
  }

  const isGitHubRepo =
    canonicalHost === "github.com" && pathname.split("/").filter(Boolean).length >= 2;
  const isGitLabRepo =
    canonicalHost === "gitlab.com" && pathname.split("/").filter(Boolean).length >= 2;

  const displayName = deriveDisplayName(canonicalHost, pathname);

  return {
    valid: true,
    raw,
    canonicalUrl,
    normalizedUrl,
    domain: canonicalHost,
    displayName,
    isRepoOnly: isGitHubRepo || isGitLabRepo,
  };
}

function deriveDisplayName(host: string, pathname: string): string {
  const model = huggingFaceModel(host, pathname);
  if (model) return model;
  const segments = pathname.split("/").filter(Boolean);
  if ((host === "github.com" || host === "gitlab.com") && segments.length >= 2) {
    return `${segments[0]}/${segments[1]}`;
  }
  if (segments.length >= 1 && segments[0].length <= 24) {
    const rootBrand = host.split(".")[0];
    return `${capitalize(rootBrand)} / ${segments[0]}`;
  }
  const primary = host.split(".")[0] || host;
  return capitalize(primary);
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Splits a single line on English `,` and Chinese `，` ONLY at genuine URL boundaries,
 * preserving commas inside URL paths and query parameters (e.g. `?coords=12,34`, `/a,b/page`).
 */
export function splitLineRespectingUrlCommas(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  const tokens: string[] = [];
  let current = "";

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "," || ch === "，") {
      const rest = trimmed.slice(i + 1);
      const restTrimmed = rest.trimStart();

      // Determine whether this comma separates two items or lives inside a URL path/query
      const followedByWhitespace = rest.length > 0 && /^\s/.test(rest);
      const isChineseComma = ch === "，";
      const nextChunk = restTrimmed.split(/[\s,，]/)[0] ?? "";
      const nextStartsUrl =
        PROTOCOL_RE.test(restTrimmed) || looksLikeUrlToken(nextChunk);
      const currentLooksUrl = looksLikeUrlToken(current.trim());
      const currentHasQueryOrPath =
        currentLooksUrl && (current.includes("?") || current.replace(PROTOCOL_RE, "").includes("/"));

      const shouldSplit =
        isChineseComma ||
        followedByWhitespace ||
        nextStartsUrl ||
        !currentHasQueryOrPath;

      if (shouldSplit) {
        if (current.trim()) {
          tokens.push(current.trim());
        }
        current = "";
        continue;
      }
    }
    current += ch;
  }

  if (current.trim()) {
    tokens.push(current.trim());
  }

  return tokens;
}

export type BulkItemCategory = "new" | "existing" | "duplicate" | "invalid";

export interface BulkParsedItem {
  id: string;
  raw: string;
  category: BulkItemCategory;
  canonicalUrl?: string;
  domain?: string;
  displayName?: string;
  existingToolId?: string;
  existingToolName?: string;
  reason?: string;
}

export interface InputAnalysis {
  mode: "empty" | "search" | "single-url" | "bulk-url";
  query: string;
  singleUrl?: {
    parsed: ParsedUrlResult;
    existingToolId?: string;
    existingToolName?: string;
  };
  bulk?: {
    items: BulkParsedItem[];
    newCount: number;
    existingCount: number;
    duplicateCount: number;
    invalidCount: number;
  };
}

export function analyzeInput(
  rawInput: string,
  existingByCanonical: Map<string, { id: string; name: string }>
): InputAnalysis {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { mode: "empty", query: "" };
  }

  const hasNewlines = /[\r\n]/.test(trimmed);
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Extract candidate tokens across lines using comma-aware URL splitter
  const tokens: string[] = [];
  for (const line of lines) {
    const lineTokens = splitLineRespectingUrlCommas(line);
    tokens.push(...lineTokens);
  }

  // Single token case
  if (!hasNewlines && tokens.length === 1) {
    const single = tokens[0];
    if (looksLikeUrlToken(single)) {
      const parsed = canonicalizeUrl(single);
      if (parsed.valid && parsed.canonicalUrl) {
        const existing = existingByCanonical.get(parsed.canonicalUrl);
        return {
          mode: "single-url",
          query: trimmed,
          singleUrl: {
            parsed,
            existingToolId: existing?.id,
            existingToolName: existing?.name,
          },
        };
      }
    }
    return { mode: "search", query: trimmed };
  }

  // Multi-token case: enter bulk-url mode if at least one token looks like a valid URL
  const parsedTokens = tokens.map((tok) => canonicalizeUrl(tok));
  const validCount = parsedTokens.filter((p) => p.valid).length;

  if (tokens.length > 1 && validCount > 0) {
    const seenCanonical = new Set<string>();
    const items: BulkParsedItem[] = [];
    let newCount = 0;
    let existingCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    parsedTokens.forEach((parsed, index) => {
      if (!parsed.valid || !parsed.canonicalUrl) {
        invalidCount += 1;
        items.push({
          id: `invalid-${index}`,
          raw: parsed.raw,
          category: "invalid",
          reason: parsed.reason ?? "无效网址",
        });
        return;
      }

      const existing = existingByCanonical.get(parsed.canonicalUrl);
      if (existing) {
        existingCount += 1;
        items.push({
          id: `existing-${index}-${parsed.canonicalUrl}`,
          raw: parsed.raw,
          category: "existing",
          canonicalUrl: parsed.canonicalUrl,
          domain: parsed.domain,
          displayName: existing.name,
          existingToolId: existing.id,
          existingToolName: existing.name,
        });
        return;
      }

      if (seenCanonical.has(parsed.canonicalUrl)) {
        duplicateCount += 1;
        items.push({
          id: `dup-${index}-${parsed.canonicalUrl}`,
          raw: parsed.raw,
          category: "duplicate",
          canonicalUrl: parsed.canonicalUrl,
          domain: parsed.domain,
          displayName: parsed.displayName,
        });
        return;
      }

      seenCanonical.add(parsed.canonicalUrl);
      newCount += 1;
      items.push({
        id: `new-${index}-${parsed.canonicalUrl}`,
        raw: parsed.raw,
        category: "new",
        canonicalUrl: parsed.canonicalUrl,
        domain: parsed.domain,
        displayName: parsed.displayName,
      });
    });

    return {
      mode: "bulk-url",
      query: trimmed,
      bulk: {
        items,
        newCount,
        existingCount,
        duplicateCount,
        invalidCount,
      },
    };
  }

  return { mode: "search", query: trimmed };
}
