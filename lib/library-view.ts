import { canonicalizeUrl, type InputAnalysis } from "./url-parser.ts";

type InputMode = InputAnalysis["mode"];

export function isUrlEntry(mode: InputMode) {
  return mode === "single-url" || mode === "bulk-url";
}

// Used when the visible grid has no cards.
export function libraryEmptyState(
  mode: InputMode,
  toolCount: number,
  catalogLoaded: boolean
) {
  if (isUrlEntry(mode)) return null;
  if (toolCount === 0) return catalogLoaded ? "library" : "unavailable";
  return mode === "search" ? "search" : "scope";
}

export function catalogUrlKey(url: string) {
  return canonicalizeUrl(url).canonicalUrl ?? url;
}
