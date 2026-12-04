import type { PromptCategory } from "./prompts";

export interface SavedPrompt {
  title: string;
  text: string;
  category: PromptCategory;
  version: number;
}

export interface SessionUser {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
}

export interface SessionResponse {
  user: SessionUser | null;
}

export type EnrichmentStatus = "ready" | "pending" | "enriching" | "failed";

export type CommunityStatus =
  | "ready"
  | "insufficient"
  | "not_started"
  | "no_results"
  | "source_error";

export interface CommunityEvidence {
  id?: string;
  platform: string;
  author: string;
  date?: string | null;
  url: string;
  quote: string;
}

export interface CommunityPoint {
  id?: string;
  summary: string;
  sentiment?: "positive" | "negative" | "mixed" | "neutral";
  evidence: CommunityEvidence[];
}

export interface CommunitySummary {
  status: CommunityStatus;
  windowDays: number;
  sampleCount: number;
  positiveCount: number;
  negativeCount: number;
  mixedCount: number;
  neutralCount: number;
  positiveRate: number | null;
  negativeRate: number | null;
  mixedRate: number | null;
  neutralRate: number | null;
  platforms: string[];
  platformCounts?: Array<{ platform: string; count: number }>;
  positives: CommunityPoint[];
  negatives: CommunityPoint[];
  mixed: CommunityPoint[];
  neutral?: CommunityPoint[];
  lastCheckedAt?: string | null;
  errorMessage?: string | null;
}

export interface ToolLinks {
  website?: string | null;
  github?: string | null;
  x?: string | null;
  repoOnly?: boolean;
}

export interface RoadmapItem {
  title: string;
  status: "shipped" | "in_progress" | "planned" | "exploring" | string;
  detail?: string | null;
  url?: string | null;
}

export interface PopularityTraffic {
  monthlyVisits: number;
  formatted?: string | null;
  region?: string | null;
  scope?: "sitewide" | "product" | string | null;
  source?: string | null;
  sampledAt?: string | null;
  trend?: Array<{ month: string; value: number }>;
}

export interface PopularityData {
  traffic?: PopularityTraffic | null;
  githubStars?: {
    count: number;
    sampledAt?: string | null;
    repoUrl?: string | null;
  } | null;
}

export interface ToolSourceStatus {
  id?: string;
  kind: string;
  label?: string | null;
  url: string;
  status?: "ok" | "error" | "stale" | "pending" | string;
  lastCheckedAt?: string | null;
  error?: string | null;
}

export interface ToolSummary {
  prompt?: SavedPrompt | null;
  traffic?: import("./traffic").TrafficReport | null;
  id: string;
  name: string;
  domain: string;
  canonicalUrl: string;
  displayUrl?: string;
  aliases: string[];
  tagline?: string | null;
  summary?: string | null;
  useCases: string[];
  features: string[];
  screenshotUrl?: string | null;
  screenshotCapturedAt?: string | null;
  links: ToolLinks;
  community: {
    status: CommunityStatus;
    sampleCount: number;
    positiveRate: number | null;
    positiveCount?: number;
    negativeCount?: number;
    mixedCount?: number;
    neutralCount?: number;
  };
  enrichmentStatus: EnrichmentStatus;
  enrichmentError?: string | null;
  collectedAt: string;
  updatedAt?: string | null;
  offlinePending?: boolean;
}

export interface ToolDetail extends ToolSummary {
  promptText?: string | null;
  description?: string | null;
  communityDetail: CommunitySummary;
  mechanism?: string | null;
  roadmap?: RoadmapItem[] | null;
  maker?: {
    name?: string | null;
    summary?: string | null;
    url?: string | null;
    location?: string | null;
  } | null;
  pricing?: {
    model?: string | null;
    summary?: string | null;
    url?: string | null;
  } | null;
  popularity?: PopularityData | null;
  sources?: ToolSourceStatus[];
}

export interface ToolNote {
  id: string;
  toolId: string;
  body: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type ProductEventType = "feature" | "update";

export type EventTimePrecision = "occurred" | "reported" | "discovered";

export interface ProductEventSource {
  label?: string | null;
  url: string;
  publishedAt?: string | null;
}

export interface ProductEvent {
  id: string;
  toolId: string;
  toolName?: string | null;
  toolDomain?: string | null;
  type: ProductEventType;
  title?: string | null;
  summary: string;
  releaseTitle?: string | null;
  changes?: string[];
  demo?: string | null;
  version?: string | null;
  occurredAt?: string | null;
  reportedAt?: string | null;
  discoveredAt?: string | null;
  image?: string | null;
  video?: string | null;
  poster?: string | null;
  readers?: number;
  timePrecision: EventTimePrecision;
  isBackfill?: boolean;
  sources: ProductEventSource[];
  sourceStatus?: "ok" | "stale" | "error" | string | null;
  lastCheckedAt?: string | null;
}

export interface ToolDetailResponse {
  tool: ToolDetail;
  notes: ToolNote[];
  events: ProductEvent[];
}

export interface FeedResponse {
  events: ProductEvent[];
  nextCursor: string | null;
}

export interface SyncMeta {
  userId: string;
  status: "idle" | "syncing" | "complete" | "partial" | "error";
  cachedCount: number;
  totalCount: number | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface PendingImportItem {
  key: string;
  userId: string;
  rawUrl: string;
  canonicalUrl: string;
  domain: string;
  status: "pending" | "syncing" | "failed";
  error?: string | null;
  createdAt: string;
}

export interface NoteDraft {
  key: string;
  userId: string;
  toolId: string;
  noteId: string; // "new" for creating a new note, or existing note.id
  body: string;
  baseVersion?: number | null;
  baseUpdatedAt?: string | null;
  updatedAt: string;
}
