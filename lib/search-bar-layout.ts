export const SINGLE_LINE_HEIGHT_PX = 26;
export const BULK_EMPTY_MIN_HEIGHT_PX = 52;
export const DESKTOP_MAX_TEXTAREA_HEIGHT_PX = 168;
export const MOBILE_MAX_TEXTAREA_HEIGHT_PX = 140;
export const EXPAND_MARGIN_PX = 10;
export const COLLAPSE_HYSTERESIS_PX = 18;

const URL_IN_PROGRESS_RE = /^(?:https?:\/\/|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)/i;

export function isUrlInProgress(value: string): boolean {
  const trimmed = value.trim();
  return Boolean(trimmed) && !/\s/.test(trimmed) && URL_IN_PROGRESS_RE.test(trimmed);
}

export function effectiveSingleRowActionsWidth({
  expanded,
  liveActionsWidth,
  peakExpandedActionsWidth,
  value,
  hasSingleUrlAction,
}: {
  expanded: boolean;
  liveActionsWidth: number;
  peakExpandedActionsWidth: number;
  value: string;
  hasSingleUrlAction: boolean;
}): number {
  if (!expanded) return liveActionsWidth;
  if (hasSingleUrlAction || isUrlInProgress(value)) {
    return Math.max(liveActionsWidth, peakExpandedActionsWidth);
  }
  return liveActionsWidth;
}

export interface SingleRowWidthInput {
  contentWidth: number;
  leftSlotWidth: number;
  actionsWidth: number;
  columnGap: number;
}

export function computeAvailableSingleRowWidth({
  contentWidth,
  leftSlotWidth,
  actionsWidth,
  columnGap,
}: SingleRowWidthInput): number {
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) return 0;
  const safeGap = Number.isFinite(columnGap) && columnGap > 0 ? columnGap : 0;
  const reservedLeft = leftSlotWidth > 0 ? leftSlotWidth + safeGap : 0;
  const reservedRight = actionsWidth > 0 ? actionsWidth + safeGap : 0;
  return Math.max(0, contentWidth - reservedLeft - reservedRight);
}

export interface SearchBarExpansionInput {
  currentlyExpanded: boolean;
  value: string;
  forceMultiline: boolean;
  measuredTextWidth: number;
  availableSingleRowWidth: number;
  nativeWrapped?: boolean;
  isComposing?: boolean;
}

export function resolveSearchBarExpanded({
  currentlyExpanded,
  value,
  forceMultiline,
  measuredTextWidth,
  availableSingleRowWidth,
  nativeWrapped = false,
  isComposing = false,
}: SearchBarExpansionInput): boolean {
  if (forceMultiline || value.includes("\n")) {
    return true;
  }

  if (value.length === 0) {
    return false;
  }

  if (!Number.isFinite(availableSingleRowWidth) || availableSingleRowWidth <= 0) {
    return currentlyExpanded;
  }

  const expandThreshold = Math.max(0, availableSingleRowWidth - EXPAND_MARGIN_PX);
  const hysteresis = Math.min(
    COLLAPSE_HYSTERESIS_PX,
    Math.max(8, availableSingleRowWidth * 0.15)
  );
  const collapseThreshold = Math.max(0, expandThreshold - hysteresis);

  if (!currentlyExpanded) {
    return (
      measuredTextWidth >= expandThreshold ||
      (nativeWrapped && measuredTextWidth > collapseThreshold)
    );
  }

  if (isComposing) {
    return true;
  }

  if (measuredTextWidth <= collapseThreshold) {
    return false;
  }

  return true;
}

export function computeTextareaMaxHeight(
  viewportWidth: number,
  viewportHeight: number
): number {
  const isMobile = Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth < 640;
  const baseCap = isMobile
    ? MOBILE_MAX_TEXTAREA_HEIGHT_PX
    : DESKTOP_MAX_TEXTAREA_HEIGHT_PX;

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return baseCap;
  }

  const ratio = isMobile ? 0.24 : 0.28;
  const floor = isMobile ? 104 : 120;
  return Math.min(baseCap, Math.max(floor, Math.floor(viewportHeight * ratio)));
}

export interface TextareaHeightResult {
  height: number;
  scrollable: boolean;
}

export function computeExpandedTextareaHeight({
  expanded,
  scrollHeight,
  minHeight,
  maxHeight,
}: {
  expanded: boolean;
  scrollHeight: number;
  minHeight: number;
  maxHeight: number;
}): TextareaHeightResult {
  if (!expanded) {
    return { height: SINGLE_LINE_HEIGHT_PX, scrollable: false };
  }

  const safeScroll = Number.isFinite(scrollHeight) && scrollHeight > 0
    ? scrollHeight
    : minHeight;
  const clamped = Math.min(Math.max(safeScroll, minHeight), maxHeight);
  return {
    height: clamped,
    scrollable: safeScroll > maxHeight + 1,
  };
}

export function computeCaretScrollTop({
  currentScrollTop,
  clientHeight,
  scrollHeight,
  caretTop,
  caretBottom,
  atEnd,
}: {
  currentScrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  caretTop: number;
  caretBottom: number;
  atEnd: boolean;
}): number {
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (maxScroll <= 0) return 0;
  if (atEnd) return maxScroll;

  let next = Math.min(Math.max(0, currentScrollTop), maxScroll);
  if (caretBottom > next + clientHeight) {
    next = Math.min(maxScroll, caretBottom - clientHeight + 4);
  } else if (caretTop < next) {
    next = Math.max(0, caretTop - 4);
  }
  return next;
}
