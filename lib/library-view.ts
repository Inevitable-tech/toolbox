import type { InputAnalysis } from "./url-parser";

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
